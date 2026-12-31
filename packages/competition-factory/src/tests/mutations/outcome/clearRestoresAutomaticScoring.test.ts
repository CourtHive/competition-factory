import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { drawId, frozenInstant, snapshot, stored } from './clearRecord';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { defined } from '@Tests/helpers/defined';
import { isDeepStrictEqual } from 'node:util';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import { COMPASS, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import {
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_WINNING_SIDE, INCOMPATIBLE_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { DISABLE_AUTO_CALC, TALLY } from '@Constants/extensionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';

const clear = (): MatchUpOutcome => ({
  matchUpStatus: TO_BE_PLAYED,
  score: { scoreStringSide1: '', scoreStringSide2: '' },
});
const notice = vi.fn();
afterEach(() => {
  vi.useRealTimers();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

function start(drawType: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
  const drawSize = drawType === COMPASS ? 8 : 4;
  const tieFormat = resolveTieFormat('DOMINANT_DUO');
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize, drawType, eventType: TEAM, tieFormat }],
      nonRandom: 7,
      setState: true,
    }).success,
  ).toBe(true);
  expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
  const matches = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
  const { matchUpId } = defined(
    matches().find(
      (m) =>
        m.roundNumber === 1 &&
        m.tieMatchUps?.length &&
        (drawType !== COMPASS || (m.structureName === 'East' && m.roundPosition === 2)),
    ),
  );
  const team = () => stored(matchUpId);
  const visible = () => defined(matches().find((m) => m.matchUpId === matchUpId));
  const enter = (
    id: string,
    outcome: MatchUpOutcome,
    options: { disableAutoCalc?: boolean; enableAutoCalc?: boolean } = {},
  ) => {
    const result = engine.setMatchUpStatus({ drawId, matchUpId: id, outcome, ...options });
    expect(result.error).toBeUndefined();
    expect(result).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
    return result;
  };
  const play = (count: number | 'draw', winningSide: 1 | 2) => {
    const lines = defined(team().tieMatchUps);
    if (count === 'draw') {
      enter(lines[0].matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
      enter(lines[1].matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
      enter(lines[2].matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
      return;
    }
    if (count)
      enter(lines[2].matchUpId, {
        ...generateOutcomeFromScoreString({ scoreString: '6-1 2-1', winningSide }).outcome,
        matchUpStatus: RETIRED,
      });
    if (count === 2) enter(lines[0].matchUpId, { winningSide });
  };
  return { team, visible, enter, play, matchUpId, matches };
}

// Keep every result, receipt, line, position and group tally. A team can have
// the same assignments listed in a different order after it changes places.
function standing(matchUpId: string, played: boolean) {
  const { record, entities } = snapshot();
  for (const [key, { content }] of entities) {
    if (!key.startsWith('match ') || !('matchUpId' in content)) continue;
    if (!played && content.matchUpId === matchUpId) delete content.sides; // checked against the entered line-ups separately
    for (const side of content.sides ?? [])
      for (const player of side.lineUp ?? []) {
        player.collectionAssignments?.sort((a, b) => a.collectionId.localeCompare(b.collectionId));
      }
  }
  return record;
}

function expectNotices(before: ReturnType<typeof snapshot>, team: MatchUp) {
  const after = snapshot();
  const changed = [...before.entities].flatMap(([key, { content }]) =>
    'matchUpId' in content && !isDeepStrictEqual(content, after.entities.get(key)?.content) ? [content.matchUpId] : [],
  );
  const notices: MatchUp[] = notice.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp);
  expect(notices.map((m) => m.matchUpId).sort()).toStrictEqual(changed.sort());
  const own = defined(notices.find((m) => m.matchUpId === team.matchUpId));
  expect(own).not.toHaveProperty('disableAutoCalc');
  expect(own.matchUpStatus).toBe(team.matchUpStatus);
  expect(own.winningSide).toBe(team.winningSide);
  expect(own.score).toStrictEqual(team.score);
}

function checkClear(drawType: string, byHand: MatchUpOutcome, count: number | 'draw', side: 1 | 2) {
  const { team, visible, enter, play, matchUpId } = start(drawType);
  const blank = structuredClone(storedRecord());
  // A clear on an empty group initializes the zero standings.
  if (!count && drawType === ROUND_ROBIN) enter(matchUpId, clear());
  play(count, side);
  const expected = standing(matchUpId, !!count);
  const lines = structuredClone(team().tieMatchUps);
  if (count === 'draw') expectDrawnGroup(team());
  expect(engine.setState(blank).success).toBe(true);
  if (drawType === COMPASS) {
    enter(matchUpId, clear(), { disableAutoCalc: true });
    enter(matchUpId, byHand);
  } else enter(matchUpId, byHand, { disableAutoCalc: true });
  const held = structuredClone(team());
  play(count, side);
  expect(team().disableAutoCalc).toBe(true);
  expect(team().matchUpStatus).toBe(held.matchUpStatus);
  expect(team().winningSide).toBe(held.winningSide);
  expect(team().score).toStrictEqual(held.score);
  expect(team().tieMatchUps).toStrictEqual(lines);
  const before = snapshot();
  deleteNotices();
  notice.mockClear();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice } });
  const outcome: MatchUpOutcome =
    drawType === COMPASS || count === 'draw'
      ? clear()
      : { matchUpStatus: TO_BE_PLAYED, ...(count === 1 && { score: { sets: [] } }) };
  const result = enter(matchUpId, outcome, { enableAutoCalc: true });
  expect(result).not.toHaveProperty('tieMatchUpResult');
  expect(team()).not.toHaveProperty('disableAutoCalc');
  expect(team().extensions?.some((e) => e.name === DISABLE_AUTO_CALC)).not.toBe(true);
  expect(visible().disableAutoCalc).toBeUndefined();
  if (count === 'draw') expectDrawnGroup(team());
  else expect(team().matchUpStatus).toBe([TO_BE_PLAYED, IN_PROGRESS, COMPLETED][count]);
  expect(team().winningSide).toBe(count === 2 ? side : undefined);
  if (!count) expect(team().sides).toStrictEqual(held.sides);
  expect(standing(matchUpId, !!count)).toStrictEqual(expected);
  expectNotices(before, team());
  expect(drawInvariants(storedRecord())).toEqual([]);
}

