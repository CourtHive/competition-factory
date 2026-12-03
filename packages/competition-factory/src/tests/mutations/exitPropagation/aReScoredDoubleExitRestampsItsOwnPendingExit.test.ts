import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw, replayFailure } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A RE-SCORED DOUBLE EXIT RESTAMPS ITS OWN PENDING EXIT (COMPASS 32/24, `doubleExitPropagateBye: false`, seeds 200696
 * and 200822, shrunk from a targeted COMPASS hunt: both cleared a later probe and the draw did not return to its prior
 * state).
 *
 * Under the policy off a double exit's loser seat carries an exit into its loser matchUp, where it waits for the opponent
 * as a pending exit with nobody in it. When that double exit is re-scored as a double exit again (a feeder's change makes
 * `West|2|1` go from DOUBLE_WALKOVER to DOUBLE_DEFAULT), its loser goes back to the seat its own pending exit holds. That
 * was read as a second exit converging there: the matchUp became a double exit with one side and produced an exit into its
 * winner matchUp. Clearing any later result re-derived the matchUp from its one side, so the produced exit went. The
 * pending exit is now restamped with the new status instead.
 */

const OFF = { progression: { doubleExitPropagateBye: false } };
const config = (seed: number) => ({
  drawType: COMPASS,
  propagateExitStatus: true,
  participantsCount: 24,
  drawSize: 32,
  seed,
});
const at = (structureName: string, roundNumber: number, roundPosition: number, outcome: any) => ({
  structureName,
  roundNumber,
  roundPosition,
  outcome,
});

// 200696: East|1|2's double walkover, re-scored as a default, turns West|2|1 from DOUBLE_WALKOVER to DOUBLE_DEFAULT
const DEFAULT_RESCORE = [
  at('East', 1, 4, { matchUpStatus: DEFAULTED, winningSide: 1 }),
  at('East', 1, 2, { matchUpStatus: DOUBLE_WALKOVER }),
  at('East', 1, 2, { matchUpStatus: DEFAULTED, winningSide: 1 }),
  at('East', 1, 8, { winningSide: 1 }),
];

// 200822: East|1|11's double walkover, re-scored as a walkover, keeps West|2|3 a DOUBLE_WALKOVER with both sides now held
const WALKOVER_RESCORE = [
  at('East', 1, 11, { matchUpStatus: DOUBLE_WALKOVER }),
  at('East', 1, 4, { winningSide: 1 }),
  at('East', 1, 15, { winningSide: 1 }),
  at('East', 1, 9, { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East', 1, 11, { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East', 1, 8, { matchUpStatus: DOUBLE_WALKOVER }),
  at('East', 1, 6, { winningSide: 1 }),
];

const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

function play(seed: number, drawId: string, steps: any[]) {
  setSubscriptions({});
  expect(prepareDraw(config(seed), drawId, OFF)).toBe(true);
  for (const { structureName, roundNumber, roundPosition, outcome } of steps) {
    const target = getDrawMatchUps(drawId).find(
      (matchUp: any) => coordinate(matchUp) === `${structureName}|${roundNumber}|${roundPosition}`,
    );
    const observed = observeMutation({ propagateExitStatus: true, matchUpId: target.matchUpId, outcome, drawId });
    expect(observed.error).toBeUndefined();
    expect(observed.thrown).toBeUndefined();
  }
  return Object.fromEntries(getDrawMatchUps(drawId).map((matchUp: any) => [coordinate(matchUp), matchUp]));
}

const entries = (matchUp: any) => Object.values(matchUp.sideExitProvenance ?? {});

// CONTROL: the double walkover's loser seat leaves a pending walkover in Southwest|1|1, waiting for its opponent
it('leaves a pending walkover in Southwest|1|1 while West|2|1 is a double walkover', () => {
  const before = play(200696, 'restamp-control', DEFAULT_RESCORE.slice(0, 2));
  expect(before['West|2|1'].matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(before['Southwest|1|1']).toMatchObject({ matchUpStatus: WALKOVER });
  expect(entries(before['Southwest|1|1'])).toEqual([
    { matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER, sourceMatchUpId: before['West|2|1'].matchUpId },
  ]);
});

it('restamps the pending exit as a default when West|2|1 becomes a double default', () => {
  const after = play(200696, 'restamp-default', DEFAULT_RESCORE.slice(0, 3));
  expect(after['West|2|1'].matchUpStatus).toEqual(DOUBLE_DEFAULT);
  expect(after['Southwest|1|1'].matchUpStatus).toEqual(DEFAULTED);
  expect(after['Southwest|1|1'].winningSide).toBeUndefined();
  expect(entries(after['Southwest|1|1'])).toEqual([
    { matchUpStatus: DEFAULTED, previousMatchUpStatus: DOUBLE_DEFAULT, sourceMatchUpId: after['West|2|1'].matchUpId },
  ]);
  // nothing converged, so nothing is produced onward
  expect(after['Southwest|2|1'].matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(entries(after['Southwest|2|1'])).toEqual([]);
});

it('keeps the pending walkover in Southwest|1|2 when West|2|3 is re-scored as a double walkover again', () => {
  const after = play(200822, 'restamp-walkover', WALKOVER_RESCORE.slice(0, 5));
  expect(after['West|2|3'].matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(after['Southwest|1|2'].matchUpStatus).toEqual(WALKOVER);
  expect(entries(after['Southwest|1|2'])).toEqual([
    { matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER, sourceMatchUpId: after['West|2|3'].matchUpId },
  ]);
  expect(entries(after['Southwest|2|1'])).toEqual([]);
});

// the shrunk schedules: each relational phase's probe, cleared, returned the draw to the state before it
it.each([
  [200696, DEFAULT_RESCORE],
  [200822, WALKOVER_RESCORE],
])('seed %i replays clean, its relational probes included', (seed, schedule) => {
  setSubscriptions({});
  expect(replayFailure(config(seed), schedule, `restamp-replay-${seed}`, OFF)).toBeNull();
});
