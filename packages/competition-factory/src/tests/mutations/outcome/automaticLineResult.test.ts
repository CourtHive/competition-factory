import {
  at,
  drawId,
  enter,
  generate,
  generateTeams,
  lines,
  played,
  standing,
  win,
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
import { CLEAR as clear, threeSingles } from './ruleExamples/teamFreshDraw';

// constants and types
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPLETED,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const partial: MatchUpOutcome = {
  matchUpStatus: IN_PROGRESS,
  score: { sets: [{ setNumber: 1, side1Score: 1, side2Score: 3 }] },
};
const retired: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 2 };
const calls: [string, MatchUpOutcome, number, boolean, boolean][] = [
  ['first retirement', retired, 0, false, false],
  ['unfinished score', partial, 0, false, false],
  ['clear of an empty line', clear, 0, false, false],
  ['clear of a retirement', clear, 2, false, false],
  ['second win without a team result', played(2), 2, false, false],
  ['first win under a hand result', played(2), 0, true, false],
  ['second win for the hand winner', played(1), 1, true, true],
  ['second win for the other team', played(2), 2, true, true],
  ['first win with the next match played', played(2), 0, true, true],
  ['clear under a hand result', clear, 2, true, true],
];

it.each(calls)(
  'keeps manual scoring when enableAutoCalc accompanies a line call: %s',
  (_name, outcome, prior, manual, held) => {
    function play(enable: boolean) {
      setSubscriptions({ subscriptions: {} });
      setClock('2026-10-25T00:01:00.000Z');
      generateTeams({ drawSize: 8, participantsCount: 8 });
      const dual = at('Main', 1);
      const next = winnerGoesTo(dual);
      const hand = { disableAutoCalc: true };
      const result = { matchUpStatus: COMPLETED, winningSide: 1 };
      if (manual) enter(dual, result, hand);
      else expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
      if (held) {
        win(at('Main', 1, 2), 1);
        enter(next, result, hand);
      }
      const [first, second] = lines(dual);
      const clearing = outcome.matchUpStatus === TO_BE_PLAYED;
      const line = clearing ? first : second;
      const fresh = standing();
      if (prior) enter(first, clearing ? retired : played(prior));
      const before = snapshot().record;
      const onward = structuredClone(stored(next.matchUpId));
      const prepared = structuredClone(storedRecord());
      const params = {
        drawId,
        matchUpId: line.matchUpId,
        outcome: structuredClone(outcome),
        ...(enable && { enableAutoCalc: true }),
      };
      const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
      const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
      const call = playCall({ prepared, params });
      expect(call.result.success).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      expect.soft(rec.mock.calls).toHaveLength(0);
      expect.soft(old.mock.calls).toHaveLength(0);
      expect.soft(call.v1Writes).toBe(0);
      expect(stored(line.matchUpId).matchUpStatus).toBe(outcome.matchUpStatus ?? COMPLETED);
      const team = stored(dual.matchUpId);
      expect(team.disableAutoCalc).toBe(true);
      expect(team.winningSide).toBe(manual ? 1 : undefined);
      expect(team.matchUpStatus).toBe(manual ? COMPLETED : TO_BE_PLAYED);
      expect(stored(next.matchUpId)).toStrictEqual(onward);
      if (clearing) expect(standing()).toStrictEqual(fresh);
      return { before, reply: call.result, record: snapshot().record, display: standing() };
    }
    const fresh = play(false);
    expect(play(true)).toStrictEqual(fresh);
  },
);

it('retains the missing-assignment reply for a walkover on an unnamed manual line with the enable flag', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generate({ eventType: TEAM, tieFormat: threeSingles, drawSize: 4 });
  const scoring = { requireParticipantsForScoring: true };
  expect(engine.attachPolicies({ policyDefinitions: { scoring }, allowReplacement: true }).success).toBe(true);
  const dual = at('Main', 1);
  expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  const line = lines(dual)[0];
  expect(line.sides?.some((s) => s.participantId)).toBeFalsy();
  const before = snapshot();
  const prepared = structuredClone(storedRecord());
  const outcome = { matchUpStatus: WALKOVER, winningSide: 1 };
  const params = { drawId, matchUpId: line.matchUpId, outcome, enableAutoCalc: true };
  const call = playCall({ prepared, params });
  expect(call.result.error).toStrictEqual(MISSING_ASSIGNMENTS);
  expect(call.notices).toStrictEqual([]);
  expect(snapshot()).toStrictEqual(before);
});

it('a duplicate double walkover on a manual line leaves its score as entered', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawSize: 4 });
  const dual = at('Main', 1);
  expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  const [line] = lines(dual);
  const { matchUpId } = line;
  const outcome = { matchUpStatus: DOUBLE_WALKOVER };
  enter(line, outcome);
  expect(stored(matchUpId).matchUpStatus).toBe(DOUBLE_WALKOVER);
  const before = snapshot();
  const prepared = structuredClone(storedRecord());
  const params = { drawId, matchUpId, outcome: { ...outcome, score: partial.score }, enableAutoCalc: true };
  const call = playCall({ prepared, params });
  expect(call.v1Writes).toBe(0);
  expect.soft(call.result).toStrictEqual({ success: true });
  expect.soft(call.notices).toStrictEqual([]);
  expect.soft(snapshot()).toStrictEqual(before);
});

it('returns the same team tally on a repeated double walkover under a team walkover', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawSize: 4, tieFormat: threeSingles });
  const dual = at('Main', 1);
  const [line] = lines(dual);
  const outcome = { matchUpStatus: DOUBLE_WALKOVER };
  enter(line, outcome);
  enter(dual, { matchUpStatus: WALKOVER, winningSide: 1 });
  const prepared = structuredClone(storedRecord());
  const before = snapshot().record;
  const params = { drawId, matchUpId: line.matchUpId, outcome };
  const plain = playCall({ prepared, params });
  const call = playCall({ prepared, params: { ...params, enableAutoCalc: true } });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.v1Writes).toBe(0);
  expect(plain.result).toStrictEqual({
    success: true,
    tieMatchUpResult: { success: true, score: stored(dual.matchUpId).score },
  });
  expect.soft(call.result).toStrictEqual(plain.result);
  expect.soft(call.notices).toStrictEqual(plain.notices);
  expect(snapshot().record).toStrictEqual(before);
});

it('keeps a repeated double walkover unscored when both scoring flags accompany it', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawSize: 4, tieFormat: threeSingles });
  const dual = at('Main', 1);
  enter(dual, { matchUpStatus: COMPLETED, winningSide: 1 }, { disableAutoCalc: true });
  const [line] = lines(dual);
  const outcome = { matchUpStatus: DOUBLE_WALKOVER };
  enter(line, outcome);
  const before = snapshot();
  const prepared = structuredClone(storedRecord());
  const params = {
    drawId,
    matchUpId: line.matchUpId,
    outcome: { ...outcome, score: partial.score },
    enableAutoCalc: true,
    disableAutoCalc: false,
  };
  const call = playCall({ prepared, params });
  expect(call.result).toStrictEqual({ success: true });
  expect.soft(call.notices).toStrictEqual([]);
  expect.soft(stored(line.matchUpId)).not.toHaveProperty('score');
  expect.soft(snapshot()).toStrictEqual(before);
  expect(call.v1Writes).toBe(0);
});
