import {
  at,
  clear,
  drawId,
  enter,
  generate,
  generateTeams,
  lines,
  matches,
  played,
  standing,
} from './ruleExamples/standingDraw';
import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { tallyParticipantResults } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import { draw, snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { FEED_IN_CHAMPIONSHIP, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  IN_PROGRESS,
  NOT_PLAYED,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import { UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import { TEAM } from '@Constants/eventConstants';
import type { Score } from '@Types/tournamentTypes';

const text = { scoreStringSide1: '3-1', scoreStringSide2: '1-3' };
const points = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
const blank = { scoreStringSide1: '', scoreStringSide2: '' };
const removed = { success: true, connectedStructures: undefined };
const games = {
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: 'SINGLES',
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpCount: 3,
      scoreValue: 1,
    },
  ],
  winCriteria: { aggregateValue: true },
};

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function start(byGames = false, lineUps = true) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  const profile = { drawSize: 4, eventType: TEAM, tieFormat: byGames ? games : threeSingles };
  if (lineUps) generateTeams(profile);
  else generate(profile);
  const dual = at('Main', 1);
  const [first, second] = lines(dual);
  return { dual, first, second };
}

function submit(matchUpId: string, score: Score, flags: object = {}) {
  const prepared = structuredClone(storedRecord());
  const params = { drawId, matchUpId, ...flags, outcome: { matchUpStatus: NOT_PLAYED, score: structuredClone(score) } };
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params });
  expect.soft(rec.mock.calls).toHaveLength(0);
  expect.soft(old.mock.calls).toHaveLength(0);
  expect(call.result.success).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  const raw = stored(matchUpId);
  expect(raw.matchUpStatus).toBe(NOT_PLAYED);
  expect(raw).not.toHaveProperty('winningSide');
  expect(raw).not.toHaveProperty('sideExitProvenance');
  const announced = call.notices
    .filter((s) => s.startsWith(UPDATE_INCONTEXT_MATCHUP + ' '))
    .map((s) => JSON.parse(s.slice(UPDATE_INCONTEXT_MATCHUP.length + 1)).inContextMatchUp.matchUpId);
  return { result: call.result, announced };
}

const state = () => ({ record: snapshot().record, matches: standing() });

it.each([false, true])('discards a set on a team marked not played, manual scoring %s', (manual) => {
  function play(score: Score) {
    const { dual } = start();
    const { matchUpId } = dual;
    if (manual) expect(engine.disableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
    expect(submit(matchUpId, score)).toStrictEqual({ result: removed, announced: [matchUpId] });
    expect(stored(matchUpId).score).toStrictEqual(blank);
    if (manual) expect(stored(matchUpId).disableAutoCalc).toBe(true);
    const marked = state();
    enter(dual, clear);
    expect(stored(matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    return { marked, cleared: state() };
  }
  expect(play(points)).toStrictEqual(play({ ...points, ...text }));
});

it('keeps the played line but removes a score submitted on its team', () => {
  function play(score: Score) {
    const { dual, first } = start();
    enter(first, played(2));
    const before = structuredClone(stored(first.matchUpId));
    expect(submit(dual.matchUpId, score).result).toStrictEqual(removed);
    expect(stored(first.matchUpId)).toStrictEqual(before);
    expect(stored(dual.matchUpId).score).toStrictEqual(blank);
    return state();
  }
  expect(play(text)).toStrictEqual(play(points));
});

for (const [description, score] of [
  ['set', points],
  ['score text', text],
] as const) {
  it(`keeps a line marked not played with ${description} out of the team result`, () => {
    function play(prior: boolean) {
      const { dual, second } = start();
      if (prior) enter(second, played(2));
      const { result, announced } = submit(second.matchUpId, score);
      expect(announced).toStrictEqual(prior ? [dual.matchUpId, second.matchUpId] : [second.matchUpId]);
      const team = stored(dual.matchUpId);
      expect(team.matchUpStatus).toBe(TO_BE_PLAYED);
      expect(team).not.toHaveProperty('winningSide');
      expect(team).not.toHaveProperty('score');
      if (score === points) expect(result).toStrictEqual(removed);
      else
        expect(result).toStrictEqual({
          success: true,
          tieMatchUpResult: {
            success: true,
            score: { scoreStringSide1: '0-0', scoreStringSide2: '0-0', sets: [{ side1Score: 0, side2Score: 0 }] },
            winningSide: undefined,
            removeWinningSide: false,
            tieFormatRemoved: true,
          },
        });
      expect(stored(second.matchUpId).score).toStrictEqual(score === points ? blank : text);
      return { result, ...state() };
    }
    expect(play(true)).toStrictEqual(play(false));
  });

  it.each([false, true])(`counts only the standing win beside ${description}, by games %s`, (byGames) => {
    function play(prior: boolean) {
      const { first, second, dual } = start(byGames);
      if (prior) enter(first, played(2));
      const { result } = submit(second.matchUpId, score);
      const total = byGames ? '2-12' : '0-1';
      if (score === points) expect(result).toStrictEqual(removed);
      else expect(result).toMatchObject({ tieMatchUpResult: { score: { scoreStringSide1: prior ? total : '0-0' } } });
      if (!prior) enter(first, played(2));
      expect(stored(dual.matchUpId)).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: total } });
      expect(stored(first.matchUpId).winningSide).toBe(2);
      expect(stored(second.matchUpId).score).toStrictEqual(score === points ? blank : text);
      return state();
    }
    expect(play(true)).toStrictEqual(play(false));
  });
}

