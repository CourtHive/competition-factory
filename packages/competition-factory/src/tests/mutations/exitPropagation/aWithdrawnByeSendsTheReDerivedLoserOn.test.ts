import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';
import {
  getDrawDefinition,
  getDrawMatchUps,
  observeMutation,
  clearOutcome,
  projectDraw,
  normalize,
} from '@Tests/testHarness/exitPropagation/transitions';

// constants
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { OLYMPIC } from '@Constants/drawDefinitionConstants';

/**
 * A WITHDRAWN BYE SENDS THE RE-DERIVED LOSER ON (census A1 case 28, DO_UNDO_IDENTITY, OLYMPIC 32/29: 9100068).
 *
 * `West|1|2` stands DEFAULTED over Tyrone Bukowski, PENDING: the seat opposite awaits `East|1|3`'s loser, so the default
 * has no winningSide and Bukowski goes nowhere yet. `West|1|4` likewise holds a pending carried walkover awaiting
 * `East|1|8`'s loser. The probe makes `East|1|3` a double walkover, whose BYE takes `West|1|2`'s empty seat: Bukowski
 * goes on in `West` past it. Clearing the probe withdraws the BYE and re-derives `West|1|2` to the pending default it
 * held, and the draw is as it was.
 *
 * Then the awaited participants arrive. `East|1|3`'s loser takes `West|1|2`, which is decided for them, and the
 * re-derived default's loser is directed on: Bukowski carries it into `South|1|1`, past its BYE, and into `South|2|1`.
 * `East|1|8`'s loser takes `West|1|4`, whose carrier goes on past `South|1|2`'s BYE into the same matchUp carrying a
 * walkover, and the two exits converge. Before the fix the re-derivation stopped at `West|1|2`: the loser it decides
 * was never directed again (`settleForwardConsequences`, question 2).
 */

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const scoreable = (matchUp: any) => (matchUp?.sides ?? []).filter((side: any) => side?.participantId).length === 2;
const find = (matchUps: any[], key: string) => matchUps.find((matchUp: any) => coordinate(matchUp) === key);
const occupants = (matchUp: any) =>
  (matchUp?.sides ?? []).map((side: any) => side?.participantId ?? (side?.bye ? 'BYE' : undefined));

const CONFIG = { drawType: OLYMPIC, propagateExitStatus: true, participantsCount: 29, drawSize: 32, seed: 9100068 };
const POLICY = undefined;
const SCHEDULE: Step[] = [
  at('East|1|14', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East|1|7', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East|1|2', { matchUpStatus: DOUBLE_WALKOVER }),
  at('East|1|4', { matchUpStatus: DEFAULTED, winningSide: 1 }),
];
const PROBE = at('East|1|3', { matchUpStatus: DOUBLE_WALKOVER });
// the participants the two pending exits in West await
const ARRIVALS: Step[] = [at('East|1|3', { winningSide: 1 }), at('East|1|8', { winningSide: 1 })];

/** the schedule as the census replayed it (a step at a matchUp not ready to be scored is skipped), then the probe and its clear */
function roundTrip(drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId, POLICY)).toEqual(true);
  for (const step of SCHEDULE) {
    const target = find(getDrawMatchUps(drawId), coordinate(step));
    if (!scoreable(target)) continue;
    const result = observeMutation({ ...mutation(target, step.outcome), drawId });
    expect(result.thrown).toBeUndefined();
  }
  const scheduled = getDrawMatchUps(drawId);
  const before = normalize(projectDraw(getDrawDefinition(drawId)));
  const probe = find(scheduled, coordinate(PROBE));
  const forward = observeMutation({ ...mutation(probe, PROBE.outcome), drawId });
  expect(forward.error).toBeUndefined();
  const cleared = observeMutation({ ...mutation(probe, clearOutcome), drawId });
  expect(cleared.error).toBeUndefined();
  const after = getDrawMatchUps(drawId);
  const restored = normalize(projectDraw(getDrawDefinition(drawId)));
  const arrive = () => {
    for (const step of ARRIVALS) {
      const target = find(getDrawMatchUps(drawId), coordinate(step));
      expect(observeMutation({ ...mutation(target, step.outcome), drawId }).error).toBeUndefined();
    }
    return getDrawMatchUps(drawId);
  };
  return { scheduled, after, before, restored, arrive };
}
const mutation = (matchUp: any, outcome: any) => ({
  propagateExitStatus: CONFIG.propagateExitStatus,
  matchUpId: matchUp.matchUpId,
  outcome,
});

it('the probe and its clear leave the scheduled draw, the default pending; the arrivals send its loser on', () => {
  const { scheduled, after, before, restored, arrive } = roundTrip('re-derived-loser');
  expect(restored).toEqual(before);
  const loser = find(scheduled, 'West|1|2').sides.find((side: any) => side.sideNumber === 2).participantId;
  expect(loser).toBeDefined();
  // pending, before and after the round trip: no winner, nobody opposite, and nobody sent on into South
  for (const matchUps of [scheduled, after]) {
    const pending = find(matchUps, 'West|1|2');
    expect(pending.matchUpStatus).toEqual(DEFAULTED);
    expect(pending.winningSide).toBeUndefined();
    expect(occupants(pending)).toEqual([undefined, loser]);
    expect(occupants(find(matchUps, 'South|2|1'))).toEqual([undefined, undefined]);
  }

  // the arrivals: `West|1|2` is decided for the arrival, and the two carriers converge in `South|2|1`
  const resolved = arrive();
  expect(find(resolved, 'West|1|2')).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(find(resolved, 'West|1|4')).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  const final = find(resolved, 'South|2|1');
  expect(occupants(final)).toContain(loser);
  expect(final.matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(final.winningSide).toBeUndefined();
  const sources = Object.values(final.sideExitProvenance ?? {}).map((entry: any) => entry.sourceMatchUpId);
  const westIds = ['West|1|2', 'West|1|4'].map((key) => find(resolved, key).matchUpId);
  expect(sources.toSorted()).toEqual(westIds.toSorted());
});
