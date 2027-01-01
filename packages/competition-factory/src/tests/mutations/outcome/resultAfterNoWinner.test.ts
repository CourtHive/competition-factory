import {
  at,
  drawId,
  enter,
  generate,
  generateTeams,
  lines,
  played,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import mocks from '@Assemblies/engines/mock';
import { COMPASS } from '@Constants/drawDefinitionConstants';

// constants and types
import {
  ABANDONED,
  AWAITING_RESULT,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  NOT_PLAYED,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };

function start() {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
}

function finish(matchUpId: string, outcome: MatchUpOutcome, carry: boolean, manual = false) {
  const prepared = structuredClone(storedRecord());
  const params = { drawId, matchUpId, outcome, propagateExitStatus: carry, ...(manual && { disableAutoCalc: true }) };
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params });
  expect(call.result.success).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect.soft(rec).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
  expect.soft(call.v1Writes).toBe(0);
  return { reply: call.result, record: snapshot().record, display: standing() };
}

const replacements: [string, MatchUpOutcome, boolean][] = [
  [SINGLES, { matchUpStatus: DOUBLE_DEFAULT, score: { scoreStringSide1: '3-1', scoreStringSide2: '1-3' } }, false],
  [DOUBLES, { matchUpStatus: RETIRED, winningSide: 2 }, false],
  [SINGLES, { matchUpStatus: DEFAULTED, winningSide: 1 }, true],
  [DOUBLES, { matchUpStatus: DOUBLE_WALKOVER }, true],
];

it.each(replacements)('%s replaces a result without a winner with %j, carry %s', (eventType, outcome, carry) => {
  function play(status?: typeof NOT_PLAYED | typeof AWAITING_RESULT) {
    start();
    generate({ eventType, drawSize: 4 });
    const match = at('Main', 1);
    if (status) {
      enter(match, { matchUpStatus: status });
      expect(stored(match.matchUpId).matchUpStatus).toBe(status);
      expect(stored(match.matchUpId).winningSide).toBeUndefined();
    }
    return finish(match.matchUpId, outcome, carry);
  }
  const fresh = play();
  expect.soft(play(NOT_PLAYED)).toStrictEqual(fresh);
  expect(play(AWAITING_RESULT)).toStrictEqual(fresh);
});

it.each([DEFAULTED, RETIRED, DOUBLE_DEFAULT, WALKOVER, DOUBLE_WALKOVER] as const)(
  'resolves an awaiting score when %s arrives without points',
  (matchUpStatus) => {
    const walk = matchUpStatus === WALKOVER || matchUpStatus === DOUBLE_WALKOVER;
    const double = matchUpStatus === DOUBLE_DEFAULT || matchUpStatus === DOUBLE_WALKOVER;
    const result = { matchUpStatus, ...(!double && { winningSide: 1 }) };
    function play(waiting: boolean) {
      start();
      generate({ drawSize: 4 });
      const match = at('Main', 1);
      if (waiting) {
        enter(match, { matchUpStatus: RETIRED, winningSide: 1, score: partial });
        enter(match, { matchUpStatus: AWAITING_RESULT });
        expect(stored(match.matchUpId)).toMatchObject({ matchUpStatus: AWAITING_RESULT, score: partial });
      }
      const answer = finish(match.matchUpId, { ...result, ...(!waiting && !walk && { score: partial }) }, false);
      if (walk) expect.soft(stored(match.matchUpId)).not.toHaveProperty('score');
      else expect.soft(stored(match.matchUpId).score).toMatchObject(partial);
      return answer;
    }
    expect(play(true)).toStrictEqual(play(false));
  },
);

it('takes a replacement score over the points that were awaiting a result', () => {
  function play(waiting: boolean) {
    start();
    generate({ eventType: DOUBLES, drawSize: 4 });
    const match = at('Main', 1);
    if (waiting) {
      enter(match, { matchUpStatus: RETIRED, winningSide: 1, score: partial });
      enter(match, { matchUpStatus: AWAITING_RESULT });
      expect(stored(match.matchUpId).score).toMatchObject(partial);
    }
    const score = { sets: [{ setNumber: 1, side1Score: 4, side2Score: 2 }] };
    const answer = finish(match.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1, score }, false);
    expect(stored(match.matchUpId).score).toMatchObject(score);
    return answer;
  }
  expect(play(true)).toStrictEqual(play(false));
});

