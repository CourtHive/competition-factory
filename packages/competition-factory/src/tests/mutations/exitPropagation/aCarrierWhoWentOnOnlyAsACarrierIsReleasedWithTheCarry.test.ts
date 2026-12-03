import { getDrawDefinition, getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { feederSendsNobody } from '@Mutate/matchUps/matchUpStatus/feederSendsNobody';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

/**
 * A CARRIER WAITS WITH THE CARRY UNTIL THE PARTICIPANT OPPOSITE ARRIVES, AND AN ARRIVAL CARRYING AN EXIT CONVERGES WITH
 * IT (census A1 wave 5, fix B; COMPASS 32/27 seed 21155795, the schedule of `aCarrierPastAByeIsReleasedWhenItsExitConverges`
 * with the other half of `Southwest` re-entered).
 *
 * `East|1|15`'s walkover sends its loser past `West|1|8`'s BYE into `West|2|4`, whose other seat awaits `West|1|7`'s
 * winner. A winningSide is set only where a seat is held, so the carried walkover is PENDING there: no winningSide, and
 * the carrier goes no further. Meanwhile `East|1|2`'s walkover goes past `West|1|1`'s BYE, loses `West|2|1` to the
 * participant there, and goes past the BYE that `West|2|2` sends into `Southwest|1|1`, on to `Southwest|2|1`, where it
 * waits, pending, opposite the seat the first carrier would take.
 *
 * Two ways the awaited participant reaches `West|2|4`:
 * - `East|1|13` played: its loser takes `West|1|7` from `East|1|14`'s carried default and advances into `West|2|4`, where
 *   the walkover is decided for them. The first carrier goes on over the loser link, past `Southwest|1|2`'s BYE, into
 *   `Southwest|2|1`, and the two carries converge there.
 * - `East|1|13` a double walkover: its BYE carries `East|1|14`'s loser past `West|1|7` into `West|2|4` carrying their
 *   default, and the two exits converge there. A double exit has no loser, so the first carrier never goes on: their
 *   seat in `Southwest|1|2` is served as a double exit's loser seat (`feederSendsNobody`: `DOUBLE_EXIT`), and
 *   `Southwest|2|1` holds the second carrier beside the BYE it sends. The draw is the one the double walkover entered
 *   first leaves.
 *
 * Under the old rule `West|2|4` was decided for its empty seat, the first carrier had already gone on into `Southwest`,
 * and the convergence had to release them, carry and all (`carriedOnByExitsOnly`). Pending, they have nothing to release.
 */
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

function occupant(side: any) {
  if (side.bye) return 'BYE';
  return side.participantId ?? '-';
}

/** every matchUp of the draw by coordinate: status, award, occupants and provenance, matchUpIds named by coordinate */
function view(drawId: string) {
  const matchUps = getDrawMatchUps(drawId);
  const coordinates = new Map<string, string>(matchUps.map((matchUp: any) => [matchUp.matchUpId, coordinate(matchUp)]));
  const named = (value: any): any => {
    if (Array.isArray(value)) return value.map(named);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, named(entry)]));
    return typeof value === 'string' && coordinates.has(value) ? coordinates.get(value) : value;
  };
  return Object.fromEntries(
    matchUps.map((matchUp: any) => [
      coordinate(matchUp),
      {
        matchUpStatus: matchUp.matchUpStatus,
        winningSide: matchUp.winningSide ?? null,
        sides: matchUp.sides.map(occupant),
        score: matchUp.score?.scoreStringSide1 || null,
        provenance: matchUp.sideExitProvenance ? named(matchUp.sideExitProvenance) : null,
      },
    ]),
  );
}

/** why the matchUp at `key` sends nobody across its loser link, read from the draw as it stands */
function feederReason(drawId: string, key: string) {
  const drawDefinition = getDrawDefinition(drawId);
  const inContextDrawMatchUps = getDrawMatchUps(drawId);
  const feeder = inContextDrawMatchUps.find((matchUp: any) => coordinate(matchUp) === key);
  const loserTargetLink = positionTargets({ matchUpId: feeder.matchUpId, inContextDrawMatchUps, drawDefinition })
    ?.targetLinks?.loserTargetLink;
  return feederSendsNobody({ inContextDrawMatchUps, loserTargetLink, drawDefinition, feeder });
}

const CONFIG = { participantsCount: 27, propagateExitStatus: true, drawSize: 32, drawType: 'COMPASS', seed: 21155795 };
const CONVERGENCE = { at: 'East|1|13', outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } };

function enter(drawId: string, { at, outcome }: { at: string; outcome: any }) {
  const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === at);
  return observeMutation({
    propagateExitStatus: CONFIG.propagateExitStatus,
    matchUpId: target.matchUpId,
    outcome,
    drawId,
  });
}

function play(schedule: { at: string; outcome: any }[], drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId)).toEqual(true);
  for (const step of schedule) {
    const observed = enter(drawId, step);
    expect(observed.error).toBeUndefined();
    expect(observed.thrown).toBeUndefined();
  }
}

