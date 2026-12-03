import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

/**
 * A BYE ORIGIN GOES WITH THE CARRY IT STOOD OPPOSITE (census A1 wave 5, ARRIVAL_TRUE; COMPASS 32/30 seed 21063079,
 * `doubleExitPropagateBye` on, shrunk to 6 steps).
 *
 * `East|1|10`'s loser carries their default into `West|1|5`, whose other seat awaits `East|1|9`'s loser. A winningSide is
 * set only where a seat is held, so the default is PENDING there: no winningSide, and the carrier goes no further.
 *
 * Under the old rule `West|1|5` was decided for its empty seat and the carrier went on into `South`, past the BYEs there,
 * so `South|2|2` recorded the carry on side 1 with the BYE origin `{ BYE }` opposite it, from `South|1|4`. `East|1|9`'s
 * double walkover then gave `West|1|5` a BYE, the carrier went on in `West` instead, and `withdrawDisplacedCarry` had to
 * withdraw the carry with the BYE origin beside it (exit-propagation.md, census F5). Pending, the carrier never reaches
 * `South` before the BYE, so there is nothing to withdraw: `East|1|9`'s double walkover carries them past `West|1|5`'s
 * BYE, and `South|2|2` is left with nothing.
 *
 * When `East|1|9` is played instead, its loser arrives in `West|1|5` and takes the default; the carrier goes on into
 * `South`, past its BYEs, and `South|2|2` records the carry, with no BYE origin standing opposite anything but it.
 */
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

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

const ABYEORIGINGOESWITHTHECARRY = {
  config: { participantsCount: 30, propagateExitStatus: true, drawSize: 32, drawType: 'COMPASS', seed: 21063079 },
  steps: [
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 13,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 },
    },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 14,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 },
    },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 10,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
    },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 11,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 12, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
    { structureName: 'East', roundNumber: 1, roundPosition: 9, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
  ],
};

it('pending, the carrier waits in West|1|5, and the BYE the double walkover gives it carries them on in West', () => {
  const drawId = 'aByeOriginGoesWithTheCarryItStoodOpposite';
  const row = ABYEORIGINGOESWITHTHECARRY;
  play({ ...row, steps: row.steps.slice(0, -1) }, drawId);
  const watch = ['West|1|5', 'West|2|3', 'South|2|2'];
  // PENDING: the carried default waits in West|1|5, and nothing has reached South|2|2
  let state = view(drawId, watch);
  expect(state['West|1|5']).toMatchObject({ matchUpStatus: 'DEFAULTED', winningSide: null, sides: ['-', 'P'] });
  expect(state['South|2|2']).toMatchObject({ matchUpStatus: 'BYE', winningSide: null, provenance: null });

  const last = row.steps[row.steps.length - 1];
  const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(last));
  const { propagateExitStatus } = row.config;
  const entered = observeMutation({ propagateExitStatus, matchUpId: target.matchUpId, outcome: last.outcome, drawId });
  expect(entered.error).toBeUndefined();
  // the BYE carries the carrier on in West, and neither a carry nor a BYE origin stands in South|2|2
  state = view(drawId, watch);
  expect(state['West|1|5']).toMatchObject({ matchUpStatus: 'BYE', sides: ['BYE', 'P'] });
  expect(state['West|2|3'].sides).toContain('P');
  expect(state['South|2|2']).toEqual({
    matchUpStatus: 'BYE',
    winningSide: null,
    sides: ['BYE', 'BYE'],
    provenance: null,
  });
});

it('a played arrival decides West|1|5, and the carrier takes the default on into South past its BYEs', () => {
  const drawId = 'aByeOriginGoesWithTheCarryItStoodOpposite-arrival';
  const row = ABYEORIGINGOESWITHTHECARRY;
  const arrival = { structureName: 'East', roundNumber: 1, roundPosition: 9, outcome: { winningSide: 1 } };
  play({ ...row, steps: [...row.steps.slice(0, -1), arrival] }, drawId);
  const state = view(drawId, ['West|1|5', 'West|2|3', 'South|2|2']);
  expect(state['West|1|5']).toMatchObject({ matchUpStatus: 'DEFAULTED', winningSide: 1, sides: ['P', 'P'] });
  expect(state['West|2|3'].sides[0]).toEqual('P');
  // the carry is recorded where the carrier stands, beside the BYE; no BYE origin stands without it
  expect(state['South|2|2']).toEqual({
    matchUpStatus: 'BYE',
    winningSide: null,
    sides: ['P', 'BYE'],
    provenance: {
      '1': { matchUpStatus: 'DEFAULTED', previousMatchUpStatus: 'DEFAULTED', sourceMatchUpId: 'West|1|5' },
    },
  });
});
