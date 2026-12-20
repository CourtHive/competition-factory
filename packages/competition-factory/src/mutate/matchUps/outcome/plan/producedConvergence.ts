import { buildSideExitProvenance, collapseDoubleExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { ownByeChain, sourceSeatFrame, unfillableByeChain, walkChain } from './byeChain';
import { SINGLE_EXITS, indexed, pairedFeeder, onwardFrom } from './planShared';
import { landingLoserLink, type LandingService } from './landingLoserLink';
import { pendingConvergence } from './pendingConvergence';
import { isDoubleExit } from '@Validators/isExit';
import { convergedWrite } from './convergedWrite';
import { releaseWalk } from '../unwindWalk';
import { currentLinkedSeat } from '../view';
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
import type { PendingConvergence } from './pendingConvergence';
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
  /** under `doubleExitPropagateBye: false`, the pending exit on that seat converged instead (`handleEmptyExitLoser`) */
  pending?: PendingConvergence;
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
  /** all the double exit sends on, planned as the landing's own call (`convergedOnward`) */
  sentOn?: OutcomeOp[];
};

// The produced twin of `convergenceAt`: a separate RULE 4 by the same ruling (see the comment there).
/**
 * a double exit whose produced exit meets an exit standing in the next matchUp (`conditionallyAdvanceDrawPosition`'s
 * `existingExit`): the two converge there (`collapseDoubleExitStatus`: two defaults a `DOUBLE_DEFAULT`, anything else a
 * `DOUBLE_WALKOVER`), with no winner, the arriving side's origin merged beside the standing one, and that double exit
 * produces on as one entered there would (`advanceConvergedWinner`). Planned where the standing exit is a pending one a
 * double exit beside this one produced (its origin alone, on the other side; nobody there; no score, codes or loser link),
 * nothing links a loser on from this matchUp, and the exit produced onward lands clean (or the landing is a final).
 */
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
  // with loser links, the BYEs they take (`doubleExitPropagateBye`); off, a pending exit there converges (1b)
  const pending =
    linked && !view.draw.propagatesByeOnDoubleExit
      ? pendingConvergence(view, sourceSeatFrame(view, request), request, source, context)
      : undefined;
  if (linked && !view.draw.propagatesByeOnDoubleExit && !pending) return undefined;
  // the own seat as the chain's shapes plan it, or as the view's walk of v1's recursion places it
  const walkedOwn = view.targets.byeWalk?.own;
  const own = linked && !pending ? (ownByeChain(view) ?? (walkedOwn ? walkChain(walkedOwn) : undefined)) : undefined;
  if (linked && !own && !pending) return undefined;
  const target = producedTarget(view, source, write.matchUpStatus as MatchUpStatusUnion);
  const landing = target?.entry;
  if (!target || !landing || target.feed || landing.matchUpId !== converged.matchUpId) return undefined;
  if (!SINGLE_EXITS.has(landing.matchUpStatus) || landing.matchUpStatus === RETIRED || landing.winningSide)
    return undefined;
  if (holdsReasons(landing) || landing.score?.scoreStringSide1) return undefined;
  if (converged.onward)
    return sendingOn(view, { request, write, source, target, own, pending, sentOn: converged.onward });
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
  const reentry = landingReentry(view, context, { landing, matchUpStatus, provenance, pending });
  if (!reentry) return undefined;
  const planned = { own, pending, landing, fedSide: target.fedSide, matchUpStatus, provenance, reentry };
  if (!landing.winnerMatchUpId) return apart(planned);
  const onward = producedTarget(view, landing, matchUpStatus);
  const onwardLinked = !!onward?.entry.loserMatchUpId;
  // the onward matchUp's loser seat takes its BYE whatever the policy (`advanceByeToLoserMatchUp`, DEA:1050–1063)
  if (!onward || !producedTargetReason(view, landing, onward, onwardLinked)) return undefined;
  const seat = targets.onwardLoserSeat;
  const onwardBye = onwardLinked ? unfillableByeChain(view, onward.entry, { seat, levels: seat?.levels }) : undefined;
  if (onwardLinked && !onwardBye) return undefined;
  if (onwardBye && !reenteredBye(view, context, planned, onward.entry, onwardBye)) return undefined;
  return apart({ ...planned, onward, onwardBye });
}

/** the convergence where what its double exit sends on is already planned: the landing's write and the arriving origin */
function sendingOn(
  view: OutcomeView,
  met: {
    request: OutcomeRequest;
    source: HydratedMatchUp;
    target: ProducedTarget;
    sentOn: OutcomeOp[];
    write: MatchUpWrite;
    own?: ByeChain;
    pending?: PendingConvergence;
  },
): ProducedConvergence | undefined {
  const { request, source, target, sentOn, write, own, pending } = met;
  const { entry: landing, fedSide, awardedSide } = target;
  const standing = landing.sideExitProvenance ?? {};
  if (standing[fedSide] || !standing[awardedSide]) return undefined;
  const arriving = buildSideExitProvenance({
    sourceMatchUpStatus: write.matchUpStatus as MatchUpStatusUnion,
    sourceMatchUpId: request.matchUpId,
    sourceSideNumber: fedSide,
  });
  return {
    matchUpStatus: collapseDoubleExitStatus([write.matchUpStatus, landing.matchUpStatus]),
    provenance: plannedWinnerReceipt(view, arriving, landing, source, fedSide),
    landing,
    fedSide,
    sentOn,
    pending,
    own,
  };
}

