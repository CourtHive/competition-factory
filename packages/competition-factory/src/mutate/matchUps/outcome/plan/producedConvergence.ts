import { buildSideExitProvenance, collapseDoubleExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { SINGLE_EXITS, indexed, pairedFeeder, onwardFrom } from './planShared';
import { ownByeChain, unfillableByeChain, walkChain } from './byeChain';
import { convergedLoser, type LandingService } from './directionOps';
import { claimEdges } from './placementClaims';
import { isDoubleExit } from '@Validators/isExit';
import { convergedWrite } from './convergedWrite';
import { releaseWalk } from '../unwindWalk';
import { holdsReasons } from '../reasons';
import {
  plannedWinnerReceipt,
  producedTarget,
  producedTargetReason,
  producedAwardWriteOps,
  resolveProduced,
  relayProducedExit,
} from './producedTarget';

// constants and types
import type { AbstainReason, SeatObligation, DirectionPlan, MatchUpWrite, OutcomeRequest, OutcomeView } from '../types';
import { BYE, COMPLETED, IN_PROGRESS, TO_BE_PLAYED, RETIRED } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, SideExitProvenance } from '@Types/tournamentTypes';
import type { ConvergedContext, ConvergedWrite } from './convergedWrite';
import type { Claim } from './placementClaims';
import type { ProducedTarget } from './producedTarget';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ByeChain } from './byeChain';
import type { OutcomeOp } from '../ops';

/**
 * A PRODUCED exit meeting the pending exit a double exit produced in the next matchUp (`existingExit`): the
 * double exit they make, written by `convergedWrite`, and what it produces on.
 */

export type ProducedConvergence = {
  /** this matchUp's own loser seat: a BYE and its chain, placed first (`handleLoserMatchUp`) */
  own?: ByeChain;
  /** the onward matchUp's loser seat, which its produced exit leaves unfillable: a BYE and its chain */
  onwardBye?: ByeChain;
  landing: HydratedMatchUp;
  /** the side the double exit feeds, which takes its origin beside the one standing there */
  fedSide: 1 | 2;
  matchUpStatus: MatchUpStatusUnion;
  /** where the converged double exit produces in turn: none from a final */
  onward?: ProducedTarget;
  /** the arriving side's origin, merged beside the standing one */
  provenance?: SideExitProvenance;
  /** under the policy off, the landing's loser link as its re-entry serves it (L2, DEA:1594) */
  reentry?: LandingService;
};

