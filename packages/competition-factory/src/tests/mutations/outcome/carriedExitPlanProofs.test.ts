import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { removeDoubleExit } from '@Mutate/drawDefinitions/matchUpGovernor/removeDoubleExit';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { findMisplacedProvenance } from '@Mutate/matchUps/matchUpStatus/reconcileProvenanceSides';
import { pendingRelayedWinner } from '@Mutate/matchUps/outcome/plan/unwindSeats';
import { unwoundPath } from '@Mutate/matchUps/outcome/plan/unwindPath';
import { givenWinnerReason, unwoundKeptOutOps } from '@Mutate/matchUps/outcome/plan/givenWinner';
import { refreshedArrivalOps } from '@Mutate/matchUps/outcome/plan/exitCorrections';
import {
  plannedWinnerReceipt,
  producedTarget,
  producedTargetOps,
  producedTargetReason,
} from '@Mutate/matchUps/outcome/plan/producedTarget';
import { carriedReason, relabelCarryReason, withdrawnReason } from '@Mutate/matchUps/outcome/plan/carriedExit';
import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { planWrite } from '@Mutate/matchUps/outcome/write';
import { FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { BYE, COMPLETED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it } from 'vitest';

afterEach(() => engine.reset());

function firstRoundCarry() {
  const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8, participantsCount: 8 }],
    nonRandom: 19,
  });
  const draw = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'draws')[0];
  const source = defined(
    getMatchUpsMap({ drawDefinition: draw }).drawMatchUps.find(
      (entry) => entry.roundNumber === 1 && entry.roundPosition === 1,
    ),
    'opening',
  );
  const params = {
    drawId: drawIds[0],
    matchUpId: source.matchUpId,
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    propagateExitStatus: true,
  };
  const args = heldClaimInput({ params, prepared: tournamentRecord });
  const write = defined(planWrite(args.request, args.view, args.route), 'planned walkover');
  return { ...args, write };
}

it('plans the carry into its empty losing seat and leaves an occupied or attributed receiver alone', () => {
  const { view, write } = firstRoundCarry();
  const targets = view.targets;
  expect(targets.directLoserSeat?.key).toContain('"loser"');
  expect(carriedReason(view, write)).toBeUndefined();
  const seat = defined(targets.loserTargetSeat, 'landing seat');
  expect(seat.free).toBe(true);
  seat.free = false;
  expect(carriedReason(view, write)).toBe('exit');
  seat.free = true;
  const record = defined(targets.loserMatchUpRecord, 'landing record');
  targets.loserMatchUpRecord = { ...record, reasons: true };
  expect(carriedReason(view, write)).toBe('exit');
  expect(relabelCarryReason(view, write)).toBe('exit');
  targets.loserMatchUpRecord = { ...record, provenance: true };
  expect(carriedReason(view, write)).toBe('exit');
  expect(relabelCarryReason(view, write)).toBe('exit');
  targets.loserMatchUpRecord = record;
  expect(carriedReason(view, write)).toBeUndefined();
});

it('does not withdraw another origin, a convergence, or a carry that awarded a BYE', () => {
  const { view, request } = firstRoundCarry();
  const target = defined(
    view.inContextDrawMatchUps?.find((entry) => entry.matchUpId === view.targets.loserMatchUpId),
    'loser landing',
  );
  const side = defined(
    target.sides?.find((entry) => entry.sideNumber === 2),
    'opposite side',
  );
  const withdrawn = { matchUpStatus: TO_BE_PLAYED, loserWins: false } as const;
  const arrival = {
    sourceMatchUpId: request.matchUpId,
    previousMatchUpStatus: WALKOVER,
    matchUpStatus: WALKOVER,
  } as const;
  view.targets.loserMatchUpCarriesSourceExit = true;
  target.sideExitProvenance = { 1: arrival };
  expect(withdrawnReason(view, withdrawn)).toBeUndefined();
  expect(withdrawnReason(view, { ...withdrawn, loserWins: true })).toBe('exit');
  target.sideExitProvenance = { 1: arrival, 2: { ...arrival, sourceMatchUpId: 'other' } };
  expect(withdrawnReason(view, withdrawn)).toBe('exit');
  target.sideExitProvenance = { 1: arrival };
  target.winningSide = 2;
  side.bye = true;
  expect(withdrawnReason(view, withdrawn)).toBe('exit');
});

