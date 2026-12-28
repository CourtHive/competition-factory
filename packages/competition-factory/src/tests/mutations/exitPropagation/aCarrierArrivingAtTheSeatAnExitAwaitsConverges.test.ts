import { itWithBothExitWriters } from '@Tests/testHarness/outcome/previousExitWriter';
import {
  getDrawDefinition,
  getDrawMatchUps,
  observeMutation,
  projectDraw,
} from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A CARRIER ARRIVING AT THE SEAT AN EXIT AWAITS CONVERGES WITH IT (census A1 wave 3 G5, COMPASS 32/27 seed 21028022,
 * the census schedule shrunk to three results, the two arrivals that resolve them, and the probe).
 *
 * `East|1|4`'s walkover sends its loser into `West|1|2` carrying it, and `East|1|14`'s walkover sends a second carrier
 * into `West|1|7`. Each opposite seat is empty (its feeder, `East|1|3` and `East|1|13`, is unplayed), so each carried
 * walkover is PENDING: it has its matchUpStatus but no winningSide, and nobody advances from it. `East|1|10`'s double
 * default puts a BYE in `South|2|2`; `South|3|1` stays empty.
 *
 * When `East|1|3` is played its loser arrives in `West|1|2`, which is decided for them; the carrier goes on over the
 * loser link, past `South|2|1`'s BYE, into `South|3|1`, where their exit again waits pending for the seat opposite.
 * When `East|1|13`'s loser arrives in `West|1|7` the second carrier goes on past `South|2|2`'s BYE into that awaited
 * seat carrying their own walkover. Two exits meeting converge (RULE 4): `South|3|1` is a DOUBLE_WALKOVER with both
 * carriers' provenance, whichever order the results are entered in. The census saw this convergence as the round trip
 * of `East|1|3`'s double walkover, whose BYE dissolved the matchUp and whose clear re-derived the convergence.
 */

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const CLEAR = { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: TO_BE_PLAYED };
// the round trip's projection without `matchUpStatusCodes` (index 4), whose writers disagree by design (census F1)
const roundTrip = (drawId: string) =>
  projectDraw(getDrawDefinition(drawId)).map((structure: any) => ({
    ...structure,
    matchUps: structure.matchUps.map((row: any[]) => row.filter((_: any, index: number) => index !== 4)),
  }));

const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 27, drawSize: 32, seed: 21028022 };
const WALKOVER_1 = { matchUpStatus: WALKOVER, winningSide: 1 };
const SCHEDULE = [
  at('East|1|4', WALKOVER_1),
  at('East|1|14', WALKOVER_1),
  at('East|1|10', { matchUpStatus: DOUBLE_DEFAULT }),
];
// the awaited participants: each loser arrives opposite a pending carried walkover in West
const ARRIVALS = [at('East|1|3', { winningSide: 1 }), at('East|1|13', { winningSide: 1 })];
const PROBE = at('East|1|3', { matchUpStatus: DOUBLE_WALKOVER });

function play(steps: Step[], drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId)).toEqual(true);
  const enter = (step: Step) => {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(step));
    const observed = observeMutation({
      propagateExitStatus: true,
      matchUpId: target.matchUpId,
      outcome: step.outcome,
      drawId,
    });
    expect(observed.error).toBeUndefined();
  };
  steps.forEach(enter);
  const find = (key: string) => getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === key);
  // provenance with each source named by its coordinate, so two draws can be compared
  const named = (key: string) => {
    const keys = new Map(getDrawMatchUps(drawId).map((matchUp: any) => [matchUp.matchUpId, coordinate(matchUp)]));
    const entries = Object.entries(find(key).sideExitProvenance ?? {});
    return Object.fromEntries(
      entries.map(([side, entry]: any) => [side, { ...entry, sourceMatchUpId: keys.get(entry.sourceMatchUpId) }]),
    );
  };
  return { enter, find, named };
}

const sideIds = (matchUp: any) => matchUp.sides.map((side: any) => side.participantId);

it('each carried walkover waits pending in West, with nobody opposite and nobody advanced', () => {
  const { find } = play(SCHEDULE, 'awaited-seat-pending');
  for (const [key, origin] of [
    ['West|1|2', 'East|1|4'],
    ['West|1|7', 'East|1|14'],
  ]) {
    const pending = find(key);
    expect(pending.matchUpStatus).toEqual(WALKOVER);
    expect(pending.winningSide).toBeUndefined();
    expect(pending.sides[0].participantId).toBeUndefined();
    expect(pending.sides[1].participantId).toBeDefined();
    expect(pending.sideExitProvenance?.[2]?.sourceMatchUpId).toEqual(find(origin).matchUpId);
  }
  const final = find('South|3|1');
  expect(final.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(sideIds(final).filter(Boolean)).toEqual([]);
});

it('the first arrival decides West for them and sends the carrier on to wait, pending, in South|3|1', () => {
  const { find } = play([...SCHEDULE, ARRIVALS[0]], 'awaited-seat-first-arrival');
  const decided = find('West|1|2');
  const carrier = decided.sides[1].participantId;
  expect(decided).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(decided.sides[0].participantId).toEqual(find('East|1|3').sides[1].participantId);
  const final = find('South|3|1');
  expect(final.matchUpStatus).toEqual(WALKOVER);
  expect(final.winningSide).toBeUndefined();
  expect(sideIds(final)).toEqual([carrier, undefined]);
  expect(final.sideExitProvenance?.[1]?.sourceMatchUpId).toEqual(decided.matchUpId);
  // the other carrier still waits for their arrival
  expect(find('West|1|7').winningSide).toBeUndefined();
});

it('the carrier who reaches the awarded seat brings an exit, and the two converge', () => {
  const { find } = play([...SCHEDULE, ...ARRIVALS], 'awaited-seat-converges');
  expect(find('West|1|7')).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  const final = find('South|3|1');
  expect(final.matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(final.winningSide).toBeUndefined();
  expect(final.sides.every((side: any) => side.participantId)).toEqual(true);
  const sources = Object.values(final.sideExitProvenance ?? {}).map((entry: any) => entry.sourceMatchUpId);
  expect(sources.toSorted()).toEqual([find('West|1|2').matchUpId, find('West|1|7').matchUpId].toSorted());
});

it('the same results entered last to first reach the same matchUp', () => {
  const forward = play([...SCHEDULE, ...ARRIVALS], 'awaited-seat-forward');
  expect(forward.find('South|3|1').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  const forwardStatus = forward.find('South|3|1').matchUpStatus;
  const forwardProvenance = forward.named('South|3|1');
  const reverse = play([...SCHEDULE, ...ARRIVALS].toReversed(), 'awaited-seat-reverse');
  expect(reverse.find('South|3|1').matchUpStatus).toEqual(forwardStatus);
  expect(reverse.named('South|3|1')).toEqual(forwardProvenance);
});

itWithBothExitWriters(
  'a double walkover where the first carrier awaits an arrival, and its clear, return the draw as it was',
  () => {
    const drawId = 'awaited-seat-round-trip';
    const { enter } = play(SCHEDULE, drawId);
    const before = roundTrip(drawId);
    enter(PROBE);
    enter({ ...PROBE, outcome: CLEAR });
    expect(roundTrip(drawId)).toEqual(before);
  },
);
