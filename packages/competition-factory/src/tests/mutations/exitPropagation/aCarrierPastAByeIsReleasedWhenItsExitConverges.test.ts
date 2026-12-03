import { getDrawDefinition, getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { feederSendsNobody } from '@Mutate/matchUps/matchUpStatus/feederSendsNobody';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

/**
 * A CARRIER WAITING BESIDE A PENDING EXIT NEVER GOES PAST THE BYE, AND CONVERGES WHEN AN EXIT ARRIVES (census A1 wave 5,
 * ERROR_IMPLIES_NO_MUTATION; COMPASS 32/27 seed 21155795, `doubleExitPropagateBye` on, shrunk from 30 steps to 10; also
 * COMPASS 32/30 seed 21063079).
 *
 * `West|2|4` holds a single carried walkover, and nobody holds its other seat: that is `West|1|7`'s winner, and
 * `West|1|7` itself holds a carried default waiting for `East|1|13`'s loser. So the walkover waits pending, with no
 * winningSide, and its carrier stays in `West|2|4`: they do not go over the loser link into `Southwest|1|2`, past the
 * BYE there, or into `Southwest|2|1`. `East|1|13`'s double walkover then puts a BYE in `West|1|7`; the default's carrier
 * passes it and arrives in `West|2|4` carrying their exit, and the two exits converge. A double exit has no loser, so
 * the loser seat in `Southwest|1|2` is served as a double exit's: a BYE.
 *
 * Before exits to an empty side waited, the walkover was awarded to the empty seat and the carrier went on past the BYE
 * into `Southwest|2|1`; the convergence then had to release them, and the release's position clear refused
 * ERR_ACTIVE_DRAW_POSITION after the draw had moved.
 *
 * The seat once recorded the convergence's claim on its BYE (`byeClaims`); the ledger is retired, so
 * the seat holds no provenance, and what the claim stood for is read from the draw: the convergence at
 * `West|2|4` is a double exit and sends nobody across its loser link (`feederSendsNobody`: `DOUBLE_EXIT`).
 */

const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

/** why the matchUp at `key` sends nobody across its loser link, read from the draw as it stands */
function feederReason(drawId: string, key: string) {
  const drawDefinition = getDrawDefinition(drawId);
  const inContextDrawMatchUps = getDrawMatchUps(drawId);
  const feeder = inContextDrawMatchUps.find((matchUp: any) => coordinate(matchUp) === key);
  const loserTargetLink = positionTargets({ matchUpId: feeder.matchUpId, inContextDrawMatchUps, drawDefinition })
    ?.targetLinks?.loserTargetLink;
  return feederSendsNobody({ inContextDrawMatchUps, loserTargetLink, drawDefinition, feeder });
}

function occupant(side: any) {
  if (side.bye) return 'BYE';
  return side.participantId ? 'P' : '-';
}

/** status, award, occupants and every provenance entry, with matchUpIds named by coordinate */
function view(drawId: string, watch: string[]) {
  const matchUps = getDrawMatchUps(drawId);
  const coordinates = new Map<string, string>(matchUps.map((matchUp: any) => [matchUp.matchUpId, coordinate(matchUp)]));
  const named = (value: any): any => {
    if (Array.isArray(value)) return value.map(named);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, named(entry)]));
    return typeof value === 'string' && coordinates.has(value) ? coordinates.get(value) : value;
  };
  const result: Record<string, any> = {};
  for (const matchUp of matchUps.filter((candidate: any) => watch.includes(coordinate(candidate)))) {
    result[coordinate(matchUp)] = {
      matchUpStatus: matchUp.matchUpStatus,
      winningSide: matchUp.winningSide ?? null,
      sides: matchUp.sides.map(occupant),
      provenance: matchUp.sideExitProvenance ? named(matchUp.sideExitProvenance) : null,
    };
  }
  return result;
}

/** plays the schedule (a matchUp is scored only once both its participants are there) */
function play(row: any, drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(row.config, drawId)).toEqual(true);
  for (const step of row.steps) {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(step));
    if ((target?.sides ?? []).filter((side: any) => side?.participantId).length !== 2) continue;
    const observed = observeMutation({
      propagateExitStatus: row.config.propagateExitStatus,
      matchUpId: target.matchUpId,
      outcome: step.outcome,
      drawId,
    });
    expect(observed.error).toBeUndefined();
  }
}

const ACARRIERPASTABYE = {
  config: { participantsCount: 27, propagateExitStatus: true, drawSize: 32, drawType: 'COMPASS', seed: 21155795 },
  probe: { structureName: 'East', roundNumber: 1, roundPosition: 13, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
  steps: [
    { structureName: 'East', roundNumber: 1, roundPosition: 11, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
    { structureName: 'East', roundNumber: 1, roundPosition: 3, outcome: { winningSide: 1 } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 15,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 },
    },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 10,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 },
    },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 2,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 4, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 6, outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 14,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 8, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 9, outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
  ],
};

it('a carrier waiting beside a pending exit stays out of Southwest, and converges when the exit arrives', () => {
  const drawId = 'aCarrierPastAByeIsReleasedWhenItsExitConverges';
  const row = ACARRIERPASTABYE;
  play(row, drawId);
  const watch = ['West|2|4', 'Southwest|1|2', 'Southwest|2|1'];
  const before = view(drawId, watch);
  // pending: the carried walkover waits for West|1|7's winner, and the carrier has gone nowhere past it
  expect(before['West|2|4']).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: null, sides: ['-', 'P'] });
  expect(before['West|2|4'].provenance['2'].matchUpStatus).toEqual('WALKOVER');
  expect(before['Southwest|1|2']).toMatchObject({ matchUpStatus: 'BYE', sides: ['BYE', '-'] });
  expect(before['Southwest|2|1']).toMatchObject({ sides: ['-', '-'] });

  const probe = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(row.probe));
  const { propagateExitStatus } = row.config;
  const entered = observeMutation({
    propagateExitStatus,
    matchUpId: probe.matchUpId,
    outcome: row.probe.outcome,
    drawId,
  });
  expect(entered.error).toBeUndefined();
  const after = view(drawId, watch);
  // resolved: the default's carrier passes the BYE in West|1|7 and arrives carrying their exit, so the two converge
  expect(after['West|2|4']).toMatchObject({ matchUpStatus: 'DOUBLE_WALKOVER', winningSide: null, sides: ['P', 'P'] });
  expect(after['West|2|4'].provenance['1'].matchUpStatus).toEqual('DEFAULTED');
  expect(after['West|2|4'].provenance['2'].matchUpStatus).toEqual('WALKOVER');
  // the loser seat is served as a double exit's: a BYE, which the convergence sends because it has no loser
  expect(after['Southwest|1|2']).toEqual({
    matchUpStatus: 'BYE',
    winningSide: null,
    sides: ['BYE', 'BYE'],
    provenance: null,
  });
  expect(feederReason(drawId, 'West|2|4')).toEqual('DOUBLE_EXIT');
  // and the carrier is nowhere in Southwest: the final holds only the BYE `Southwest|1|2` advanced
  expect(after['Southwest|2|1']).toEqual({
    matchUpStatus: 'BYE',
    winningSide: null,
    sides: ['-', 'BYE'],
    provenance: null,
  });
});
