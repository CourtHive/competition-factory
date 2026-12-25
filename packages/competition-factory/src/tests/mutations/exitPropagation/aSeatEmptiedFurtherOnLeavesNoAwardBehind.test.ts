import { getDrawMatchUps, observeMutation, clearOutcome } from '@Tests/testHarness/exitPropagation/transitions';
import {
  checkIntegrity,
  getDrawDefinition,
  projectDraw,
  projectRoundTrip,
} from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A SEAT EMPTIED FURTHER ON LEAVES NO AWARD BEHIND (census A1 residue R3b, COMPASS 32/30 seed 20733408 under
 * `doubleExitPropagateBye: false`, the schedule of `aLoserWhoIsNobodyHoldsNoSeat`).
 *
 * A winner is set only where a seat is held. `East|1|5`'s and `East|1|8`'s walkovers send carriers into `West|1|3` and
 * `West|1|4`, each PENDING for the loser of `East|1|6` / `East|1|7`; `East|1|2`'s double walkover leaves a produced
 * walkover pending in `West|2|1`. Nothing reaches South. The probe, `East|1|4`'s walkover, sends its loser into
 * `West|1|2`, pending for `East|1|3`'s loser; clearing it takes them back and leaves the draw the standing results reach.
 *
 * When `East|1|6` and `East|1|7` are played their losers arrive in West, each carried walkover is decided for the
 * arrival, and the two carriers go on into `South|1|2` and converge: a double walkover, whose produced walkover waits
 * pending in `South|2|1` beside the empty dp 2, and reserves dp 2 in `South|3|1` for its arrival, awarding nobody there.
 * With `East|1|3`'s loser in `West|1|2`, the probe's carrier is beaten there at once and carried through
 * `South|1|1`'s BYE into dp 2, carrying a walkover. The two walkovers meet there. Clearing the probe must take the
 * carrier back through the BYE and restore the original pending exit and its reservation. Nobody played in South.
 */

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const find = (drawId: string, key: string) =>
  getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === key);

// the legacy `matchUpStatusCodes` are left out: they are F1's, exempt from the round trip and counted on their own
// ledger (the cleared draw reads `['', 'WO']` on `South|2|1`, which forward play leaves blank)
const withoutCodes = (projection: any[]) =>
  projection.map((structure) => ({
    ...structure,
    matchUps: structure.matchUps.map((row: any[]) => row.filter((_: any, index: number) => index !== 4)),
  }));
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 30, drawSize: 32, seed: 20733408 };
const STANDING = [
  at('East|1|5', { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East|1|8', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East|1|2', { matchUpStatus: DOUBLE_WALKOVER }),
];
const PROBE = at('East|1|4', { matchUpStatus: WALKOVER, winningSide: 2 });
// the losers the carried walkovers in `West|1|3` and `West|1|4` await, and the one the probe's carrier meets
const ARRIVALS = [at('East|1|6', { winningSide: 1 }), at('East|1|7', { winningSide: 1 })];
const OPPONENT = at('East|1|3', { winningSide: 1 });

function pending(drawId: string, key: string, matchUpStatus = WALKOVER) {
  const matchUp = find(drawId, key);
  expect(matchUp.matchUpStatus, key).toEqual(matchUpStatus);
  expect(matchUp.winningSide, key).toBeUndefined();
  return matchUp;
}

function standing(drawId: string, extra: Step[] = []) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId, POLICY_OFF)).toEqual(true);
  for (const step of [...STANDING, ...extra]) enter(drawId, step);
}

function enter(drawId: string, step: Step) {
  const { matchUpId } = find(drawId, coordinate(step));
  const observed = observeMutation({ propagateExitStatus: true, matchUpId, outcome: step.outcome, drawId });
  expect(observed.error).toBeUndefined();
  return matchUpId;
}

