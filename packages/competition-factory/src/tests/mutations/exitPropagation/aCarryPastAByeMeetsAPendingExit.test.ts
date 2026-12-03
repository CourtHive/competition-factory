import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

/**
 * A CARRY PAST A BYE MEETS A PENDING EXIT IN THE MATCHUP BEYOND (census A1 wave 4, G5r; COMPASS 32/29 seed 21129718,
 * `doubleExitPropagateBye` on).
 *
 * A convergence's produced exit is carried past the BYE in its next matchUp into the one after. When that matchUp already
 * holds a pending exit on its other side and nobody has reached it, the two exits meet there and it converges, as it does
 * when the pending exit arrives second. `advanceFromStandingExit` instead advanced from the standing exit as though it
 * were the double exit, recording nothing: re-forming `South|1|2`'s convergence on a clear left `South|3|1` a WALKOVER
 * where every entry order leaves a DOUBLE_WALKOVER.
 *
 * In the scheduled draw `South|1|2` holds only `West|1|4`'s carried default, waiting for `West|1|3`'s loser: `West|1|3`
 * is itself a pending walkover until `East|1|5` is decided. So `South|1|2` has not converged, and `South|3|1` holds only
 * `South|2|2`'s produced walkover, pending. The probe, a double walkover in `East|1|5`, turns `West|1|3` and `South|1|2`
 * into BYE matchUps and carries the default past both BYEs into `South|3|1`, where it converges; its clear puts the
 * scheduled draw back. Played instead, `East|1|5` sends its loser into `West|1|3`, who wins it; the walkover carrier goes
 * on into `South|1|2` and converges with the waiting default, and that convergence's exit is carried past `South|2|1`'s
 * BYE into `South|3|1`, which converges too.
 */

const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const CLEAR = { matchUpStatus: 'TO_BE_PLAYED', score: { scoreStringSide1: '', scoreStringSide2: '' } };

/** a BYE origin is a may-record fact (exit-propagation.md), so the view leaves it out, as the census round trip does */
const isByeOrigin = (entry: any) =>
  entry?.matchUpStatus === 'BYE' && entry?.previousMatchUpStatus === 'BYE' && !entry?.byeClaims;

function occupant(side: any) {
  if (side.bye) return 'BYE';
  return side.participantId ? 'P' : '-';
}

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
    const provenance = Object.fromEntries(
      Object.entries(matchUp.sideExitProvenance ?? {}).filter(([, entry]) => !isByeOrigin(entry)),
    );
    result[coordinate(matchUp)] = {
      matchUpStatus: matchUp.matchUpStatus,
      winningSide: matchUp.winningSide ?? null,
      sides: matchUp.sides.map(occupant),
      provenance: Object.keys(provenance).length ? named(provenance) : null,
    };
  }
  return result;
}

/**
 * plays the census schedule (a matchUp is scored only once both its participants are there), then the probe, its clear,
 * and the probed matchUp played
 */
function roundTrip(row: any, drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(row.config, drawId, row.policyDefinitions ?? undefined)).toEqual(true);
  const { propagateExitStatus } = row.config;
  for (const step of row.steps) {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(step));
    if ((target?.sides ?? []).filter((side: any) => side?.participantId).length !== 2) continue;
    observeMutation({ propagateExitStatus, matchUpId: target.matchUpId, outcome: step.outcome, drawId });
  }
  const before = view(drawId, row.watch);
  const probe = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(row.probe));
  const applied = observeMutation({
    propagateExitStatus,
    matchUpId: probe.matchUpId,
    outcome: row.probe.outcome,
    drawId,
  });
  expect(applied.error).toBeUndefined();
  const forward = view(drawId, row.watch);
  const cleared = observeMutation({ propagateExitStatus, matchUpId: probe.matchUpId, outcome: CLEAR, drawId });
  expect(cleared.error).toBeUndefined();
  const after = view(drawId, row.watch);
  // the arrival: East|1|5 played, its loser reaching West|1|3's empty seat
  const played = observeMutation({
    propagateExitStatus,
    matchUpId: probe.matchUpId,
    outcome: { winningSide: 1 },
    drawId,
  });
  expect(played.error).toBeUndefined();
  return { before, forward, after, arrived: view(drawId, row.watch) };
}

