import { bareResultRequest, CLEAR_SCORE, indexed, isSettleWrite } from './planShared';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { unwoundOps, unwoundPath } from './unwindPath';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import { TO_BE_PLAYED, WALKOVER, DEFAULTED, BYE } from '@Constants/matchUpStatusConstants';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/**
 * A double exit given a winner, where its produced exit had met another double exit's and made a double exit of their
 * next matchUp. The unwind leaves the other exit waiting there, and the winner is awarded it as they arrive, as a first
 * result's winner is. So the call is the unwind, then the result as a first entry on the draw the unwind leaves.
 *
 * Returns that draw read again, the unwind's ops, the matchUp written undecided (read for the entry, never written), and
 * the writes v1 makes after the entry. The same projection serves a replacement exit when the full
 * withdrawal returns a carrier to the loser's seat. Its old award must be gone before the new direction is read.
 */
export function dissolvedConvergence(args: PlanArgs) {
  const { view, request, route, drawDefinition, rebuild, write } = args;
  if (route !== 'winner' || !write?.winningSide || !request.matchUpId || !rebuild) return undefined;
  if (!isDoubleExit(view.existing.matchUpStatus)) return undefined;
  const levels = unwoundPath(view, request.matchUpId, drawDefinition);
  const dissolved =
    levels?.some(({ rederived }) => rederived) && !indexed(view, levels[levels.length - 1].matchUpId)?.winnerMatchUpId;
  // The full clear can also bring a relayed exit back to its home. The replacement must
  // direct the loser on the draw with the old award and its onward placements gone.
  if (!dissolved && !replacesAward(args)) return undefined;
  const { ops, reannounced, seatPrograms } = unwoundOps(view, request, dissolved ? route : CLEAR_SCORE, drawDefinition);
  if (!dissolved && !seatPrograms.length) return undefined;
  const released: OutcomeOp[] = reannounced.filter((op) => isSettleWrite(op));
  // the call's own loser seat freed beside a BYE sends its empty position on past it. The loser now arrives on that seat
  // and goes that way themselves, so the places ahead are left open for them
  const own = new Set(seatPrograms[0]);
  const ahead = reannounced.flatMap((op) =>
    own.has(op) && op.op === 'setMatchUpDrawPositions' && op.advancesThroughBye ? [op] : [],
  );
  const opened = ahead.map((op): OutcomeOp => ({
    ...op,
    drawPositions: op.drawPositions.filter((position) => position !== view.targets.loserTargetDrawPosition),
    advancesThroughBye: undefined,
  }));
  const handled = new Set<OutcomeOp>([...released, ...ahead]);

  const undecided: OutcomeOp = { op: 'setMatchUpResult', matchUpId: request.matchUpId, matchUpStatus: TO_BE_PLAYED };
  const removal = [...ops, ...released, ...opened];
  const after = rebuild([...removal, undecided], route);
  return (
    after && { after, removal, undecided, fresh: !dissolved, deferred: reannounced.filter((op) => !handled.has(op)) }
  );
}

/**
 * The entry's ops and what the unwind writes after them. v1's settle pass writes each dissolved convergence again as it
 * stands. One the entry awarded is left to the award: the winner may have changed sides as they were seated.
 */
export function enteredPastConvergence(entered: OutcomeOp[], deferred: OutcomeOp[]): OutcomeOp[] {
  const dissolved = new Set(deferred.flatMap((op) => (op.op === 'setMatchUpResult' ? [op.matchUpId] : [])));
  const written = new Set(entered.flatMap((op) => ('matchUpId' in op ? [op.matchUpId] : [])));
  return [
    ...entered.map((op): OutcomeOp =>
      op.op === 'setMatchUpResult' && dissolved.has(op.matchUpId) ? { ...op, retainedExitPlanned: true } : op,
    ),
    ...deferred.filter((op) => op.op !== 'setMatchUpResult' || !written.has(op.matchUpId)),
  ];
}