it('leaves a played match in progress when it is called not played', () => {
  start();
  generate({ drawSize: 4 });
  const match = at('Main', 1);
  enter(match, played(1));
  enter(match, { matchUpStatus: NOT_PLAYED });
  expect(stored(match.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
});

const teamCalls: [string, number, MatchUpOutcome][] = [
  ['direct double default', 0, { matchUpStatus: DOUBLE_DEFAULT }],
  ['direct win', 0, { matchUpStatus: DEFAULTED, winningSide: 2 }],
  ['direct retirement', 0, { matchUpStatus: RETIRED, winningSide: 2 }],
  ['direct walkover', 0, { matchUpStatus: WALKOVER, winningSide: 1 }],
  ['first line', 1, played(2)],
  ['line double default', 1, { matchUpStatus: DOUBLE_DEFAULT }],
  ['unfinished line', 1, { matchUpStatus: IN_PROGRESS, score: partial }],
  ['abandoned line', 1, { matchUpStatus: ABANDONED }],
];

it.each(teamCalls)('on a team match marked not played, takes the %s', (_name, line, outcome) => {
  function play(earlier: boolean) {
    start();
    generateTeams({ drawSize: 4 });
    const match = at('Main', 1);
    if (earlier) {
      enter(match, { matchUpStatus: NOT_PLAYED });
      expect(stored(match.matchUpId).matchUpStatus).toBe(NOT_PLAYED);
      expect(stored(match.matchUpId).winningSide).toBeUndefined();
    }
    const target = line ? lines(match)[line - 1] : match;
    return finish(target.matchUpId, outcome, true);
  }
  expect(play(true)).toStrictEqual(play(false));
});

it.each([true, false])('clears a line while the team result is not played, previously won %s', (won) => {
  function play(earlier: boolean) {
    start();
    generateTeams({ drawSize: 4 });
    const match = at('Main', 1);
    const line = lines(match)[0];
    const empty = standing();
    enter(line, won ? played(1) : { matchUpStatus: DOUBLE_WALKOVER });
    const sides = structuredClone(stored(match.matchUpId).sides);
    if (earlier) {
      enter(match, { matchUpStatus: NOT_PLAYED, ...(won && { score: partial }) });
      expect(stored(match.matchUpId).matchUpStatus).toBe(NOT_PLAYED);
    }
    const answer = finish(line.matchUpId, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }, false);
    expect(answer.display).toStrictEqual(empty);
    expect(stored(match.matchUpId).sides).toStrictEqual(sides);
    return answer;
  }
  expect(play(true)).toStrictEqual(play(false));
});

it('accepts the same walkover on an unnamed line after a team is marked not played', () => {
  const singles = {
    collectionName: 'Singles',
    collectionId: 'singles',
    matchUpType: SINGLES,
    matchUpCount: 3,
    setValue: 1,
  };
  const tieFormat = { collectionDefinitions: [singles], winCriteria: { aggregateValue: true } };
  const play = (earlier: boolean) => {
    start();
    generate({ eventType: TEAM, tieFormat, drawSize: 4 });
    const scoring = { requireParticipantsForScoring: true, propagateExitStatus: true };
    expect(engine.attachPolicies({ policyDefinitions: { scoring }, allowReplacement: true }).success).toBe(true);
    const match = at('Main', 1);
    if (earlier) enter(match, { matchUpStatus: NOT_PLAYED });
    const line = lines(match)[1];
    expect(line.sides?.some((side) => side.participantId)).toBeFalsy();
    const answer = finish(line.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, true);
    expect(stored(line.matchUpId)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(stored(match.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
    return answer;
  };
  const fresh = play(false);
  expect(play(true)).toStrictEqual(fresh);
});

const handWin: MatchUpOutcome = {
  winningSide: 1,
  score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 0, winningSide: 1 }] },
};
const standingLines: [number, MatchUpOutcome][] = [
  [0, handWin],
  [1, handWin],
  [2, handWin],
  [2, { matchUpStatus: WALKOVER, winningSide: 1 }],
  [2, { matchUpStatus: DEFAULTED, winningSide: 1 }],
  [2, { matchUpStatus: DOUBLE_DEFAULT }],
  [1, { matchUpStatus: DOUBLE_DEFAULT }],
  [1, { matchUpStatus: DEFAULTED, winningSide: 2 }],
  [1, { matchUpStatus: RETIRED, winningSide: 2 }],
  [1, { matchUpStatus: DOUBLE_WALKOVER }],
];

it.each(standingLines)('counts %i standing line wins when replacing NOT_PLAYED with %j', (count, outcome) => {
  function play(previous?: MatchUpOutcome) {
    start();
    generateTeams({ drawSize: 8, participantsCount: 8 });
    const first = at('Main', 1, 2);
    const next = winnerGoesTo(first);
    for (const line of lines(first).slice(0, count)) enter(line, played(1));
    const held = structuredClone(stored(first.matchUpId).tieMatchUps);
    const arrivingPlayers = () => stored(next.matchUpId).sides?.find((s) => s.sideNumber === 2)?.lineUp;
    if (count === 2) expect(arrivingPlayers()).toHaveLength(3);
    if (previous) {
      enter(first, previous);
      // Without a score, NOT_PLAYED leaves an undecided tally in progress.
      const status = count === 1 && !previous.score ? IN_PROGRESS : NOT_PLAYED;
      expect(stored(first.matchUpId).matchUpStatus).toBe(status);
      expect(stored(first.matchUpId).winningSide).toBeUndefined();
      expect(stored(first.matchUpId).tieMatchUps).toStrictEqual(held);
      expect(arrivingPlayers()).toBeUndefined();
    }
    const manual = outcome === handWin;
    const answer = finish(first.matchUpId, outcome, !manual && count === 1, manual);
    const dual = stored(first.matchUpId);
    if (manual) expect(dual.disableAutoCalc).toBe(true);
    else if (outcome.matchUpStatus === WALKOVER || outcome.matchUpStatus === DOUBLE_WALKOVER)
      expect.soft(dual).not.toHaveProperty('score');
    else
      expect.soft(dual.score).toStrictEqual({
        sets: [{ side1Score: count, side2Score: 0, ...(count === 2 && { winningSide: 1 }) }],
        scoreStringSide1: `${count}-0`,
        scoreStringSide2: `0-${count}`,
      });
    if (count === 2 && outcome.winningSide === 1) expect.soft(arrivingPlayers()).toHaveLength(3);
    else expect.soft(arrivingPlayers()).toBeUndefined();
    return answer;
  }
  const fresh = play();
  expect.soft(play({ matchUpStatus: NOT_PLAYED })).toStrictEqual(fresh);
  expect(play({ matchUpStatus: NOT_PLAYED, score: partial })).toStrictEqual(fresh);
});

it('carries an exit through a consolation marked not played without adding a line-up at the next award', () => {
  function play(waiting: boolean) {
    start();
    engine.reset();
    const profile = {
      drawId,
      drawType: COMPASS,
      drawSize: 8,
      participantsCount: 7,
      eventType: TEAM,
      tieFormat: threeSingles,
    };
    mocks.generateTournamentRecord({ drawProfiles: [structuredClone(profile)], nonRandom: 31, setState: true });
    attachTeamLineUps(drawId);
    const carry = { propagateExitStatus: true };
    enter(at('East', 1, 2), { matchUpStatus: WALKOVER, winningSide: 2 }, carry);
    enter(at('East', 1, 3), { matchUpStatus: RETIRED, winningSide: 1 }, carry);
    const receiver = at('West', 1, 2);
    if (waiting) enter(receiver, { matchUpStatus: NOT_PLAYED });
    const next = winnerGoesTo(receiver);
    // Entering NOT_PLAYED also saves the two seat numbers. The carry must leave those keys as it found them.
    const seats = () => stored(receiver.matchUpId).sides?.map(({ lineUp: _lineUp, ...seat }) => seat);
    const before = seats();
    expect(stored(next.matchUpId).matchUpStatus).toBe(WALKOVER);
    if (waiting) expect(stored(receiver.matchUpId).matchUpStatus).toBe(NOT_PLAYED);
    const prepared = structuredClone(storedRecord());
    const params = {
      drawId,
      matchUpId: at('East', 1, 4).matchUpId,
      outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
      ...carry,
    };
    const call = playCall({ prepared, params });
    expect(call.result.success).toBe(true);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    expect(stored(receiver.matchUpId)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    const after = stored(next.matchUpId);
    expect(after).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [2, 3] });
    expect(after.sides?.find((s) => s.sideNumber === 1)?.lineUp).toHaveLength(3);
    expect.soft(after.sides?.find((s) => s.sideNumber === 2)?.lineUp).toBeUndefined();
    expect(seats()).toStrictEqual(before);
    return { reply: call.result, record: snapshot(true).record, display: standing(), award: after };
  }
  const fresh = play(false);
  expect(play(true)).toStrictEqual(fresh);
});