it('keys the pending exit to its winner feeder and declines a receiver that already holds a decision', () => {
  const { view, request } = firstRoundCarry();
  const source = defined(
    view.inContextDrawMatchUps?.find((match) => match.matchUpId === request.matchUpId),
    'opening',
  );
  const target = defined(producedTarget(view, source, DOUBLE_WALKOVER), 'winner target');
  expect(producedTargetReason(view, source, target, true)).toBe(true);
  const key = JSON.stringify(['winner', source.structureId, source.matchUpId]);
  expect(producedTargetOps(view, target, source.matchUpId, DOUBLE_WALKOVER)).toContainEqual({
    op: 'mergeSideExitProvenance',
    matchUpId: target.entry.matchUpId,
    provenance: {
      [key]: { sourceMatchUpId: source.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER, matchUpStatus: WALKOVER },
    },
  });
  expect(plannedWinnerReceipt(view, undefined, target.entry, source, target.fedSide)).toBeUndefined();
  target.entry.sideExitProvenance = {
    [target.awardedSide]: { sourceMatchUpId: 'other', previousMatchUpStatus: WALKOVER },
  };
  expect(producedTargetReason(view, source, target, true)).toBe(false);
  delete target.entry.sideExitProvenance;
  target.entry.winningSide = target.awardedSide;
  expect(producedTargetReason(view, source, target, true)).toBe(false);
});

it('refreshes the verified incoming winner receipt and avoids using a mismatched or missing stored origin', () => {
  const args = firstRoundCarry();
  const { view, request, write, drawDefinition } = args;
  const source = defined(
    view.inContextDrawMatchUps?.find((m) => m.matchUpId === request.matchUpId),
    'source',
  );
  const target = defined(producedTarget(view, source, DOUBLE_WALKOVER), 'winner landing');
  const { entry, fedSide } = target;
  const stored = defined(
    getMatchUpsMap({ drawDefinition }).drawMatchUps.find((m) => m.matchUpId === entry.matchUpId),
    'raw landing',
  );
  const receipt = { sourceMatchUpId: source.matchUpId, previousMatchUpStatus: COMPLETED } as const;
  const key = JSON.stringify(['winner', source.structureId, source.matchUpId]);
  view.existing.matchUpStatus = COMPLETED;
  entry.sideExitProvenance = { [fedSide]: receipt };
  stored.sideExitProvenance = { [key]: receipt };
  expect(view.retainedReceiptKey?.(entry, fedSide)).toBe(key);
  const route = 'apply-values' as const;
  const refresh = () => refreshedArrivalOps({ ...args, route });
  expect(refresh()).toContainEqual({
    op: 'mergeSideExitProvenance',
    matchUpId: entry.matchUpId,
    provenance: { [key]: { ...receipt, previousMatchUpStatus: write.matchUpStatus } },
    announcedAs: 'refreshArrivals',
  });
  expect(refreshedArrivalOps({ ...args, route, write: undefined })).toEqual([]);
  stored.sideExitProvenance = { [fedSide]: receipt };
  expect(view.retainedReceiptKey?.(entry, fedSide)).toBeUndefined();
  stored.sideExitProvenance = { [key]: { ...receipt, sourceMatchUpId: 'other' } };
  expect(refresh()).toBeUndefined();
  stored.sideExitProvenance = { [key]: { ...receipt, previousMatchUpStatus: TO_BE_PLAYED } };
  expect(refresh()).toBeUndefined();
  expect(view.retainedReceiptKey?.({ ...entry, matchUpId: 'unknown' }, fedSide)).toBeUndefined();
});

it('keeps a pending relayed exit only when the intervening BYE still records that double exit', () => {
  const { view, request, drawDefinition } = firstRoundCarry();
  const source = defined(
    view.inContextDrawMatchUps?.find((entry) => entry.matchUpId === request.matchUpId),
    'source',
  );
  const relay = defined(
    view.inContextDrawMatchUps?.find((entry) => entry.matchUpId === source.winnerMatchUpId),
    'winner relay',
  );
  const finalId = defined(relay.winnerMatchUpId, 'next round');
  const receipt = {
    sourceMatchUpId: source.matchUpId,
    previousMatchUpStatus: DOUBLE_WALKOVER,
    matchUpStatus: WALKOVER,
  } as const;
  const rederived = { matchUpStatus: WALKOVER, provenance: { 1: receipt } } as const;
  source.matchUpStatus = DOUBLE_WALKOVER;
  relay.matchUpStatus = BYE;
  delete relay.sideExitProvenance;
  expect(pendingRelayedWinner(view, finalId, rederived)).toBe(false);
  relay.sideExitProvenance = { 1: { ...receipt, sourceMatchUpId: 'other' } };
  expect(pendingRelayedWinner(view, finalId, rederived)).toBe(false);
  relay.sideExitProvenance = { 1: receipt };
  expect(pendingRelayedWinner(view, finalId, rederived)).toBe(true);
  expect(pendingRelayedWinner(view, source.matchUpId, rederived)).toBe(false);
  expect(unwoundPath(view, 'unknown-source', drawDefinition)).toBeUndefined();
});

