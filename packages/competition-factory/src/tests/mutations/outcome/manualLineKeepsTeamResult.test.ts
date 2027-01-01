import {
  at,
  clear,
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
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPLETED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function start(withLineUps = true) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  const profile = { drawSize: 4, tieFormat: threeSingles };
  if (withLineUps) generateTeams(profile);
  else generate({ ...profile, eventType: TEAM });
  const dual = at('Main', 1);
  const [first, second] = lines(dual);
  const final = winnerGoesTo(dual);
  return { dual, first, second, final };
}

const state = () => ({ record: snapshot().record, standings: standing() });

function submit(matchUpId: string, outcome: object, flags: object = {}) {
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...flags } });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect.soft(rec).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
  expect(call.result.success).toBe(true);
  return call.result;
}

const hand = { disableAutoCalc: true };
const nextAward = { matchUpStatus: WALKOVER, winningSide: 2 };

it.each([
  [DOUBLE_WALKOVER, played(1), { disableAutoCalc: false }],
  [DOUBLE_DEFAULT, { matchUpStatus: RETIRED, winningSide: 1 }, { disableAutoCalc: false, enableAutoCalc: true }],
] as const)(
  'keeps both teams out of the final under a manual %s until the team award changes',
  (matchUpStatus, outcome, flags) => {
    function play(previous: boolean) {
      const { dual, first, second, final } = start();
      enter(second, played(1));
      if (previous) enter(dual, { matchUpStatus }, hand);
      else enter(dual, nextAward, hand);
      const held = structuredClone(stored(dual.matchUpId));
      const before = structuredClone(stored(final.matchUpId));
      const line = submit(first.matchUpId, outcome, previous ? flags : {});
      expect
        .soft(line)
        .toStrictEqual(
          previous
            ? { success: true, context: {}, tieMatchUpResult: { success: true, score: held.score } }
            : { success: true },
        );
      expect.soft(stored(final.matchUpId)).toStrictEqual(before);
      expect(stored(dual.matchUpId).matchUpStatus).toBe(held.matchUpStatus);
      expect(stored(dual.matchUpId).winningSide).toBe(held.winningSide);
      expect(stored(dual.matchUpId).disableAutoCalc).toBe(true);
      if (previous) enter(dual, nextAward);
      expect.soft(stored(final.matchUpId).drawPositions).toStrictEqual([2]);
      return state();
    }
    const fresh = play(false);
    expect(play(true)).toStrictEqual(fresh);
  },
);

it.each([true, false])('keeps the team winner on a line clear with line-ups %s', (withLineUps) => {
  function play(changed: boolean) {
    const { dual, first, final } = start(withLineUps);
    enter(dual, { matchUpStatus: COMPLETED, winningSide: 1 }, hand);
    if (changed) {
      if (withLineUps) enter(first, played(2));
      const answer = submit(first.matchUpId, withLineUps ? clear : { score: { sets: [] } }, { disableAutoCalc: false });
      expect.soft(answer).toStrictEqual({ success: true, connectedStructures: undefined });
    }
    expect.soft(stored(final.matchUpId).drawPositions).toStrictEqual([1]);
    expect(stored(dual.matchUpId).winningSide).toBe(1);
    expect(stored(dual.matchUpId).disableAutoCalc).toBe(true);
    // An omitted status can leave a blank line score. Check the line's
    // decision and compare the entire team and final apart from that score.
    const { record, entities } = snapshot();
    if (!withLineUps) {
      const line = entities.get('line ' + first.matchUpId)?.content;
      expect(line).toHaveProperty('matchUpStatus', TO_BE_PLAYED);
      expect(line).not.toHaveProperty('winningSide');
      if (line && 'score' in line) delete line.score;
    }
    return { record, standings: standing() };
  }
  const fresh = play(false);
  expect(play(true)).toStrictEqual(fresh);
});

it('leaves the final empty when the team and line are cleared separately', () => {
  function play(removeTeam: boolean, fresh = false) {
    const { dual, first, second, final } = start();
    if (!fresh || !removeTeam) {
      enter(second, played(1));
      enter(dual, { matchUpStatus: DOUBLE_WALKOVER }, hand);
    } else enter(dual, clear, hand);
    const sides = structuredClone(stored(dual.matchUpId).sides);
    if (!fresh) {
      enter(first, played(1), { disableAutoCalc: false });
      enter(removeTeam ? dual : first, clear);
    }
    expect.soft(stored(final.matchUpId).drawPositions).toStrictEqual([]);
    // A team result prepares both line-ups. Clearing it leaves those exact sides in place.
    expect(stored(dual.matchUpId).sides).toStrictEqual(sides);
    const { record, entities } = snapshot();
    const team = entities.get('match ' + dual.matchUpId)?.content;
    if (removeTeam && team && 'sides' in team) delete team.sides;
    return { record, standings: standing() };
  }
  expect.soft(play(false)).toStrictEqual(play(false, true));
  expect(play(true)).toStrictEqual(play(true, true));
});

it('keeps the assignment refusal on an unnamed line under manual scoring', () => {
  const { dual, first } = start(false);
  expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  const prepared = structuredClone(storedRecord());
  const call = playCall({
    prepared,
    params: { drawId, matchUpId: first.matchUpId, outcome: nextAward, disableAutoCalc: false },
  });
  expect(call.result.error).toEqual(MISSING_ASSIGNMENTS);
  expect(call.notices).toStrictEqual([]);
  expect(storedRecord()).toStrictEqual(prepared);
});

it.each([true, false])('ignores a repeated double walkover on a manual line, score supplied %s', (scored) => {
  const score = { sets: [{ setNumber: 1, side1Score: 1, side2Score: 3 }] };
  const outcome = { matchUpStatus: DOUBLE_WALKOVER, ...(scored && { score }) };
  const flags = { disableAutoCalc: false };
  function play(repeat: boolean) {
    setClock('2026-10-25T00:01:00.000Z');
    const tieFormat = { ...threeSingles, winCriteria: { aggregateValue: true } };
    generate({ drawSize: 4, eventType: TEAM, tieFormat });
    const scoring = { requireParticipantsForScoring: true };
    expect(engine.attachPolicies({ policyDefinitions: { scoring }, allowReplacement: true }).success).toBe(true);
    const dual = at('Main', 1);
    const line = lines(dual)[2];
    const { matchUpId } = line;
    expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
    enter(line, repeat ? structuredClone(outcome) : { matchUpStatus: DOUBLE_WALKOVER }, flags);
    expect(stored(matchUpId).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(stored(matchUpId)).not.toHaveProperty('score');
    if (repeat) {
      const prepared = structuredClone(storedRecord());
      const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...flags } });
      expect.soft(call.result).toStrictEqual({ success: true });
      expect.soft(call.v1Writes).toBe(0);
      expect.soft(call.notices).toStrictEqual([]);
      expect.soft(stored(matchUpId)).not.toHaveProperty('score');
      expect.soft(storedRecord()).toStrictEqual(prepared);
    }
    return state();
  }
  const fresh = play(false);
  expect(play(true)).toStrictEqual(fresh);
});