const SCHEDULE = [
  // `West|2|3` becomes a BYE, which stands in front of the first carrier in `Southwest|1|2`
  { at: 'East|1|11', outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
  { at: 'East|1|9', outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
  { at: 'East|1|10', outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
  // the first carrier, and the default carried into `West|1|7` that the double walkover will meet
  { at: 'East|1|15', outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
  { at: 'East|1|14', outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 } },
  // `West|2|2` becomes a BYE, which stands in front of the second carrier in `Southwest|1|1`
  { at: 'East|1|6', outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
  { at: 'East|1|8', outcome: { winningSide: 1 } },
  // the second carrier, whose carry `West|1|2`'s winner wins in `West|2|1`
  { at: 'East|1|2', outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
  { at: 'East|1|3', outcome: { winningSide: 1 } },
  { at: 'East|1|4', outcome: { winningSide: 2 } },
  { at: 'West|1|2', outcome: { winningSide: 1 } },
];

it('pending: the first carrier waits in West|2|4, and the second carry waits in the Southwest final', () => {
  const drawId = 'aCarrierWaitsWithTheCarry';
  play(SCHEDULE, drawId);
  const before = view(drawId);
  const carrier = before['West|2|4'].sides[1];
  const other = before['Southwest|1|1'].sides[0];
  expect(before['West|2|4']).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: null, sides: ['-', carrier] });
  expect(before['West|2|1']).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: 2, score: null });
  expect(before['West|2|1'].sides[0]).toEqual(other);
  expect(before['Southwest|1|1']).toMatchObject({ matchUpStatus: 'BYE', winningSide: null, sides: [other, 'BYE'] });
  expect(before['Southwest|1|2']).toMatchObject({ matchUpStatus: 'BYE', winningSide: null, sides: ['BYE', '-'] });
  expect(before['Southwest|2|1']).toEqual({
    matchUpStatus: 'WALKOVER',
    winningSide: null,
    sides: [other, '-'],
    score: null,
    provenance: {
      '1': { matchUpStatus: 'WALKOVER', previousMatchUpStatus: 'WALKOVER', sourceMatchUpId: 'West|2|1' },
    },
  });
});

it('a played arrival decides West|2|4 and sends the first carrier on, where the two carries converge', () => {
  const drawId = 'aCarrierGoesOnWithTheArrival';
  play([...SCHEDULE, { at: 'East|1|13', outcome: { winningSide: 1 } }], drawId);
  const arrived = view(drawId);
  const carrier = arrived['West|2|4'].sides[1];
  const arrival = arrived['West|2|4'].sides[0];
  const other = arrived['Southwest|1|1'].sides[0];
  expect(arrival).not.toEqual('-');
  expect(arrived['West|2|4']).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: 1 });
  expect(arrived['West|3|2'].sides).toContain(arrival);
  expect(arrived['Southwest|1|2']).toMatchObject({ matchUpStatus: 'BYE', winningSide: null, sides: ['BYE', carrier] });
  expect(arrived['Southwest|2|1']).toEqual({
    matchUpStatus: 'DOUBLE_WALKOVER',
    winningSide: null,
    sides: [other, carrier],
    score: null,
    provenance: {
      '1': { matchUpStatus: 'WALKOVER', previousMatchUpStatus: 'WALKOVER', sourceMatchUpId: 'West|2|1' },
      '2': { matchUpStatus: 'WALKOVER', previousMatchUpStatus: 'WALKOVER', sourceMatchUpId: 'West|2|4' },
    },
  });
});

it('an arrival carrying an exit converges with the pending carry, and the first carrier never goes on', () => {
  const drawId = 'aCarrierWhoWentOnOnlyAsACarrierIsReleasedWithTheCarry';
  play(SCHEDULE, drawId);
  const before = view(drawId);
  const carrier = before['West|2|4'].sides[1];
  const other = before['Southwest|1|1'].sides[0];
  expect(before['West|2|4']).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: null, sides: ['-', carrier] });

  const converged = enter(drawId, CONVERGENCE);
  expect(converged.error).toBeUndefined();
  expect(converged.thrown).toBeUndefined();
  const after = view(drawId);
  expect(after['West|2|4']).toMatchObject({ matchUpStatus: 'DOUBLE_WALKOVER', winningSide: null });
  expect(after['West|2|4'].sides[1]).toEqual(carrier);
  expect(after['West|2|4'].sides[0]).not.toEqual('-');
  // the first carrier's seat is served as a double exit's loser seat
  expect(after['Southwest|1|2']).toEqual({
    matchUpStatus: 'BYE',
    winningSide: null,
    sides: ['BYE', 'BYE'],
    score: null,
    provenance: null,
  });
  expect(feederReason(drawId, 'West|2|4')).toEqual('DOUBLE_EXIT');
  // and the final holds the second carrier beside the BYE it sends, their own carry recorded beside it
  expect(after['Southwest|2|1']).toEqual({
    matchUpStatus: 'BYE',
    winningSide: null,
    sides: [other, 'BYE'],
    score: null,
    provenance: { '1': { matchUpStatus: 'WALKOVER', previousMatchUpStatus: 'WALKOVER', sourceMatchUpId: 'West|2|1' } },
  });
  expect(Object.values(after).some((matchUp: any) => matchUp.sides.includes(carrier) && matchUp.score)).toEqual(false);
  // the second carrier's path is untouched
  for (const at of ['West|2|1', 'Southwest|1|1']) expect(after[at]).toEqual(before[at]);

  // the same results with the double walkover entered first
  play([CONVERGENCE, ...SCHEDULE], `${drawId}-convergenceFirst`);
  expect(after).toEqual(view(`${drawId}-convergenceFirst`));
});