it('does not direct a winner when the write has none or the score has not been decided', () => {
  const args = firstRoundCarry();
  expect(givenWinnerReason({ ...args, write: undefined })).toBe('exit');
  expect(givenWinnerReason({ ...args, write: { ...args.write, winningSide: undefined } })).toBe('exit');
  expect(givenWinnerReason({ ...args, write: { ...args.write, matchUpStatus: TO_BE_PLAYED } })).toBe('exit');
});

it('does not repair an imported positional exit from a missing target or an unrelated winner path', () => {
  const { view, request, drawDefinition } = firstRoundCarry();
  const matches = defined(view.inContextDrawMatchUps, 'matches');
  const source = defined(
    matches.find((m) => m.matchUpId === request.matchUpId),
    'source',
  );
  const target = defined(producedTarget(view, source, DOUBLE_WALKOVER), 'target');
  const map = getMatchUpsMap({ drawDefinition });
  const stored = defined(
    map.drawMatchUps.find((m) => m.matchUpId === target.entry.matchUpId),
    'stored target',
  );
  const entry = {
    sourceMatchUpId: source.matchUpId,
    previousMatchUpStatus: DOUBLE_WALKOVER,
    matchUpStatus: WALKOVER,
  } as const;
  stored.sideExitProvenance = { [target.awardedSide]: entry };
  const locate = (context = matches) => findMisplacedProvenance({ inContextDrawMatchUps: context, matchUpsMap: map });
  expect(locate()).toEqual([{ stored, expected: target.fedSide, entry }]);
  expect(locate(matches.filter((m) => m.matchUpId !== stored.matchUpId))).toEqual([]);
  const foreign = defined(
    matches.find((m) => m.structureId !== source.structureId),
    'other structure',
  );
  stored.sideExitProvenance = { [target.awardedSide]: { ...entry, sourceMatchUpId: foreign.matchUpId } };
  expect(locate()).toEqual([]);
  const final = defined(
    matches.find((m) => m.structureId === source.structureId && !m.winnerMatchUpId),
    'final',
  );
  stored.sideExitProvenance = { [target.awardedSide]: { ...entry, sourceMatchUpId: final.matchUpId } };
  expect(locate()).toEqual([]);
  stored.sideExitProvenance = { [target.awardedSide]: { ...entry, sourceMatchUpId: 'unknown' } };
  expect(locate()).toEqual([]);
});

it('propagates a missing round on an outgoing link before unwinding either target', () => {
  const { drawDefinition, view, request } = firstRoundCarry();
  const inContextDrawMatchUps = defined(view.inContextDrawMatchUps, 'matchups');
  const matchUp = defined(
    inContextDrawMatchUps.find((m) => m.matchUpId === request.matchUpId),
    'source',
  );
  const targetData = positionTargets({ inContextDrawMatchUps, drawDefinition, matchUpId: matchUp.matchUpId });
  expect(targetData.targetMatchUps?.winnerMatchUp?.matchUpId).toBe(matchUp.winnerMatchUpId);
  const link = defined(
    drawDefinition.links?.find((l) => l.linkType === 'LOSER' && l.source.structureId === matchUp.structureId),
    'main loser link',
  );
  delete link.source.roundNumber;
  const before = structuredClone(drawDefinition);
  const result = removeDoubleExit({
    matchUp,
    targetData,
    drawDefinition,
    inContextDrawMatchUps,
    matchUpsMap: getMatchUpsMap({ drawDefinition }),
    // a partial context: the malformed link is met before the structure is read
  } as unknown as Parameters<typeof removeDoubleExit>[0]);
  expect(result.error).toEqual(INVALID_VALUES);
  expect(drawDefinition).toEqual(before);
});

it('declines a conditioned unwind and a BYE reservation for a different receiving seat', () => {
  const { drawDefinition, request, view, direction } = firstRoundCarry();
  const loser = defined(direction?.loser, 'loser');
  const drawPosition = defined(view.targets.loserTargetDrawPosition, 'loser position');
  expect(
    unwoundKeptOutOps(view, [], { ...loser, arrives: false, bye: { structureId: 'other', drawPosition } }),
  ).toBeUndefined();
  const link = defined(
    drawDefinition.links?.find(
      (l) => l.linkType === 'LOSER' && l.source.structureId === view.targets.source.structureId,
    ),
    'loser link',
  );
  link.linkCondition = 'requires historical eligibility';
  expect(unwoundPath(view, request.matchUpId, drawDefinition)).toBeUndefined();
});