it('keeps both team positions when a set on an unnamed line is discarded', () => {
  const { dual, first } = start(false, false);
  expect(submit(first.matchUpId, points).result).toStrictEqual(removed);
  expect(stored(first.matchUpId).score).toStrictEqual(blank);
  const sides = defined(stored(dual.matchUpId).sides);
  expect(sides).toMatchObject([
    { drawPosition: 1, displaySideNumber: 1 },
    { drawPosition: 2, displaySideNumber: 2 },
  ]);
});

it('removes only the withdrawn team’s receipt beside a double default', () => {
  function play(first: boolean) {
    setClock('2026-10-25T00:01:00.000Z');
    generateTeams({ drawSize: 4, drawType: FEED_IN_CHAMPIONSHIP });
    const dual = at('Main', 1);
    const other = at('Main', 1, 2);
    const next = at('Main', 2).matchUpId;
    const defaultBoth = () => enter(other, { matchUpStatus: DOUBLE_DEFAULT }, { propagateExitStatus: true });
    const [one, two] = lines(dual);
    enter(one, played(2));
    enter(two, played(2));
    if (first) {
      defaultBoth();
      expect(stored(next).winningSide).toBe(1);
      expect(Object.keys(defined(stored(next).sideExitProvenance))).toHaveLength(2);
    }
    const { result, announced } = submit(dual.matchUpId, points);
    expect(result).toStrictEqual(removed);
    if (first) expect(announced).toStrictEqual([dual.matchUpId, next]);
    if (!first) defaultBoth();
    const pending = stored(next);
    expect(pending.matchUpStatus).toBe(DEFAULTED);
    expect(pending).not.toHaveProperty('winningSide');
    expect(pending.drawPositions).toStrictEqual([]);
    expect
      .soft(Object.values(defined(pending.sideExitProvenance)))
      .toMatchObject([{ sourceMatchUpId: other.matchUpId, matchUpStatus: DEFAULTED }]);
    return state();
  }
  expect(play(true)).toStrictEqual(play(false));
});

