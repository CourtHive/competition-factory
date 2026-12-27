import { itWithBothExitWriters } from '@Tests/testHarness/outcome/previousExitWriter';
import { getDrawDefinition, getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { byeSeatsOwedTo, feederSendsNobody } from '@Query/drawDefinition/feederSendsNobody';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { setSubscriptions } from '@Global/state/globalState';
import { expect } from 'vitest';

/**
 * A DISSOLVED CONVERGENCE SENDS ITS SINGLE EXIT'S BYE (census A1 wave 4, R12c; COMPASS 32/27 seed 21034527 under
 * `doubleExitPropagateBye: false`).
 *
 * `East|1|8`'s double walkover produces a walkover in `West|1|4`, pending over two empty seats while side 1 awaits the
 * loser of `East|1|7`. A produced exit has nobody for a loser, so its loser seat, `South|1|2`, is owed a BYE at once:
 * the seat's feeder sends nobody across its loser link because its exit is pending (`feederSendsNobody`:
 * `EXIT_PENDING`), and the seat is among those `East|1|8` is the reason for (`byeSeatsOwedTo`). When a double exit at
 * `East|1|7` converged with it and is cleared, the unwind re-derives `West|1|4` to that pending single exit, and once
 * took its loser-seat BYE away with the convergence's claim. The re-derived exit now sends its BYE over its loser link
 * as forward play does (`propagateUnfillableLoserBye`), and the BYE-vs-BYE matchUp there and the rounds after it stand
 * as they did.
 *
 * The awaited participant then arrives: `East|1|7` played sends its loser to `West|1|4`, which is decided for them,
 * and `South|1|2` keeps its BYE, now because the decided exit's loser is nobody (`NOBODY_LOST`).
 *
 * The scheduled draw once recorded `East|1|8`'s claim on that BYE (`byeClaims`); the ledger is retired, so the seat
 * carries no provenance, and what the claim stood for is read from the draw.
 */

const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const CLEAR = { matchUpStatus: 'TO_BE_PLAYED', score: { scoreStringSide1: '', scoreStringSide2: '' } };

/** a BYE origin is a may-record fact (exit-propagation.md), so the view leaves it out, as the census round trip does */
const isByeOrigin = (entry: any) => entry?.matchUpStatus === 'BYE' && entry?.previousMatchUpStatus === 'BYE';

/** why `feeder` sends nobody across its loser link, and the seats `owner` is the reason for, as the draw stands */
function reading(drawId: string, { feeder: feederKey, owner }: { feeder: string; owner: string }) {
  const drawDefinition = getDrawDefinition(drawId);
  const inContextDrawMatchUps = getDrawMatchUps(drawId);
  const find = (key: string) => inContextDrawMatchUps.find((matchUp: any) => coordinate(matchUp) === key);
  const feeder = find(feederKey);
  const loserTargetLink = positionTargets({ matchUpId: feeder.matchUpId, inContextDrawMatchUps, drawDefinition })
    ?.targetLinks?.loserTargetLink;
  return {
    reason: feederSendsNobody({ inContextDrawMatchUps, loserTargetLink, drawDefinition, feeder }),
    owed: byeSeatsOwedTo({ inContextDrawMatchUps, drawDefinition, matchUpId: find(owner).matchUpId }).map(coordinate),
  };
}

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
 * and the arrival the probe matchUp sends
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
  const readBefore = reading(drawId, row.derived);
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
  const readAfter = reading(drawId, row.derived);
  const arrival = observeMutation({ propagateExitStatus, matchUpId: probe.matchUpId, outcome: row.arrival, drawId });
  expect(arrival.error).toBeUndefined();
  expect(arrival.invariantViolations ?? []).toEqual([]);
  const arrived = view(drawId, [...row.watch, 'West|2|2']);
  const readArrived = reading(drawId, row.derived);
  return { before, forward, after, readBefore, readAfter, arrived, readArrived };
}

