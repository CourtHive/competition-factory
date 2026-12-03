import {
  getDrawMatchUps,
  getDrawDefinition,
  observeMutation,
  projectDraw,
} from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { DOUBLE_WALKOVER, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * A PENDING EXIT SENDS ITS CARRIER OVER ITS LOSER LINK ONLY WHILE AN ARRIVAL DECIDES IT (census A1 int2, provenance
 * set: 36 COMPASS rows under `doubleExitPropagateBye: false`; COMPASS 16/14, `propagateExitStatus: true`, seed
 * 21027146).
 *
 * `East|1|2`'s walkover loser carries the walkover past `West|1|1`'s BYE into `West|2|1`, whose other seat still awaits
 * the winner of `West|1|2`. The exit is pending: `West|2|1` holds a WALKOVER with no winningSide, and the carrier, who
 * is that matchUp's loser, is not yet sent on over its loser link into `Southwest|1|1`.
 *
 * A double walkover at `East|1|3` then produces a walkover in `West|1|2`, decided for the participant already seated
 * there, who arrives at `West|2|1`. The pending exit resolves: it is decided for the arrival, who advances, and the
 * carrier goes on over the loser link into `Southwest|1|1`, carrying the walkover there too, pending in turn.
 *
 * Clearing the double walkover takes the arrival back (`sentOnThrough`). `West|2|1` returns to pending and what its
 * resolution sent over the loser link must come back with it: the draw is the one the two entries left.
 */

const CLEAR = {
  score: { scoreStringSide1: '', scoreStringSide2: '' },
  matchUpStatus: TO_BE_PLAYED,
  winningSide: undefined,
};

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const find = (drawId: string, key: string) =>
  getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === key);
const view = (matchUp: any) => ({
  drawPositions: (matchUp.drawPositions ?? []).filter(Boolean),
  sideExitProvenance: matchUp.sideExitProvenance,
  matchUpStatus: matchUp.matchUpStatus,
  winningSide: matchUp.winningSide,
});

const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 14, drawSize: 16, seed: 21027146 };
const POLICY = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const STEPS = [
  at('East|1|2', { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East|1|4', { matchUpStatus: RETIRED, winningSide: 1, score: { sets: [{ side1Score: 6, side2Score: 3 }] } }),
];
const PROBE = at('East|1|3', { matchUpStatus: DOUBLE_WALKOVER });

it('clearing a double walkover returns the carry its arrival sent over the loser link', () => {
  const drawId = 'standing-loser-link';
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId, POLICY)).toEqual(true);
  for (const step of STEPS) {
    const { matchUpId } = find(drawId, coordinate(step));
    expect(
      observeMutation({ propagateExitStatus: true, matchUpId, outcome: step.outcome, drawId }).error,
    ).toBeUndefined();
  }
  const pending = view(find(drawId, 'West|2|1'));
  expect(pending).toMatchObject({ matchUpStatus: WALKOVER, winningSide: undefined, drawPositions: [2] });
  const unsent = view(find(drawId, 'Southwest|1|1'));
  expect(unsent).toMatchObject({ matchUpStatus: TO_BE_PLAYED, sideExitProvenance: undefined });
  const before = projectDraw(getDrawDefinition(drawId));

  const { matchUpId } = find(drawId, coordinate(PROBE));
  const forward = observeMutation({ propagateExitStatus: true, matchUpId, outcome: PROBE.outcome, drawId });
  expect(forward.error).toBeUndefined();
  expect(forward.invariantViolations ?? []).toEqual([]);
  const decided = view(find(drawId, 'West|2|1'));
  expect(decided).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [2, 4] });
  expect(find(drawId, 'West|3|1').drawPositions.filter(Boolean)).toEqual([4]);
  const carried = view(find(drawId, 'Southwest|1|1'));
  expect(carried.matchUpStatus).toEqual(WALKOVER);
  expect(carried.winningSide).toBeUndefined();
  expect(carried.sideExitProvenance?.[1]?.sourceMatchUpId).toEqual(find(drawId, 'West|2|1').matchUpId);

  const cleared = observeMutation({ propagateExitStatus: true, matchUpId, outcome: CLEAR, drawId });
  expect(cleared.error).toBeUndefined();

  expect(view(find(drawId, 'West|2|1'))).toEqual(pending);
  expect(view(find(drawId, 'Southwest|1|1'))).toEqual(unsent);
  expect(projectDraw(getDrawDefinition(drawId))).toEqual(before);
});