it('keeps the submitted team call distinct from its empty automatic projection in a group', () => {
  function play(score: Score) {
    setClock('2026-10-25T00:01:00.000Z');
    generateTeams({ drawSize: 4, drawType: ROUND_ROBIN });
    const { matchUpId } = defined(matches().find((m) => m.roundNumber === 1));
    expect(engine.disableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
    expect(submit(matchUpId, score, { enableAutoCalc: true }).result).toStrictEqual({ success: true });
    expect(stored(matchUpId)).not.toHaveProperty('disableAutoCalc');
    expect(stored(matchUpId)).not.toHaveProperty('score');
    return state();
  }
  expect(play(text)).toStrictEqual(play(points));
});

it('keeps a manual team switch on a clear outside a group', () => {
  const { dual } = start();
  const { matchUpId } = dual;
  expect(engine.disableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
  const { result } = submit(matchUpId, points, { enableAutoCalc: true });
  expect(result).toStrictEqual({ success: true });
  expect(stored(matchUpId).disableAutoCalc).toBe(true);
  expect(stored(matchUpId)).not.toHaveProperty('score');
});

it('removes an automatic group score before switching the team to manual scoring', () => {
  function play(score: Score) {
    setClock('2026-10-25T00:01:00.000Z');
    generateTeams({ drawSize: 4, drawType: ROUND_ROBIN });
    const dual = defined(matches().find((m) => m.roundNumber === 1));
    const { matchUpId } = dual;
    enter(defined(lines(dual)[0]), played(2));
    const prepared = structuredClone(storedRecord());
    const params = { drawId, matchUpId, disableAutoCalc: true, outcome: { matchUpStatus: NOT_PLAYED, score } };
    const call = playCall({ prepared, params });
    expect(call.result).toStrictEqual(removed);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    expect(stored(matchUpId)).toMatchObject({ matchUpStatus: NOT_PLAYED, score: blank, disableAutoCalc: true });
    return state();
  }
  expect(play(text)).toStrictEqual(play(points));
});

it('counts the other team match scored by hand in either order of two NOT_PLAYED calls', () => {
  const score = {
    sets: [{ setNumber: 1, side1Score: 0, side2Score: 2, winningSide: 2 }],
    scoreStringSide1: '0-2',
    scoreStringSide2: '2-0',
  };
  function group() {
    setClock('2026-10-25T00:01:00.000Z');
    generateTeams({ drawSize: 4, drawType: ROUND_ROBIN, tieFormat: games });
    const [hand, other] = matches().filter((m) => m.roundNumber === 1);
    return { hand, line: lines(other)[0] };
  }

  // The hand result stands as a completed 0-2. The unplayed line has no games.
  const fresh = group();
  enter(fresh.hand, { matchUpStatus: COMPLETED, winningSide: 2, score }, { disableAutoCalc: true });
  enter(fresh.line, { matchUpStatus: NOT_PLAYED });
  const expected = defined(tallyParticipantResults({ matchUps: matches() }).participantResults);
  expect(
    Object.values(expected)
      .map((t) => t.gamesWon)
      .sort(),
  ).toEqual([0, 0, 0, 2]);

  for (const lineFirst of [false, true]) {
    const { hand, line } = group();
    const decide = () => enter(hand, { matchUpStatus: NOT_PLAYED, winningSide: 2, score }, { disableAutoCalc: true });
    const callOff = () => submit(line.matchUpId, points);
    if (lineFirst) callOff();
    decide();
    if (!lineFirst) callOff();

    expect(stored(hand.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2, score });
    const positions = defined(positionAssignmentsOf(structuresOf(draw().structures?.[0])?.[0]));
    const actual = Object.fromEntries(positions.map((p) => [defined(p.participantId), p.tally]));
    expect.soft(actual).toStrictEqual(expected);
  }
});

const decidedFormats = [
  { label: 'games', tieFormat: games, tally: '6-36' },
  {
    label: 'sets',
    tieFormat: {
      collectionDefinitions: games.collectionDefinitions.map(({ scoreValue, ...line }) => ({
        ...line,
        setValue: scoreValue,
      })),
      winCriteria: { aggregateValue: true },
    },
    tally: '0-6',
  },
  { label: 'wins', tieFormat: threeSingles, tally: undefined },
];

it.each(decidedFormats)(
  'counts a decided line sent as NOT_PLAYED by $label on entry, replacement and repeat',
  ({ tieFormat, tally }) => {
    function prepare() {
      setSubscriptions({ subscriptions: {} });
      setClock('2026-10-25T00:01:00.000Z');
      generateTeams({ drawSize: 4, tieFormat });
      const dual = at('Main', 1);
      const [first, second, third] = lines(dual);
      enter(first, played(2));
      enter(second, played(2));
      return { dual, third };
    }
    const fresh = prepare();
    enter(fresh.third, played(2));
    const expected = state();
    const score = structuredClone(stored(fresh.dual.matchUpId).score);
    if (tally) expect(score?.scoreStringSide1).toBe(tally);

    for (const replace of [false, true]) {
      const { dual, third } = prepare();
      if (replace) enter(third, played(1));
      for (let entry = 0; entry < 2; entry++) {
        const prepared = structuredClone(storedRecord());
        const params = { drawId, matchUpId: third.matchUpId, outcome: { ...played(2), matchUpStatus: NOT_PLAYED } };
        const call = playCall({ prepared, params });
        assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
        expect.soft(call.result.success).toBe(true);
        expect.soft(call.result.tieMatchUpResult?.score).toStrictEqual(score);
        expect.soft(stored(dual.matchUpId).score).toStrictEqual(score);
        expect.soft(state()).toStrictEqual(expected);
      }
    }
  },
);
