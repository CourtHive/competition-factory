import { plannedWinnerReceipt } from './producedTarget';
import { holdsReasons } from '../reasons';
import { releaseWalk } from '../unwindWalk';
import { buildSideExitProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { producedConvergedOps, producedConvergedReason } from './producedConvergence';
import { SINGLE_EXITS, indexed, onwardFrom, pairedFeeder } from './planShared';
import { byeHeldProduced, byeHeldProducedOps } from './byeHeldPassage';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import type { AbstainReason, DirectionPlan, MatchUpWrite, OutcomeRequest, OutcomeView, SeatObligation } from '../types';
import { BYE, COMPLETED, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, SideExitProvenance } from '@Types/tournamentTypes';
import type { ConvergedContext } from './convergedWrite';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { PassageOrigin } from './byeHeldPassage';
import type { OutcomeOp } from '../ops';

/**
 * What a double exit produces in the next matchUp (S5, S7): pending or awarded, beside a fed seat, past a BYE-held
 * matchUp, converging past the BYE, as v1's `doubleExitAdvancement` and `advanceByeAdvancedDrawPosition` write it.
 */

/**
 * S5: a double exit entered on a matchUp holding no result, in a structure it links nothing out of, whose next matchUp
 * receives the exit it produces (`doubleExitAdvancement`: a DOUBLE_WALKOVER produces a WALKOVER, a DOUBLE_DEFAULT a
 * DEFAULTED, on the side the double exit feeds). Planned where the next matchUp is to be played and holds no result,
 * BYE, exit, codes or provenance, and links no loser on, in two shapes:
 *  - PENDING: nobody stands on the side it would be awarded to, so it is written with no winner and
 *    directs nothing, and the matchUp beside this one is still to be played, so its provenance records this side alone;
 *  - AWARDED: the winner of the matchUp beside this one stands there, so it is theirs at once and they go on into a clean
 *    next matchUp (`directWinner`), and their origin is recorded beside this one's (`buildSideExitProvenance`).
 * Beside a loser link from this matchUp or from the next, either shape is planned with the BYEs those seats take
 * (`doubleExitSeats`), outside a feed round. An award in the structure's final goes nowhere: the produced exit's write is
 * all there is. Abstained: a convergence, a BYE on the awarded side, an awarded winner with nowhere clean to go on to,
 * and a loser seat `doubleExitSeats` does not plan.
 */
export function producedReason(
  view: OutcomeView,
  request: OutcomeRequest,
  direction?: DirectionPlan,
  write?: MatchUpWrite,
  context?: ConvergedContext,
): AbstainReason | SeatObligation | undefined {
  const { existing, targets } = view;
  if (!write || !isDoubleExit(write.matchUpStatus) || request.matchUpStatus !== write.matchUpStatus) return 'exit';
  // a matchUp in progress takes the double exit as one to be played does: v1 writes over its score (a dual's tally),
  // leaving a dual's played lines as they stand (S7)
  const open = existing.matchUpStatus === TO_BE_PLAYED || existing.matchUpStatus === IN_PROGRESS;
  if (!open || existing.winningSide) return 'exit';
  if (targets.byeTarget) return 'exit';
  // a round robin group's matchUp sends nobody on (`doubleExitAdvancement` returns at once in a container): its result
  // and the group's tally are all there is
  if (view.group && !view.group.adHoc && !direction && !targets.winnerMatchUpId && !targets.loserMatchUpId)
    return undefined;
  // the exit it produces meets one standing there: the two converge, and that double exit produces on
  if (direction?.converged)
    return producedConvergedReason(view, request, write, direction, context) ? undefined : 'exit';
  // a structure's final (or the one matchUp of a one-round structure) produces nothing (`doubleExitAdvancement` finds no
  // winner target): the own loser seat's BYE where a link feeds one, and the call's own write (S6 tail, family 8). A
  // final whose winner link leads on (DOUBLE_ELIMINATION's Decider) has a winner target across it: the decider's, v1's
  if (!targets.winnerMatchUpId && !direction?.decider) return { kind: 'double-exit-seats' };
  const produced = direction?.produced;
  const target = targets.winner;
  if (!produced || direction?.decider || !target) return 'exit';
  // the next matchUp holds a BYE on the side the exit is awarded to: the exit passes it (`byeHeldProduced`)
  if (target.hasBye) return byeHeldProduced(view, produced, callOrigin(view, request, write)) ? undefined : 'exit';
  if (target.matchUpStatus !== TO_BE_PLAYED || target.holdsResult || target.hasBye || target.carriesExit) return 'exit';
  if (target.carriedStatuses.length) return 'exit';
  const entry = indexed(view, produced.matchUpId);
  if (!entry || holdsReasons(entry) || Object.keys(entry.sideExitProvenance ?? {}).length) return 'exit';
  const awarded = entry.sides?.find((side) => side.sideNumber === produced.winningSide);
  if (awarded?.bye) return 'exit';
  // loser links, from this matchUp or from the next: the seats they feed take BYEs, planned outside a feed round
  if (targets.loserLink || targets.loserMatchUpId || entry.loserMatchUpId) {
    if (entry.feedRound) return 'exit';
    return (
      pendingOrAwardedReason(view, entry, awarded) ?? {
        kind: 'double-exit-seats',
        targetMatchUpId: entry.matchUpId,
      }
    );
  }
  // a feed round: the awarded side is the fed seat, filled from another structure
  if (entry.feedRound) return fedSeatReason(view, entry, awarded);
  return pendingOrAwardedReason(view, entry, awarded);
}

const callOrigin = (view: OutcomeView, request: OutcomeRequest, write: MatchUpWrite): PassageOrigin => ({
  matchUpId: request.matchUpId as string,
  matchUpStatus: write.matchUpStatus as MatchUpStatusUnion,
  paired: pairedFeeder(view),
  loserLinked: !!view.targets.loserLink || !!view.targets.loserMatchUpId,
});

/**
 * Outside a feed round the produced exit is PENDING where nobody stands on the side it is awarded to and the feeder beside
 * this one is still to be played, or AWARDED where that feeder delivered its winner there (a played result, a single
 * exit or a BYE), who goes on into a clean next matchUp. A seat holding a position nobody has reached is not planned.
 */
function pendingOrAwardedReason(
  view: OutcomeView,
  entry: HydratedMatchUp,
  awarded?: { participantId?: string; drawPosition?: number },
): AbstainReason | undefined {
  const paired = pairedFeeder(view);
  if (!awarded?.participantId) {
    if (awarded?.drawPosition) return 'exit';
    return paired?.matchUpStatus === TO_BE_PLAYED ? undefined : 'exit';
  }
  // delivered by a played result or a single exit, or through a BYE (whose origin v1 records as the BYE)
  const delivered =
    paired?.matchUpStatus === BYE || (!!paired?.winningSide && DELIVERED_FEEDS.has(paired.matchUpStatus));
  if (!delivered) return 'exit';
  if (!awarded.drawPosition) return 'exit';
  // awarded in the structure's final: the awardee wins it and goes nowhere (`directWinner` finds no winner target), so
  // the produced exit's write is all there is. A final whose winner links out has a winner target across the link
  if (!entry.winnerMatchUpId) return undefined;
  return onwardFrom(view, entry, awarded.drawPosition) ? undefined : 'exit';
}

/** a feeder's results whose winner standing in the seat it feeds is an origin v1 records as it is (`deliveredStatus`) */
const DELIVERED_FEEDS = new Set<string | undefined>([COMPLETED, ...SINGLE_EXITS]);

/**
 * A produced exit in a FEED ROUND, beside the fed seat. Planned where that seat holds a position nobody has reached yet:
 * the exit stands pending for whoever arrives there, and v1 advances the EMPTY position into the next matchUp ahead of
 * them (a reservation for the arrival, `doubleExitAdvancement`), into a clean one only. A fed seat already filled (the
 * award and its onward direction) or holding no position is v1's.
 */
function fedSeatReason(
  view: OutcomeView,
  entry: HydratedMatchUp,
  awarded?: { participantId?: string; drawPosition?: number },
): AbstainReason | undefined {
  if (awarded?.participantId || !awarded?.drawPosition) return 'exit';
  return onwardFrom(view, entry, awarded.drawPosition) ? undefined : 'exit';
}

/**
 * The produced exit's write on the next matchUp, as v1's `doubleExitAdvancement` makes it there: the status, no winner,
 * the policy codes it keeps (`[]`), a WALKOVER's score blanked, then the side the double exit feeds given its origin
 * (`buildSideExitProvenance`, v1's own builder). Announced as the score write it is.
 */
function producedOps(
  view: OutcomeView,
  request: OutcomeRequest,
  write: MatchUpWrite,
  direction?: DirectionPlan,
  context?: ConvergedContext,
) {
  const produced = direction?.produced;
  if (!produced) return [];
  if (view.targets.winner?.hasBye) return byeHeldProducedOps(view, produced, callOrigin(view, request, write)) ?? [];
  const entry = indexed(view, produced.matchUpId);
  const awarded = entry?.sides?.find((side) => side.sideNumber === produced.winningSide);
  const paired = awarded?.participantId && !entry?.feedRound ? pairedFeeder(view) : undefined;
  // awarded at once to the paired feeder's winner standing there, or in a feed round the fed seat's empty position
  // advanced ahead of the arrival it awaits (a reservation)
  const reserving = !!entry?.feedRound && !awarded?.participantId;
  const onward =
    entry && (paired || reserving) && awarded?.drawPosition ? onwardFrom(view, entry, awarded.drawPosition) : undefined;
  const built = buildSideExitProvenance({
    sourceMatchUpStatus: write.matchUpStatus as MatchUpStatusUnion,
    sourceSideNumber: 3 - produced.winningSide,
    sourceMatchUpId: request.matchUpId,
    // the opponent standing there arrived from the feeder beside this one: its origin is recorded too
    ...(paired ? { pairedMatchUpStatus: paired.matchUpStatus, pairedMatchUpId: paired.matchUpId } : {}),
  });
  const source = indexed(view, request.matchUpId);
  const ownReceipt = plannedWinnerReceipt(view, built, entry, source, 3 - produced.winningSide);
  const provenance = plannedWinnerReceipt(view, ownReceipt, entry, paired, produced.winningSide);
  const award = producedAwardWriteOps(
    produced.matchUpId,
    produced.matchUpStatus,
    paired ? produced.winningSide : undefined,
    provenance,
    onward,
  );
  if (!source || !entry || source.structureId !== entry.structureId) return award;
  const own = entry.drawPositions?.filter((dp): dp is number => !!dp && !!source.drawPositions?.includes(dp));
  if (!own?.length) return award;
  if (!context?.drawDefinition || !entry.roundNumber || (awarded?.drawPosition && own.includes(awarded.drawPosition)))
    return undefined;
  const released = releaseWalk({
    inContextDrawMatchUps: view.inContextDrawMatchUps ?? [],
    propagatesBye: !!view.draw.propagatesByeOnDoubleExit,
    fromRoundNumber: entry.roundNumber,
    drawDefinition: context.drawDefinition,
    structureId: entry.structureId,
    drawPositions: own,
  });
  return released && [...released, ...award];
}

/** The real produced score writer and its ordinary award's forward placement. */
export function producedAwardWriteOps(
  matchUpId: string,
  matchUpStatus: MatchUpStatusUnion,
  winningSide: 1 | 2 | undefined,
  provenance: SideExitProvenance | undefined,
  onward?: { matchUpId: string; drawPositions: number[] },
): OutcomeOp[] {
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      ...(winningSide ? { winningSide } : {}),
      stampsScoredTime: false,
      ...(matchUpStatus === WALKOVER ? { resetsScore: true, score: toBePlayed.score } : {}),
    },
    ...(provenance ? [{ op: 'mergeSideExitProvenance' as const, matchUpId, provenance }] : []),
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    ...(onward
      ? [
          {
            op: 'setMatchUpDrawPositions' as const,
            matchUpId: onward.matchUpId,
            drawPositions: onward.drawPositions,
            announcesContext: false as const,
          },
          { op: 'stampUpdatedAt' as const, entity: 'matchUp' as const, id: onward.matchUpId },
        ]
      : []),
  ];
}

/** what a double exit produces in the next matchUp: an exit there, or a convergence with the one standing there */
export function producedExitOps(
  view: OutcomeView,
  request: OutcomeRequest,
  write: MatchUpWrite,
  direction?: DirectionPlan,
  context?: ConvergedContext,
): OutcomeOp[] | undefined {
  return direction?.converged
    ? producedConvergedOps(view, request, write, direction, context)
    : producedOps(view, request, write, direction, context);
}