export function producedConvergedReason(
  view: OutcomeView,
  request: OutcomeRequest,
  write: MatchUpWrite,
  direction?: DirectionPlan,
  context: ConvergedContext = {},
): ProducedConvergence | undefined {
  const { targets } = view;
  const converged = direction?.converged;
  const source = indexed(view, request.matchUpId);
  const linked = !!targets.loserLink || !!targets.loserMatchUpId;
  if (!converged || !source) return undefined;
  // With the policy off, plannedExitReason projects linked exits together.
  if (linked && !view.draw.propagatesByeOnDoubleExit) return undefined;
  // the own seat as the chain's shapes plan it, or as the view's walk of v1's recursion places it
  const walkedOwn = view.targets.byeWalk?.own;
  const own = linked ? (ownByeChain(view) ?? (walkedOwn ? walkChain(walkedOwn) : undefined)) : undefined;
  if (linked && !own) return undefined;
  const target = producedTarget(view, source, write.matchUpStatus as MatchUpStatusUnion);
  const landing = target?.entry;
  if (!target || !landing || target.feed || landing.matchUpId !== converged.matchUpId) return undefined;
  if (!SINGLE_EXITS.has(landing.matchUpStatus) || landing.matchUpStatus === RETIRED || landing.winningSide)
    return undefined;
  if (holdsReasons(landing) || landing.score?.scoreStringSide1) return undefined;
  // the landing's own loser seat took its BYE when the first exit was produced there: the BYE `conditionallyAdvanceDrawPosition`
  // places again (DEA:1050) is nothing. Under `doubleExitPropagateBye: false` the landing re-enters as its double exit's
  // source (DEA:1594), where that BYE gives way to the exit it produces (`reclaimSingleExitBye`, L2 below)
  const landingSeat = targets.winnerLoserSeat;
  const landingLinked = !!landing.loserMatchUpId;
  if (landingLinked && landingSeat?.matchUpId !== landing.loserMatchUpId) return undefined;
  if (landingLinked && !landingSeat?.seat?.bye) return undefined;
  if ((landing.drawPositions ?? []).some(Boolean)) return undefined;
  const standingProvenance = landing.sideExitProvenance ?? {};
  const standing = standingProvenance[target.awardedSide];
  if (standingProvenance[target.fedSide] || !standing || !isDoubleExit(standing.previousMatchUpStatus))
    return undefined;
  const matchUpStatus = collapseDoubleExitStatus([write.matchUpStatus, landing.matchUpStatus]);
  if (matchUpStatus !== converged.matchUpStatus) return undefined;
  const arriving = buildSideExitProvenance({
    sourceMatchUpStatus: write.matchUpStatus as MatchUpStatusUnion,
    sourceMatchUpId: request.matchUpId,
    sourceSideNumber: target.fedSide,
  });
  const provenance = plannedWinnerReceipt(view, arriving, landing, source, target.fedSide);
  const reentry = landingReentry(view, context, { landing, matchUpStatus, provenance });
  if (!reentry) return undefined;
  const planned = { own, landing, fedSide: target.fedSide, matchUpStatus, provenance, reentry };
  if (!landing.winnerMatchUpId) return apart(planned);
  const onward = producedTarget(view, landing, matchUpStatus);
  const onwardLinked = !!onward?.entry.loserMatchUpId;
  // the onward matchUp's loser seat takes its BYE whatever the policy (`advanceByeToLoserMatchUp`, DEA:1050–1063)
  if (!onward || !producedTargetReason(view, landing, onward, onwardLinked)) return undefined;
  const seat = targets.onwardLoserSeat;
  const onwardBye = onwardLinked ? unfillableByeChain(view, onward.entry, { seat, levels: seat?.levels }) : undefined;
  if (onwardLinked && !onwardBye) return undefined;
  // a re-entry that writes can clear a BYE the chain was read past
  if (onwardBye && reentry.ops.length) return undefined;
  return apart({ ...planned, onward, onwardBye });
}

/**
 * Under the policy off the landing re-enters as its double exit's source (DEA:1594) once its convergence is written, on
 * the convergence's status (DEA:1189), reading the refresh it was handed (DEA:1596): its loser link served there (L2).
 * Nothing where the landing links no loser on, or under the policy on
 */
function landingReentry(
  view: OutcomeView,
  context: ConvergedContext,
  written: ConvergedWrite,
): LandingService | undefined {
  const { landing, matchUpStatus, provenance } = written;
  if (!landing.loserMatchUpId || view.draw.propagatesByeOnDoubleExit) return { ops: [], touched: [] };
  const prefix = reentryPrefix(view, context, { landing, matchUpStatus, provenance });
  return convergedLoser({ matchUpId: landing.matchUpId, matchUpStatus, prefix }, context.landing);
}

/** what v1 has written when the landing re-enters: the caller's prefix and the landing's own result */
function reentryPrefix(
  view: OutcomeView,
  context: ConvergedContext,
  { landing, matchUpStatus, provenance }: ConvergedWrite,
): OutcomeOp[] {
  return [...(context.prefix ?? []), ...convergedWrite(view, { landing, matchUpStatus, provenance })];
}

/** a convergence touching any matchUp twice is v1's */
function apart(planned: ProducedConvergence): ProducedConvergence | undefined {
  const touched = [
    ...(planned.own?.matchUpIds ?? []),
    ...(planned.reentry?.touched ?? []),
    ...(planned.onwardBye?.matchUpIds ?? []),
    planned.landing.matchUpId,
    ...(planned.onward ? [planned.onward.entry.matchUpId] : []),
  ];
  return new Set(touched).size === touched.length ? planned : undefined;
}

/** the convergence written on the next matchUp, as v1 writes it there, and the exit it produces on */
export function producedConvergedOps(
  view: OutcomeView,
  request: OutcomeRequest,
  write: MatchUpWrite,
  direction?: DirectionPlan,
  context: ConvergedContext = {},
): OutcomeOp[] | undefined {
  const planned = producedConvergedReason(view, request, write, direction, context);
  if (!planned) return undefined;
  const { own, reentry } = planned;
  return [
    ...(own ? [...own.assigns, ...own.writes] : []),
    ...convergedWrite(view, { ...planned, reentered: reentry?.ops }),
  ];
}