function replacesAward(args: PlanArgs): boolean {
  const { request, view } = args;
  // A propagated BYE can leave a second award or an unstamped exit on the loser's
  // path. Clearing it and entering a new result are then different operations.
  if (
    view.draw.propagatesByeOnDoubleExit ||
    view.isTeam ||
    view.line ||
    view.group ||
    !bareResultRequest({ ...request, score: undefined }) ||
    !request.flags.propagateExitStatus
  )
    return false;
  if (request.score && (request.score.scoreStringSide1 || request.score.scoreStringSide2 || request.score.sets?.length))
    return false;
  if (request.matchUpStatus !== WALKOVER && request.matchUpStatus !== DEFAULTED) return false;
  if (!view.targets.loserLink || !view.targets.loserMatchUpId || !canRedirectWinner(args)) return false;
  const award = indexed(view, view.targets.winnerMatchUpId);
  return !!award?.winningSide && (award.matchUpStatus === WALKOVER || award.matchUpStatus === DEFAULTED);
}

/** A pending exit replaced in the same call keeps its first score time.
 * So does an award to the same opponent when only the carrier changes.
 * Reopen it for planning only. The position and receipt operations still run. */
export function publishedRemoval(
  view: PlanArgs['view'],
  removal: OutcomeOp[],
  entered: OutcomeOp[],
  { continuingReceiver, sameWinner }: { continuingReceiver?: string; sameWinner?: boolean } = {},
): OutcomeOp[] {
  const published = removal.filter((op) => {
    if (op.op !== 'setMatchUpResult' || op.matchUpStatus !== TO_BE_PLAYED) return true;
    const prior = indexed(view, op.matchUpId);
    if (!prior || (prior.matchUpStatus !== WALKOVER && prior.matchUpStatus !== DEFAULTED)) return true;
    // A reason travels back with the player. The old receiver must let it
    // go even if a newly produced exit leaves the same label here.
    if (!view.isTeam && !view.line && prior.sideStatusCodes && op.withdrawsCarry) return true;
    // A correction keeping both players can change the exit label through
    // a BYE without changing who won the award or when it was earned.
    if (prior.winningSide && !sameWinner && op.matchUpId !== continuingReceiver) return true;
    return !entered.some(
      (entry) =>
        entry.op === 'setMatchUpResult' &&
        entry.matchUpId === op.matchUpId &&
        (!prior.winningSide || prior.winningSide === entry.winningSide) &&
        (entry.matchUpStatus === WALKOVER || entry.matchUpStatus === DEFAULTED),
    );
  });
  // Replacing a double exit can send the same award to the same
  // seat. Withdraw the old receipt without restarting the score clock.
  if (view.isTeam || view.line || view.draw.propagatesByeOnDoubleExit || !isDoubleExit(view.existing.matchUpStatus))
    return published;
  const feed = indexed(view, view.targets.loserMatchUpId);
  if (!feed?.sides?.some((side) => side.bye)) return published;
  const writes = [...removal, ...entered];
  return published.map((op) => {
    if (op.op !== 'setMatchUpResult' || !op.withdrawsCarry || op.matchUpStatus !== TO_BE_PLAYED) return op;
    const { matchUpId } = op;
    const prior = indexed(view, matchUpId);
    if (!prior?.winningSide || (prior.matchUpStatus !== WALKOVER && prior.matchUpStatus !== DEFAULTED)) return op;
    // The first award time also survives a relabel through the same BYE.
    const throughBye = feed.matchUpStatus === BYE && feed.winnerMatchUpId === matchUpId;
    if (!feed.hasFedDrawPosition && !throughBye) return op;
    const same = entered.some(
      (entry) =>
        entry.op === 'setMatchUpResult' &&
        entry.matchUpId === matchUpId &&
        (entry.matchUpStatus === prior.matchUpStatus ||
          (throughBye && (entry.matchUpStatus === WALKOVER || entry.matchUpStatus === DEFAULTED))) &&
        entry.winningSide === prior.winningSide,
    );
    if (!same || prior.structureId !== feed.structureId) return op;
    const winner = prior.sides?.find((side) => side.sideNumber === prior.winningSide);
    if (
      !winner?.participantId ||
      writes.some(
        (write) =>
          (write.op === 'setMatchUpDrawPositions' &&
            write.matchUpId === matchUpId &&
            (!throughBye || JSON.stringify(write.drawPositions) !== JSON.stringify(prior.drawPositions))) ||
          (write.op === 'clearPosition' &&
            write.participantId === winner.participantId &&
            write.structureId === prior.structureId),
      )
    )
      return op;
    return { op: 'setSideExitProvenance', matchUpId };
  });
}