it('a loser carried into a pending exit and taken back leaves the draw the standing results reach', () => {
  const drawId = 'seat-emptied-pending';
  standing(drawId);
  const forward = withoutCodes(projectDraw(getDrawDefinition(drawId)));

  // the forward state: every exit pending, nobody advanced, nothing in South
  expect(pending(drawId, 'West|1|3').sides.map((side: any) => !!side.participantId)).toEqual([true, false]);
  expect(pending(drawId, 'West|1|4').sides.map((side: any) => !!side.participantId)).toEqual([false, true]);
  expect(pending(drawId, 'West|2|1').sides.some((side: any) => side.participantId)).toEqual(false);
  expect(find(drawId, 'South|1|2').matchUpStatus).toEqual(TO_BE_PLAYED);

  const matchUpId = enter(drawId, PROBE);
  // the probe's loser waits in `West|1|2` for their opponent, and goes no further
  const probed = pending(drawId, 'West|1|2');
  expect(probed.sides[0].participantId).toBeUndefined();
  expect(probed.sides[1].participantId).toBeDefined();
  expect(find(drawId, 'South|2|1').sides.some((side: any) => side.participantId)).toEqual(false);
  const cleared = observeMutation({ propagateExitStatus: true, matchUpId, outcome: clearOutcome, drawId });
  expect(cleared.error).toBeUndefined();
  expect(withoutCodes(projectDraw(getDrawDefinition(drawId)))).toEqual(forward);
});

it('the arrivals converge the carriers in South, and the produced walkover there reserves its seat ahead', () => {
  const drawId = 'seat-emptied-reservation';
  standing(drawId, ARRIVALS);
  expect(find(drawId, 'West|1|3')).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(find(drawId, 'West|1|4')).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(find(drawId, 'South|1|2').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  // the produced walkover waits over the empty dp 2
  const produced = pending(drawId, 'South|2|1');
  expect(produced.sides.some((side: any) => side.participantId)).toEqual(false);
  expect(produced.drawPositions.filter(Boolean)).toEqual([2]);
  // and reserves the empty position one round on for the arrival it awaits, awarding nobody there
  const ahead = find(drawId, 'South|3|1');
  expect(ahead.drawPositions?.filter(Boolean)).toEqual([2]);
  expect(ahead.sides.some((side: any) => side.participantId)).toEqual(false);
  expect(ahead.winningSide).toBeUndefined();
});

it('clearing a carry through a BYE restores the independent pending exit and its reservation', () => {
  const drawId = 'seat-emptied-converged';
  standing(drawId, [...ARRIVALS, OPPONENT]);
  const beforeEntry = projectRoundTrip(getDrawDefinition(drawId));
  const matchUpId = enter(drawId, PROBE);
  // the probe's carrier is beaten by the opponent already there, who advances; the carrier goes on into dp 2
  const decided = find(drawId, 'West|1|2');
  expect(decided).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  const carrier = decided.sides[1].participantId;
  const southTwo = find(drawId, 'South|2|1');
  expect(southTwo.matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(southTwo.winningSide).toBeUndefined();
  expect(southTwo.sides.map((side: any) => side.participantId)).toContain(carrier);
  pending(drawId, 'South|3|1');

  const cleared = observeMutation({ propagateExitStatus: true, matchUpId, outcome: clearOutcome, drawId });
  expect(cleared.error).toBeUndefined();
  expect(find(drawId, 'West|1|2').matchUpStatus).toBe(TO_BE_PLAYED);
  const pendingAgain = pending(drawId, 'South|2|1');
  expect(pendingAgain.sides.some((side: any) => side.participantId)).toBe(false);
  const reservation = find(drawId, 'South|3|1');
  expect(reservation.drawPositions.filter(Boolean)).toEqual([2]);
  expect(reservation.winningSide).toBeUndefined();
  expect(projectRoundTrip(getDrawDefinition(drawId))).toStrictEqual(beforeEntry);
  expect(cleared.invariantViolations).toEqual([]);
  expect(checkIntegrity(drawId, matchUpId)).toEqual([]);
});