const ACARRYPASTABYEMEETSAPENDINGEXIT = {
  config: { participantsCount: 29, propagateExitStatus: true, drawSize: 32, drawType: 'COMPASS', seed: 21129718 },
  policyDefinitions: null,
  probe: { structureName: 'East', roundNumber: 1, roundPosition: 5, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
  watch: ['South|1|2', 'South|2|1', 'South|3|1'],
  steps: [
    { structureName: 'East', roundNumber: 1, roundPosition: 14, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 14, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 4, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
    { structureName: 'East', roundNumber: 1, roundPosition: 8, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 3, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 13, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 10, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 6, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 6, outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 3, outcome: { winningSide: 1 } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 13,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 7, outcome: { winningSide: 2 } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 3,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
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
      roundPosition: 4,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
    },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 4,
      outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: 'TO_BE_PLAYED' },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 14, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
    { structureName: 'East', roundNumber: 1, roundPosition: 4, outcome: { matchUpStatus: 'DOUBLE_DEFAULT' } },
    { structureName: 'East', roundNumber: 1, roundPosition: 11, outcome: { winningSide: 1 } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 8,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 9, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 7, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 15, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 2, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 15, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 4, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 10,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 },
    },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 10,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 },
    },
    { structureName: 'West', roundNumber: 2, roundPosition: 4, outcome: { winningSide: 1 } },
    { structureName: 'West', roundNumber: 1, roundPosition: 4, outcome: { winningSide: 1 } },
  ],
};

it("a re-formed convergence's exit carried past a BYE converges with the pending exit beyond", () => {
  const { before, forward, after, arrived } = roundTrip(
    ACARRYPASTABYEMEETSAPENDINGEXIT,
    'aCarryPastAByeMeetsAPendingExit',
  );
  // the scheduled draw: the carried default waits in South|1|2 for West|1|3's loser, and South|3|1 holds only the
  // walkover South|2|2 produced; both are pending
  expect(before['South|1|2']).toEqual({
    matchUpStatus: 'DEFAULTED',
    winningSide: null,
    sides: ['-', 'P'],
    provenance: {
      '2': {
        matchUpStatus: 'DEFAULTED',
        previousMatchUpStatus: 'DEFAULTED',
        sourceMatchUpId: 'West|1|4',
      },
    },
  });
  expect(before['South|3|1']).toEqual({
    matchUpStatus: 'WALKOVER',
    winningSide: null,
    sides: ['-', '-'],
    provenance: {
      '2': {
        matchUpStatus: 'WALKOVER',
        previousMatchUpStatus: 'DOUBLE_WALKOVER',
        sourceMatchUpId: 'South|2|2',
      },
    },
  });
  // what the probe changed there
  expect(forward['South|3|1']).toEqual({
    matchUpStatus: 'DOUBLE_WALKOVER',
    winningSide: null,
    sides: ['P', '-'],
    provenance: {
      '1': {
        matchUpStatus: 'DEFAULTED',
        previousMatchUpStatus: 'DEFAULTED',
        sourceMatchUpId: 'West|1|4',
      },
      '2': {
        matchUpStatus: 'WALKOVER',
        previousMatchUpStatus: 'DOUBLE_WALKOVER',
        sourceMatchUpId: 'South|2|2',
      },
    },
  });
  // and the clear puts it back
  expect(after).toEqual(before);
  // the arrival: South|1|2 converges, and its exit carried past South|2|1's BYE converges South|3|1
  expect(arrived['South|1|2'].matchUpStatus).toEqual('DOUBLE_WALKOVER');
  expect(arrived['South|3|1']).toEqual({
    matchUpStatus: 'DOUBLE_WALKOVER',
    winningSide: null,
    sides: ['-', '-'],
    provenance: {
      '1': {
        matchUpStatus: 'WALKOVER',
        previousMatchUpStatus: 'DOUBLE_WALKOVER',
        sourceMatchUpId: 'South|1|2',
      },
      '2': {
        matchUpStatus: 'WALKOVER',
        previousMatchUpStatus: 'DOUBLE_WALKOVER',
        sourceMatchUpId: 'South|2|2',
      },
    },
  });
});
