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
import { DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A CLEARED SEAT RE-DERIVES THE PENDING EXIT, AND TAKES BACK WHAT ITS ARRIVAL DIRECTED (census A1 case 6, DO_UNDO_IDENTITY,
 * COMPASS 32/30: 20485116).
 *
 * `West|2|1` holds a carried WALKOVER over Robinson Shaftoe, its other seat awaiting `West|1|2`'s winner. A winningSide
 * is set only where a seat is held, so the walkover is PENDING: no winningSide, and the carrier is not yet sent on into
 * `Southwest|1|1`. The probe makes `East|1|3` a double walkover, whose BYE takes `West|1|2`'s seat 3; clearing it must
 * leave the scheduled draw.
 *
 * Under the old rule the walkover was awarded to the empty seat and the carrier already stood in the loser structure,
 * and the clear took them back out though nothing about them had changed (`positionClear`, `reDerivedLoserStands`).
 *
 * With `East|1|4` played, its loser stands in `West|1|2` seat 4, and the probe's BYE advances them into `West|2|1`: the
 * awaited participant arrives, the walkover is decided for them, and the carrier goes on into `Southwest|1|1`, past its
 * BYE, carrying the walkover into `Southwest|2|1`. Clearing the probe takes the arrival back out, the walkover is
 * re-derived pending, and the carrier leaves the loser structure with it.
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

const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 30, drawSize: 32, seed: 20485116 };
const POLICY = undefined;
const SCHEDULE: Step[] = [
  at('East|1|15', { matchUpStatus: DOUBLE_WALKOVER }),
  at('East|1|15', { winningSide: 1 }),
  at('East|1|9', { winningSide: 2 }),
  at('East|1|2', { winningSide: 1 }),
  at('East|2|1', { winningSide: 1 }),
  at('East|1|8', { winningSide: 1 }),
  at('East|1|2', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East|2|8', { winningSide: 2 }),
  at('East|1|8', { winningSide: 1 }),
  at('East|1|6', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East|1|13', { matchUpStatus: DEFAULTED, winningSide: 1 }),
  at('East|1|5', { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: TO_BE_PLAYED }),
  at('East|1|7', { winningSide: 1 }),
  at('East|2|8', { winningSide: 1 }),
  at('East|1|14', { winningSide: 1 }),
  at('West|1|4', { winningSide: 1 }),
  at('West|1|4', { winningSide: 2 }),
  at('West|2|4', { winningSide: 1 }),
  at('East|1|10', { winningSide: 2 }),
  at('East|1|9', { winningSide: 2 }),
  at('East|1|2', { winningSide: 2 }),
  at('West|1|7', { matchUpStatus: DEFAULTED, winningSide: 1 }),
  at('West|2|4', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('West|2|4', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East|1|5', { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East|2|3', { winningSide: 1 }),
  at('East|1|9', { winningSide: 2 }),
  at('East|1|13', { winningSide: 2 }),
  at('East|1|11', { matchUpStatus: DEFAULTED, winningSide: 1 }),
  at('East|1|5', { matchUpStatus: DEFAULTED, winningSide: 1 }),
];
const PROBE = at('East|1|3', { matchUpStatus: DOUBLE_WALKOVER });

/** the schedule as the census replayed it (a step at a matchUp not ready to be scored is skipped), then the probe and its clear */
function roundTrip(drawId: string, extra: Step[] = []) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId, POLICY)).toEqual(true);
  for (const step of [...SCHEDULE, ...extra]) {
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
  const probed = getDrawMatchUps(drawId);
  const cleared = observeMutation({ ...mutation(probe, clearOutcome), drawId });
  expect(cleared.error).toBeUndefined();
  const after = getDrawMatchUps(drawId);
  const restored = normalize(projectDraw(getDrawDefinition(drawId)));
  return { scheduled, probed, after, before, restored };
}
const mutation = (matchUp: any, outcome: any) => ({
  propagateExitStatus: CONFIG.propagateExitStatus,
  matchUpId: matchUp.matchUpId,
  outcome,
});

it('the probe and its clear leave the scheduled draw', () => {
  const { before, restored } = roundTrip('re-derived-loser-stays');
  expect(restored).toEqual(before);
});

it('the carrier waits with the pending walkover, and the round trip leaves them there', () => {
  const { scheduled, after } = roundTrip('re-derived-loser-carrier');
  const pending = find(scheduled, 'West|2|1');
  const carrier = pending.sides.find((side: any) => side.sideNumber === 1).participantId;
  expect(carrier).toBeDefined();
  expect(pending.matchUpStatus).toEqual(WALKOVER);
  expect(pending.winningSide).toBeUndefined();
  expect(occupants(pending)).toEqual([carrier, undefined]);
  expect(occupants(find(scheduled, 'Southwest|1|1'))).not.toContain(carrier);

  expect(find(after, 'West|2|1').winningSide).toBeUndefined();
  expect(occupants(find(after, 'Southwest|1|1'))).not.toContain(carrier);
  expect(occupants(find(after, 'Southwest|2|1'))).not.toContain(carrier);
});

it('the arrival the probe delivers decides the walkover and sends the carrier on; its clear takes both back', () => {
  const { scheduled, probed, after, before, restored } = roundTrip('re-derived-loser-arrival', [
    at('East|1|4', { winningSide: 1 }),
  ]);
  const carrier = find(scheduled, 'West|2|1').sides.find((side: any) => side.sideNumber === 1).participantId;
  const arrival = find(scheduled, 'West|1|2').sides.find((side: any) => side.sideNumber === 2).participantId;
  expect(arrival).toBeDefined();
  expect(find(scheduled, 'West|2|1').winningSide).toBeUndefined();

  // the probe's BYE advances the awaited participant into West|2|1: the walkover is decided for them, they advance,
  // and the carrier goes on past Southwest|1|1's BYE, carrying the walkover into Southwest|2|1
  const decided = find(probed, 'West|2|1');
  expect(decided.matchUpStatus).toEqual(WALKOVER);
  expect(occupants(decided)).toEqual([carrier, arrival]);
  expect(decided.winningSide).toEqual(2);
  expect(occupants(find(probed, 'West|3|1'))).toContain(arrival);
  expect(occupants(find(probed, 'Southwest|1|1'))).toEqual([carrier, 'BYE']);
  expect(find(probed, 'Southwest|2|1').matchUpStatus).toEqual(WALKOVER);
  expect(occupants(find(probed, 'Southwest|2|1'))).toContain(carrier);

  // the clear re-derives the walkover pending, and the carrier leaves the loser structure with it
  expect(find(after, 'West|2|1').winningSide).toBeUndefined();
  expect(occupants(find(after, 'Southwest|1|1'))).not.toContain(carrier);
  expect(restored).toEqual(before);
});
