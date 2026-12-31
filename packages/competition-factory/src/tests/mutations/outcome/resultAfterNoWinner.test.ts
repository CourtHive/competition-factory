import { at, drawId, enter, generate, generateTeams, lines, played, standing } from './ruleExamples/standingDraw';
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

function finish(matchUpId: string, outcome: MatchUpOutcome, carry: boolean) {
  const prepared = structuredClone(storedRecord());
  const params = { drawId, matchUpId, outcome, propagateExitStatus: carry };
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