/** A result in a group sends nobody anywhere. Whatever it was before, a double exit only changes the standings. */
export const staysInGroup = ({ group, targets }: OutcomeView) =>
  !!group && !targets.winnerMatchUpId && !targets.loserMatchUpId;

/** A result already in progress, a rebuilt correction or a dual can require
 * the existing seat and release writers. Resolve the receiving claim once
 * before admitting that route. */
export function producedReason(
  view: OutcomeView,
  request: OutcomeRequest,
  direction?: DirectionPlan,
  write?: MatchUpWrite,
  context?: ConvergedContext,
): AbstainReason | SeatObligation | undefined {
  const { existing, targets } = view;
  if (!write || !isDoubleExit(write.matchUpStatus) || request.matchUpStatus !== write.matchUpStatus) return 'exit';
  if (!direction && staysInGroup(view)) return undefined;
  if (
    existing.winningSide ||
    targets.byeTarget ||
    (existing.matchUpStatus !== TO_BE_PLAYED && existing.matchUpStatus !== IN_PROGRESS)
  )
    return 'exit';
  if (direction?.converged)
    return producedConvergedReason(view, request, write, direction, context) ? undefined : 'exit';
  if (direction?.decider) return 'exit';
  if (!targets.winnerMatchUpId) return { kind: 'double-exit-seats' };
  const target = targets.winner;
  const source = indexed(view, request.matchUpId);
  if (!direction?.produced || !target || !source || !write.matchUpStatus) return 'exit';
  const linked = !!targets.loserLink || !!targets.loserMatchUpId;
  if (target.hasBye) return !linked && relayProducedExit(view, source, write.matchUpStatus) ? undefined : 'exit';
  if (target.holdsResult || target.carriesExit || target.carriedStatuses.length) return 'exit';
  const entry = indexed(view, direction.produced.matchUpId);
  if (!entry || !directAward(view, direction.produced, source, write.matchUpStatus)) return 'exit';
  if (!linked && !entry.loserMatchUpId) return undefined;
  return entry.feedRound ? 'exit' : { kind: 'double-exit-seats', targetMatchUpId: entry.matchUpId };
}

/** Both a real advancement and a feed-round reservation need a free onward slot. */
function directAward(
  view: OutcomeView,
  produced: NonNullable<DirectionPlan['produced']>,
  source: HydratedMatchUp,
  status: MatchUpStatusUnion,
  context?: ConvergedContext,
) {
  const entry = indexed(view, produced.matchUpId);
  if (
    !entry ||
    entry.matchUpStatus !== TO_BE_PLAYED ||
    holdsReasons(entry) ||
    Object.keys(entry.sideExitProvenance ?? {}).length
  )
    return undefined;
  const paired = entry.feedRound ? undefined : pairedFeeder(view, source);
  const other = entry.sides?.find((s) => s.sideNumber === produced.winningSide);
  // A qualifier can pass a bye before anyone holds the place. Reserve it onward
  // without recording an arrival or awarding the exit to an absent player.
  const waiting =
    !view.isTeam &&
    other?.qualifier &&
    !other.participantId &&
    other.drawPosition &&
    paired?.matchUpStatus === BYE &&
    paired.drawPositions?.includes(other.drawPosition);
  if (other?.bye) return undefined;
  const unnamedMayWin = !view.participants.requireForScoring;
  const peer: Claim | undefined = waiting ? { kind: 'open' } : eligiblePeer(view, unnamedMayWin, entry, paired, other);
  if (!peer) return undefined;
  const side = produced.winningSide === 1 ? 2 : 1;
  const result = resolveProduced(entry, side, status, peer);
  if (!result) return undefined;
  const position = other?.drawPosition;
  const onward = position ? onwardFrom(view, entry, position) : undefined;
  if (position && !onward && (entry.feedRound || entry.winnerMatchUpId)) return undefined;
  const built = buildSideExitProvenance({
    sourceMatchUpStatus: status,
    sourceMatchUpId: source.matchUpId,
    sourceSideNumber: side,
    pairedMatchUpStatus: waiting ? undefined : paired?.matchUpStatus,
    pairedMatchUpId: paired?.matchUpId,
  });
  const own = plannedWinnerReceipt(view, built, entry, source, side);
  const provenance = plannedWinnerReceipt(view, own, entry, paired, produced.winningSide);
  const award = producedAwardWriteOps(entry.matchUpId, result.status, result.winner, provenance, onward);
  if (!context || source.structureId !== entry.structureId) return award;
  const held = entry.drawPositions?.filter((dp): dp is number => !!dp && !!source.drawPositions?.includes(dp));
  if (!held?.length) return award;
  if (!context.drawDefinition || !entry.roundNumber || (position && held.includes(position))) return undefined;
  const release = releaseWalk({
    inContextDrawMatchUps: view.inContextDrawMatchUps ?? [],
    propagatesBye: !!view.draw.propagatesByeOnDoubleExit,
    fromRoundNumber: entry.roundNumber,
    drawDefinition: context.drawDefinition,
    structureId: entry.structureId,
    drawPositions: held,
  });
  return release && [...release, ...award];
}

