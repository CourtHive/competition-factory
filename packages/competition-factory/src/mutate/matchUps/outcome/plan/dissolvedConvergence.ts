import { bareResultRequest, CLEAR_SCORE, indexed, isSettleWrite } from './planShared';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { unwoundOps, unwoundPath } from './unwindPath';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import { TO_BE_PLAYED, WALKOVER, DEFAULTED } from '@Constants/matchUpStatusConstants';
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

/** A pending exit replaced in the same call keeps its first score time. Reopen it for
 * planning only. The position withdrawal and the old receipt's removal still run. */
export function publishedRemoval(view: PlanArgs['view'], removal: OutcomeOp[], entered: OutcomeOp[]): OutcomeOp[] {
  return removal.filter((op) => {
    if (op.op !== 'setMatchUpResult' || op.matchUpStatus !== TO_BE_PLAYED) return true;
    const prior = indexed(view, op.matchUpId);
    if (!prior || prior.winningSide || (prior.matchUpStatus !== WALKOVER && prior.matchUpStatus !== DEFAULTED))
      return true;
    return !entered.some(
      (entry) =>
        entry.op === 'setMatchUpResult' &&
        entry.matchUpId === op.matchUpId &&
        (entry.matchUpStatus === WALKOVER || entry.matchUpStatus === DEFAULTED),
    );
  });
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