const ADISSOLVEDCONVERGENCESENDSITSSINGLEEXITSBYE = {
  config: { participantsCount: 27, propagateExitStatus: true, drawSize: 32, drawType: 'COMPASS', seed: 21034527 },
  policyDefinitions: { progression: { doubleExitPropagateBye: false } },
  probe: { structureName: 'East', roundNumber: 1, roundPosition: 7, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
  watch: ['South|1|2', 'South|2|1', 'South|3|1', 'West|1|4'],
  arrival: { winningSide: 1 },
  derived: { feeder: 'West|1|4', owner: 'East|1|8' },
  steps: [
    { structureName: 'East', roundNumber: 1, roundPosition: 11, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 4, outcome: { winningSide: 2 } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 11,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 7, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 2, roundPosition: 6, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 15, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 3,
      outcome: { matchUpStatus: 'DEFAULTED', winningSide: 1 },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 13, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 2, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 2, roundPosition: 2, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 6, outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 } },
    { structureName: 'West', roundNumber: 1, roundPosition: 2, outcome: { winningSide: 2 } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 15,
      outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: 'TO_BE_PLAYED' },
    },
    {
      structureName: 'East',
      roundNumber: 2,
      roundPosition: 2,
      outcome: { matchUpStatus: 'RETIRED', winningSide: 1, score: { sets: [{ side1Score: 6, side2Score: 3 }] } },
    },
    { structureName: 'West', roundNumber: 1, roundPosition: 2, outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 } },
    { structureName: 'East', roundNumber: 2, roundPosition: 2, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 9, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 7, outcome: { matchUpStatus: 'DOUBLE_DEFAULT' } },
    { structureName: 'West', roundNumber: 2, roundPosition: 3, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
    { structureName: 'East', roundNumber: 1, roundPosition: 2, outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 8, outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 11,
      outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: 'TO_BE_PLAYED' },
    },
    { structureName: 'West', roundNumber: 2, roundPosition: 3, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 7, outcome: { winningSide: 1 } },
    {
      structureName: 'West',
      roundNumber: 2,
      roundPosition: 2,
      outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: 'TO_BE_PLAYED' },
    },
    {
      structureName: 'East',
      roundNumber: 1,
      roundPosition: 7,
      outcome: { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: 'TO_BE_PLAYED' },
    },
    { structureName: 'East', roundNumber: 1, roundPosition: 4, outcome: { winningSide: 2 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 13, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 1, roundPosition: 13, outcome: { winningSide: 1 } },
    { structureName: 'East', roundNumber: 2, roundPosition: 6, outcome: { winningSide: 1 } },
  ],
};

itWithBothExitWriters(
  'an unwound convergence re-derived to a pending single exit keeps its loser seat a BYE until the arrival and after',
  () => {
    const { before, forward, after, readBefore, readAfter, arrived, readArrived } = roundTrip(
      ADISSOLVEDCONVERGENCESENDSITSSINGLEEXITSBYE,
      'aDissolvedConvergenceSendsItsSingleExitsBye',
    );
    // the scheduled draw, as every entry order of its standing results leaves it
    expect(before['South|1|2']).toEqual({
      matchUpStatus: 'BYE',
      winningSide: null,
      sides: ['BYE', 'BYE'],
      provenance: null,
    });
    // the produced exit in West|1|4 is pending: no winningSide, nobody seated
    expect(before['West|1|4']).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: null, sides: ['-', '-'] });
    // its side 2 BYE is owed to East|1|8: the seat's feeder West|1|4 is a pending exit with nobody for a loser
    expect(readBefore.reason).toEqual('EXIT_PENDING');
    expect(readBefore.owed).toContain('South|1|2');
    // what the probe changed there
    expect(forward['South|1|2']).toEqual({
      matchUpStatus: 'BYE',
      winningSide: null,
      sides: ['BYE', '-'],
      provenance: {
        '2': {
          matchUpStatus: 'WALKOVER',
          previousMatchUpStatus: 'DOUBLE_WALKOVER',
          sourceMatchUpId: 'West|1|4',
        },
      },
    });
    // and the clear puts it back
    expect(after).toEqual(before);
    expect(readAfter).toEqual(readBefore);
    // the arrival is decided for and goes on; the loser seat keeps its BYE
    expect(arrived['West|1|4']).toMatchObject({ matchUpStatus: 'WALKOVER', winningSide: 1, sides: ['P', '-'] });
    expect(arrived['West|2|2'].sides).toEqual(['P', 'P']);
    expect(arrived['South|1|2']).toEqual(before['South|1|2']);
    expect(readArrived).toEqual({ ...readBefore, reason: 'NOBODY_LOST' });
  },
);