/**
 * Under the policy off the landing's re-entry (L2) writes between the entry view this chain is planned on and v1's
 * placement (DEA:1052), which reads the live record: its reclaim can clear a BYE the chain reads and does not write
 * (`byeChainProgram`'s terminal level). Certified where the chain planned on the cursor after the re-entry emits the same
 * ops; a re-entry that writes nothing leaves the entry plan as it is
 */
function reenteredBye(
  view: OutcomeView,
  context: ConvergedContext,
  planned: ConvergedWrite & { pending?: PendingConvergence; reentry: LandingService },
  onward: HydratedMatchUp,
  onwardBye: ByeChain,
): boolean {
  const { reentry, landing, matchUpStatus } = planned;
  if (!reentry.ops.length) return true;
  const seat = view.targets.onwardLoserSeat;
  const working = context.landing?.(
    [...reentryPrefix(view, context, planned), ...reentry.ops],
    landing.matchUpId,
    matchUpStatus,
  )?.working;
  const current = working && seat && currentLinkedSeat(working, working.matchUpsMap, seat);
  const entry = working?.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === onward.matchUpId);
  if (!working || !current || !entry) return false;
  const cursor = { ...view, inContextDrawMatchUps: working.inContextDrawMatchUps };
  const replanned = unfillableByeChain(cursor, entry, current);
  const ops = (chain?: ByeChain) => chain && JSON.stringify([chain.assigns, chain.writes, chain.matchUpIds]);
  return ops(replanned) === ops(onwardBye);
}

/**
 * Under the policy off the landing re-enters as its double exit's source (DEA:1594) once its convergence is written, on
 * the convergence's status (DEA:1189), reading the refresh it was handed (DEA:1596): its loser link served there (L2).
 * Nothing where the landing links no loser on, or under the policy on
 */
function landingReentry(
  view: OutcomeView,
  context: ConvergedContext,
  written: ConvergedWrite & { pending?: PendingConvergence },
): LandingService | undefined {
  const { landing, matchUpStatus, provenance, pending } = written;
  if (!landing.loserMatchUpId || view.draw.propagatesByeOnDoubleExit) return { ops: [], touched: [] };
  const prefix = reentryPrefix(view, context, { landing, matchUpStatus, provenance, pending });
  const frame = { phase: 'reentry' as const, matchUpId: landing.matchUpId, cascadeStatus: matchUpStatus, prefix };
  return landingLoserLink(frame, context.landing);
}

/** what v1 has written when the landing re-enters: the caller's prefix, the pending convergence, the landing's own */
function reentryPrefix(
  view: OutcomeView,
  context: ConvergedContext,
  { landing, matchUpStatus, provenance, pending }: ConvergedWrite & { pending?: PendingConvergence },
): OutcomeOp[] {
  return [
    ...(context.prefix ?? []),
    ...(pending ? convergedWrite(view, pending) : []),
    ...convergedWrite(view, { landing, matchUpStatus, provenance }),
  ];
}

/** a convergence touching any matchUp twice is v1's */
function apart(planned: ProducedConvergence): ProducedConvergence | undefined {
  const touched = [
    ...(planned.own?.matchUpIds ?? []),
    ...(planned.pending?.touched ?? []),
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
  const { own, pending, reentry } = planned;
  return [
    ...(own ? [...own.assigns, ...own.writes] : []),
    ...(pending ? convergedWrite(view, pending) : []),
    ...convergedWrite(view, { ...planned, reentered: reentry?.ops }),
    ...(planned.sentOn ?? []),
  ];
}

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
  if (
    existing.winningSide ||
    targets.byeTarget ||
    (existing.matchUpStatus !== TO_BE_PLAYED && existing.matchUpStatus !== IN_PROGRESS)
  )
    return 'exit';
  if (view.group && !view.group.adHoc && !direction && !targets.winnerMatchUpId && !targets.loserMatchUpId)
    return undefined;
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
  if (other?.bye || !eligiblePeer(entry, paired, other)) return undefined;
  const side = produced.winningSide === 1 ? 2 : 1;
  const result = resolveProduced(
    entry,
    side,
    status,
    other?.participantId ? { kind: 'entrant', participantId: other.participantId } : { kind: 'open' },
  );
  if (!result) return undefined;
  const position = other?.drawPosition;
  const onward = position ? onwardFrom(view, entry, position) : undefined;
  if (position && !onward && (entry.feedRound || entry.winnerMatchUpId)) return undefined;
  const built = buildSideExitProvenance({
    sourceMatchUpStatus: status,
    sourceMatchUpId: source.matchUpId,
    sourceSideNumber: side,
    pairedMatchUpStatus: paired?.matchUpStatus,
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

function eligiblePeer(
  entry: HydratedMatchUp,
  paired?: HydratedMatchUp,
  other?: { participantId?: string; drawPosition?: number },
) {
  if (entry.feedRound) return !other?.participantId && !!other?.drawPosition;
  if (!other?.participantId) return !other?.drawPosition && paired?.matchUpStatus === TO_BE_PLAYED;
  return (
    !!other.drawPosition &&
    (paired?.matchUpStatus === BYE ||
      (!!paired?.winningSide && (paired.matchUpStatus === COMPLETED || SINGLE_EXITS.has(paired.matchUpStatus))))
  );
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