function expectDrawnGroup(team: MatchUp) {
  expect(team.matchUpStatus).toBe(COMPLETED);
  expect(team.score?.scoreStringSide1).toBe('0-0');
  expect(team.winningSide).toBeUndefined();
  const [group] = defined(engine.getEvent({ drawId }).drawDefinition?.structures?.[0].structures);
  const tallies = defined(group.positionAssignments)
    .filter(({ drawPosition }) => team.drawPositions?.includes(drawPosition))
    .map((assignment) => assignment.tally ?? assignment.extensions?.find(({ name }) => name === TALLY)?.value);
  expect(tallies.map((tally) => tally.matchUpsDrawn)).toEqual([1, 1]);
}

it.each([
  { winningSide: 1 },
  { winningSide: 1, matchUpStatus: WALKOVER },
  { winningSide: 2, matchUpStatus: DEFAULTED },
] as const)('restores a drawn group match at 0-0 after clearing %j', (byHand) =>
  checkClear(ROUND_ROBIN, byHand, 'draw', 1),
);

it('moves both teams when the two standing lines reverse the manual winner', () => {
  checkClear(COMPASS, { winningSide: 1 }, 2, 2);
});

const decisions: MatchUpOutcome[] = [
  { winningSide: 1 },
  { matchUpStatus: WALKOVER, winningSide: 1 },
  { matchUpStatus: DOUBLE_DEFAULT },
  { matchUpStatus: CANCELLED },
];
for (const drawType of [SINGLE_ELIMINATION, ROUND_ROBIN]) {
  for (const count of [0, 1, 2]) {
    it.each(decisions)(`${drawType} counts ${count} standing lines after clearing %j`, (byHand) =>
      checkClear(drawType, byHand, count, 2),
    );
  }
  it(`${drawType} removes the manual flag even when the lines confirm the winner`, () =>
    checkClear(drawType, { winningSide: 1 }, 2, 1));
}

it.each([1, 2] as const)(
  'checks the submitted clear before projecting side %i when a later line has been played',
  (side) => {
    const { team, enter, play, matchUpId, matches } = start(SINGLE_ELIMINATION);
    enter(matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
    play(2, side);
    const other = defined(matches().find((m) => m.roundNumber === 1 && m.tieMatchUps && m.matchUpId !== matchUpId));
    enter(other.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    const final = defined(matches().find((m) => m.roundNumber === 2 && m.tieMatchUps));
    enter(defined(final.tieMatchUps?.[0]).matchUpId, { winningSide: 1 });
    const before = structuredClone(storedRecord());
    deleteNotices();
    notice.mockClear();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice } });
    const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: clear(), enableAutoCalc: true });
    expect(result.success).toBeUndefined();
    expect(result.error).toStrictEqual(side === 1 ? INCOMPATIBLE_MATCHUP_STATUS : CANNOT_CHANGE_WINNING_SIDE);
    expect(result.context).toStrictEqual({
      ...(side === 2 && { matchUp: team() }),
      blockingMatchUpId: final.matchUpId,
    });
    expect(storedRecord()).toStrictEqual(before);
    expect(notice).not.toHaveBeenCalled();
  },
);
