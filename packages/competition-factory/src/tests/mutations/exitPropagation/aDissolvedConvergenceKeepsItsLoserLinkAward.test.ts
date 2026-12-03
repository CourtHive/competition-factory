import { getDrawMatchUps, observeMutation, projectDraw } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A DISSOLVED CONVERGENCE LEAVES THE KEPT EXIT PENDING, AS FORWARD PLAY WOULD (census A1 R9, COMPASS 32/31 seed
 * 20551581 under `doubleExitPropagateBye: false`, the census schedule of `aLoserSeatHoldingAByeIsNotConverged`).
 *
 * `East|1|9` and `East|1|10` default into `West|1|5`, a double default whose produced DEFAULTED comes straight down
 * its loser link into `South|1|3` dp 5. Opposite it, dp 6 waits for `West|1|6`'s loser. A winningSide is set only
 * where a seat is held, so the DEFAULTED waits there PENDING: no winningSide, and dp 6 is not reserved in
 * `South|2|2`. When `West|1|6` is first won over `East|1|11`'s carried walkover, its loser carries that walkover into
 * dp 6 and `South|1|3` converges to a double walkover. Correcting `East|1|11` to a played win withdraws the carry: the
 * loser leaves dp 6 and the convergence dissolves to the kept DEFAULTED, pending again, exactly as entering the
 * standing results once each leaves it. When `West|1|6` is then played, its loser arrives in dp 6: the DEFAULTED is
 * decided for them and they advance to `South|2|2`, in both schedules alike.
 */
type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 31, drawSize: 32, seed: 20551581 };
const DEFAULTED_1 = { matchUpStatus: DEFAULTED, winningSide: 1 };
const WALKOVER_1 = { matchUpStatus: WALKOVER, winningSide: 1 };
const WON_1 = { winningSide: 1 };

const CONVERGED_THEN_CORRECTED = [
  at('East|1|9', DEFAULTED_1),
  at('East|1|10', DEFAULTED_1),
  at('East|1|11', WALKOVER_1),
  at('East|1|12', WON_1),
  at('East|1|11', WON_1),
];
const ENTERED_ONCE = [
  at('East|1|9', DEFAULTED_1),
  at('East|1|10', DEFAULTED_1),
  at('East|1|11', WON_1),
  at('East|1|12', WON_1),
];

// the awaited participant: `West|1|6`'s loser, for the seat opposite the kept DEFAULTED
const ARRIVAL = at('West|1|6', WON_1);

/** the draw's projection, each matchUpId named by its coordinate so that two draws compare */
function play(steps: Step[], drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId, POLICY_OFF)).toEqual(true);
  for (const step of steps) {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(step));
    const observed = observeMutation({
      propagateExitStatus: true,
      matchUpId: target.matchUpId,
      outcome: step.outcome,
      drawId,
    });
    expect(observed.error).toBeUndefined();
    expect(observed.thrown).toBeUndefined();
  }
  const matchUps = getDrawMatchUps(drawId);
  const find = (key: string) => matchUps.find((matchUp: any) => coordinate(matchUp) === key);
  let projection = JSON.stringify(projectDraw(tournamentEngine.getEvent({ drawId }).drawDefinition));
  for (const matchUp of matchUps) projection = projection.replaceAll(matchUp.matchUpId, coordinate(matchUp));
  for (const structure of tournamentEngine.getEvent({ drawId }).drawDefinition.structures)
    projection = projection.replaceAll(structure.structureId, structure.structureName);
  // the legacy `matchUpStatusCodes` (index 4) are left out: their writers disagree across a round trip (census A1 F1,
  // exempt from the do-undo projection until 8.x removes the array), and the codes are not what this pins
  const structures = JSON.parse(projection).map((structure: any) => ({
    ...structure,
    matchUps: structure.matchUps.map((tuple: any[]) => tuple.filter((_: any, index: number) => index !== 4)),
  }));
  return { projection: structures, kept: find('South|1|3'), next: find('South|2|2') };
}

it('the convergence forms over the produced DEFAULTED and the carried walkover', () => {
  const { kept } = play(CONVERGED_THEN_CORRECTED.slice(0, 4), 'loser-link-award-converged');
  expect(kept.matchUpStatus).toEqual(DOUBLE_WALKOVER);
});

it('dissolved, the produced DEFAULTED is pending again, and is decided for the loser who arrives', () => {
  let { kept, next } = play(CONVERGED_THEN_CORRECTED, 'loser-link-award-dissolved');
  expect(kept.matchUpStatus).toEqual(DEFAULTED);
  expect(kept.winningSide).toBeUndefined();
  expect(kept.sides.map((side: any) => side.participantId)).toEqual([undefined, undefined]);
  expect((next.drawPositions ?? []).filter(Boolean)).toEqual([]);

  ({ kept, next } = play([...CONVERGED_THEN_CORRECTED, ARRIVAL], 'loser-link-award-arrived'));
  const arrivalId = kept.sides.find((side: any) => side.sideNumber === 2)?.participantId;
  expect(arrivalId).toBeDefined();
  expect(kept.matchUpStatus).toEqual(DEFAULTED);
  expect(kept.winningSide).toEqual(2);
  expect(kept.sides.map((side: any) => side.participantId)).toEqual([undefined, arrivalId]);
  expect(next.drawPositions.filter(Boolean)).toEqual([6]);
  expect(next.sides.map((side: any) => side.participantId)).toContain(arrivalId);
});

it('the corrected schedule reaches the draw the results entered once reach, before and after the arrival', () => {
  const corrected = play(CONVERGED_THEN_CORRECTED, 'loser-link-award-corrected');
  const direct = play(ENTERED_ONCE, 'loser-link-award-direct');
  expect(direct.kept.winningSide).toBeUndefined();
  expect(corrected.projection).toEqual(direct.projection);

  const correctedArrived = play([...CONVERGED_THEN_CORRECTED, ARRIVAL], 'loser-link-award-corrected-arrived');
  const directArrived = play([...ENTERED_ONCE, ARRIVAL], 'loser-link-award-direct-arrived');
  expect(directArrived.kept.winningSide).toEqual(2);
  expect(correctedArrived.projection).toEqual(directArrived.projection);
});
