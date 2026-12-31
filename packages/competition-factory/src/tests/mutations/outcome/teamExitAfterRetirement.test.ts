import {
  at,
  byId,
  drawId,
  enter,
  lines,
  loserGoesTo,
  played,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import { captureReturn } from '@Tests/testHarness/outcome/returnParity';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import {
  BYE,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import { FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUp } from '@Types/tournamentTypes';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
});

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  vi.useRealTimers();
  engine.reset();
});

const carry = { propagateExitStatus: true };
const profiles = [
  ...[SINGLES, DOUBLES].flatMap((eventType) =>
    [false, true].map((completed) => ({ eventType, completed, level: false })),
  ),
  { eventType: TEAM, completed: false, level: false },
  { eventType: TEAM, completed: false, level: true },
];

function start(eventType: string, level: boolean, completed: boolean) {
  engine.reset();
  const profile = { drawId, drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 6, eventType };
  const made = mocks.generateTournamentRecord({
    drawProfiles: [{ ...profile, ...(eventType === TEAM && { tieFormat: threeSingles }) }],
    nonRandom: 4,
    setState: true,
  });
  expect(made.success).toBe(true);
  if (eventType === TEAM) attachTeamLineUps(drawId);
  const source = at('Main', 1, 2);
  const first = at('Main', 1, 3);
  if (level)
    enter(defined(lines(source).find((m) => m.collectionPosition === 3)), { matchUpStatus: WALKOVER, winningSide: 2 });
  enter(first, completed ? played(1) : { matchUpStatus: RETIRED, winningSide: 1 }, carry);
  const other = winnerGoesTo(first);
  const semi = winnerGoesTo(source);
  const final = winnerGoesTo(semi);
  const meeting = winnerGoesTo(loserGoesTo(semi));
  expect(winnerGoesTo(other).matchUpId).toBe(final.matchUpId);
  expect(winnerGoesTo(winnerGoesTo(loserGoesTo(source))).matchUpId).toBe(meeting.matchUpId);
  return { source, other, semi, final, meeting };
}

function finish(source: ReturnType<typeof at>, matchUpStatus: string, propagateExitStatus: boolean) {
  const rec = vi.spyOn(recording, 'recordWholeCall');
  const old = vi.spyOn(writer, 'setMatchUpState');
  rec.mockClear();
  old.mockClear();
  const recordBefore = JSON.stringify(storedRecord());
  const notices: string[] = [];
  const changed: string[] = [];
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (batch) => batch.forEach(({ matchUp }) => changed.push(matchUp.matchUpId)),
      [UPDATE_INCONTEXT_MATCHUP]: (batch) =>
        batch.forEach((item) => notices.push(UPDATE_INCONTEXT_MATCHUP + ' ' + JSON.stringify(item))),
    },
  });
  const answer = enter(source, { matchUpStatus }, { propagateExitStatus });
  setSubscriptions({ subscriptions: {} });
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  expect(changed).toContain(source.matchUpId);
  assertResultNotices({ recordBefore, record: JSON.stringify(storedRecord()), notices });
  return captureReturn(answer);
}

for (const matchUpStatus of [DOUBLE_WALKOVER, DOUBLE_DEFAULT])
  for (const propagateExitStatus of [true, false])
    it.each(profiles)(
      `$eventType (played $completed, level $level) sends a player and a BYE to the same match on ${matchUpStatus}, carry ${propagateExitStatus}`,
      ({ eventType, level, completed }) => {
        const run = (otherFirst: boolean) => {
          const { source, other, semi, final, meeting } = start(eventType, level, completed);
          if (otherFirst) enter(other, { matchUpStatus }, carry);
          if (level) {
            enter(
              defined(lines(source).find((m) => m.collectionPosition === 1)),
              { matchUpStatus: WALKOVER, winningSide: 1 },
              carry,
            );
            expect(stored(source.matchUpId)).toMatchObject({
              matchUpStatus: IN_PROGRESS,
              score: { scoreStringSide1: '1-1' },
            });
          }
          if (otherFirst) expect(stored(meeting.matchUpId).drawPositions).toStrictEqual([5]);
          const answer = finish(source, matchUpStatus, propagateExitStatus);
          if (!otherFirst) enter(other, { matchUpStatus }, carry);
          if (level && matchUpStatus === DOUBLE_DEFAULT) {
            expect(stored(source.matchUpId).score?.sets).toMatchObject([{ side1Score: 1, side2Score: 1 }]);
          } else expect(stored(source.matchUpId)).not.toHaveProperty('score');
          expect(
            Object.values(stored(final.matchUpId).sideExitProvenance ?? {})
              .map((r) => r.sourceMatchUpId)
              .sort(),
          ).toStrictEqual([semi.matchUpId, other.matchUpId].sort());

          // The first of two BYEs reserves its position. Check that position
          // in each order, then compare every other key, including assignments.
          const seat = otherFirst ? 5 : 2;
          const { record, entities } = snapshot();
          const target = defined(entities.get('match ' + meeting.matchUpId)).content as MatchUp;
          expect(target.matchUpStatus).toBe(BYE);
          expect(target.drawPositions).toStrictEqual([seat, 6]);
          expect(byId(meeting.matchUpId).sides?.find((s) => s.drawPosition === seat)?.bye).toBe(true);
          delete target.drawPositions;
          return { record, answer, positions: standing() };
        };
        expect(run(true)).toStrictEqual(run(false));
      },
    );