/** The winner already held the same award opposite this feeder. The new
 * single exit replaces the feeder's double-exit receipt at the same seat. */
function continuingAward({ view, request }: PlanArgs, removal: OutcomeOp[], entered: OutcomeOp[]) {
  const matchUpId = view.targets.loserMatchUpId;
  const prior = indexed(view, matchUpId);
  if (!prior?.winningSide || !matchUpId || !request.matchUpId) return;
  if (prior.matchUpStatus !== WALKOVER && prior.matchUpStatus !== DEFAULTED) return;
  const side = 3 - prior.winningSide;
  const origin = prior.sideExitProvenance?.[side];
  if (origin?.sourceMatchUpId !== request.matchUpId || !isDoubleExit(origin.previousMatchUpStatus)) return;
  if (Object.keys(prior.sideExitProvenance ?? {}).length !== 1) return;
  const key = view.retainedReceiptKey?.(prior, side);
  if (!key || !prior.sides?.some((s) => s.sideNumber === prior.winningSide && s.participantId)) return;

  // Only collapse this exact reset and re-entry. A position change or any
  // further write at the receiver needs the full program.
  const atReceiver = (op: OutcomeOp) => 'matchUpId' in op && op.matchUpId === matchUpId;
  const [reset, clear, furtherRemoval] = removal.filter(atReceiver);
  if (furtherRemoval || reset?.op !== 'setMatchUpResult' || reset.matchUpStatus !== TO_BE_PLAYED) return;
  if (clear?.op !== 'setSideExitProvenance' || clear.provenance) return;
  const [result, receipt, furtherEntry] = entered.filter(atReceiver);
  if (furtherEntry || result?.op !== 'setMatchUpResult' || result.winningSide !== prior.winningSide) return;
  if (result.matchUpStatus !== WALKOVER && result.matchUpStatus !== DEFAULTED) return;
  if (receipt?.op !== 'mergeSideExitProvenance' || receipt.provenance[key]?.sourceMatchUpId !== request.matchUpId)
    return;
  return { reset, clear, result, receipt, quiet: result.matchUpStatus === prior.matchUpStatus };
}

/** The temporary opening is for the rebuilt view only. A relabel still
 * writes the new result. An unchanged award needs only a receipt update,
 * which announces the match because its stored receipt changed. */
export function publishedReentry(args: PlanArgs, removal: OutcomeOp[], entered: OutcomeOp[]): OutcomeOp[] {
  const before = publishedRemoval(args.view, removal, entered);
  const kept = continuingAward(args, removal, entered);
  if (!kept) return [...before, ...entered];
  const withoutReset = before.filter((op) => op !== kept.reset && op !== kept.clear);
  if (!kept.quiet) return [...withoutReset, ...entered];
  return [...withoutReset, ...entered.filter((op) => op !== kept.result)];
}

/** An open target does not exclude a second assignment elsewhere in the receiving draw. */
export function canRedirectWinner({ view, write, drawDefinition }: PlanArgs): boolean {
  const structureId = view.targets.loserStructureId;
  const loserId = write?.winningSide && view.targets.sideParticipantIds[(3 - write.winningSide) as 1 | 2];
  if (!structureId || !loserId || !drawDefinition) return false;
  const { positionAssignments, error } = getPositionAssignments({ drawDefinition, structureId });
  if (error || positionAssignments.some((p) => p.participantId === loserId)) return false;

  // The withdrawal stamps each remaining round. A missing link in a saved draw can
  // truncate the path, even when the last match we can see is still open.
  const levels = view.targets.unwindLoserSeats;
  const last = levels && indexed(view, levels.at(-1)?.matchUpId);
  const lastRound = last?.roundNumber;
  return (
    !!lastRound &&
    last.structureId === view.targets.source.structureId &&
    !view.inContextDrawMatchUps?.some(
      (m) => m.structureId === last.structureId && (!m.roundNumber || m.roundNumber > lastRound),
    )
  );
}