// A number carried through a win or a bye has earned its place even before
// assignment. Feed-round and qualifier reservations are still waiting.
export function eligiblePeer(
  view: OutcomeView,
  unnamedMayWin: boolean,
  entry: HydratedMatchUp,
  paired?: HydratedMatchUp,
  other?: { participantId?: string; drawPosition?: number; qualifier?: boolean },
): Claim | undefined {
  if (entry.feedRound) return !other?.participantId && other?.drawPosition ? { kind: 'open' } : undefined;
  if (!other?.drawPosition)
    return !other?.participantId && paired?.matchUpStatus === TO_BE_PLAYED ? { kind: 'open' } : undefined;
  if (
    paired?.matchUpStatus !== BYE &&
    !(paired?.winningSide && (paired.matchUpStatus === COMPLETED || SINGLE_EXITS.has(paired.matchUpStatus)))
  )
    return undefined;
  if (other.participantId) return { kind: 'entrant', participantId: other.participantId };
  if (!unnamedMayWin || other.qualifier || reservedForArrival(view, entry, other.drawPosition)) return undefined;
  return { kind: 'position' };
}

// A BYE can carry an empty reservation through several rounds. Check the
// link at the place where the position entered, not just the last feeder.
function reservedForArrival(view: OutcomeView, entry: HydratedMatchUp, position: number): boolean {
  const { drawDefinition, inContextDrawMatchUps } = view;
  if (!drawDefinition || !inContextDrawMatchUps) return true;
  if (!drawDefinition.links?.some((link) => link.target.structureId === entry.structureId)) return false;
  const path = new Set(
    inContextDrawMatchUps
      .filter((m) => !m.collectionId && m.structureId === entry.structureId && m.drawPositions?.includes(position))
      .map((m) => m.matchUpId),
  );
  return inContextDrawMatchUps.some((from) => {
    if (from.collectionId || from.structureId === entry.structureId) return false;
    const loser = from.loserMatchUpId && path.has(from.loserMatchUpId);
    const winner = from.winnerMatchUpId && path.has(from.winnerMatchUpId);
    if (!loser && !winner) return false;
    const { targetMatchUps } = claimEdges({ drawDefinition, inContextDrawMatchUps }, from);
    return !!(
      (loser && targetMatchUps?.loserTargetDrawPosition === position) ||
      (winner && targetMatchUps?.winnerTargetDrawPosition === position)
    );
  });
}

export function producedExitOps(
  view: OutcomeView,
  request: OutcomeRequest,
  write: MatchUpWrite,
  direction?: DirectionPlan,
  context?: ConvergedContext,
): OutcomeOp[] | undefined {
  if (direction?.converged) return producedConvergedOps(view, request, write, direction, context);
  if (!direction?.produced) return [];
  const source = indexed(view, request.matchUpId);
  if (!source || !write.matchUpStatus) return undefined;
  return view.targets.winner?.hasBye
    ? relayProducedExit(view, source, write.matchUpStatus)
    : directAward(view, direction.produced, source, write.matchUpStatus, context);
}
