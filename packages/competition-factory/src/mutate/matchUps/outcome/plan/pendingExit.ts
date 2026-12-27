import { feederReceiptKey, recordedExitReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { buildCarriedExitProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { noScoreSubmitted, omitExitScore } from '../noScoreSubmitted';
import { CLEAR_SCORE, indexed } from './planShared';

// constants and types
import { TO_BE_PLAYED, WALKOVER, DEFAULTED } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/** With no award the exit waits on this match. The next entrant reopens it. */
export function unawardedExit({ request, route, view, write, direction }: PlanArgs): boolean {
  const { existing, participants } = view;
  if (view.isTeam || view.line || participants.count !== 1) return false;
  if (route === CLEAR_SCORE) {
    // With no award, a locally entered exit has sent nobody along either link.
    // A receipt from another match still needs its feeder.
    return (
      !existing.winningSide &&
      !view.activeDownstream &&
      !direction &&
      (existing.matchUpStatus === WALKOVER || existing.matchUpStatus === DEFAULTED) &&
      write?.matchUpStatus === TO_BE_PLAYED &&
      !write.winningSide &&
      noScoreSubmitted(existing.score) &&
      noScoreSubmitted(request.score) &&
      isRecordedHere(indexed(view, request.matchUpId))
    );
  }
  if (route !== 'winner') return false;
  if (
    existing.matchUpStatus !== TO_BE_PLAYED ||
    existing.winningSide ||
    existing.hasSideExitProvenance ||
    existing.carriedExit
  )
    return false;
  if (!write || direction || request.flags.propagatingExit || request.winningSide || write.winningSide) return false;
  if (existing.score || !noScoreSubmitted(request.score)) return false;
  const status = write.matchUpStatus;
  return (
    request.matchUpStatus === status &&
    (status === WALKOVER || (status === DEFAULTED && !view.draw.defaultProcessCodes))
  );
}

// Two losers can feed the same dual. Only the team already there can own the exit.
// The order of matches in the structural index does not identify its feeder.
function dualReceiptKey(matches: HydratedMatchUp[], id: string, side: number, team: string) {
  const feeders = matches.filter((m) => m.loserMatchUpId === id);
  if (feeders.length < 2) return recordedExitReceiptKey(matches, id, side);
  const delivered = feeders.filter(
    (m) => m.winningSide && m.sides?.some((s) => s.sideNumber !== m.winningSide && s.participantId === team),
  );
  const source = delivered.length === 1 ? delivered[0] : undefined;
  return source?.structureId ? feederReceiptKey('loser', source.structureId, source.matchUpId) : undefined;
}

/**
 * A director's WALKOVER or DEFAULTED awarded to a side nobody holds yet, on a matchUp still to be played: the exit
 * waits there. The matchUp takes the status with no winner, and the exiting side's receipt names the matchUp as its own
 * source. Nobody is directed and nothing beyond the matchUp changes; the arrival on the empty side resolves it.
 */
export function pendingExitOps(args: PlanArgs, drawDefinition: DrawDefinition): OutcomeOp[] | undefined {
  const { request, view } = args;
  const { matchUpId, matchUpStatus, winningSide } = request;
  const structureId = view.targets.source.structureId;
  const { existing } = view;
  if (!matchUpId || !matchUpStatus || !winningSide || !structureId || !view.inContextDrawMatchUps) return undefined;
  // The award belongs to the dual. A line can only contribute to its tally.
  if (view.line) return undefined;
  if (
    view.isTeam &&
    (existing.score ||
      !noScoreSubmitted(request.score) ||
      request.flags.enableAutoCalc ||
      request.flags.disableAutoCalc)
  )
    return undefined;
  const match = indexed(view, matchUpId);
  if (!match) return;
  const pending =
    !view.isTeam &&
    (existing.matchUpStatus === WALKOVER || existing.matchUpStatus === DEFAULTED) &&
    isRecordedHere(match) &&
    !existing.scoreHasValue;
  if (!pending && (existing.matchUpStatus !== TO_BE_PLAYED || existing.hasSideExitProvenance)) return undefined;
  if (existing.winningSide || existing.carriedExit) return undefined;
  // A submitted default score belongs to this match whether or not the loser carries the exit onward.
  if (matchUpStatus === WALKOVER && request.score?.sets?.length) return undefined;
  const omitScore = omitExitScore(existing.score, request);
  const reset = matchUpStatus === WALKOVER && !omitScore;
  const exitingSideNumber = 3 - winningSide;
  // the exit waits only where the old writer makes it wait: the awarded seat holds nobody and no qualifier placeholder
  // (an exit awarded to a seat held for a qualifier keeps its winner), and the exiting side holds a participant
  const sides = match.sides ?? [];
  const awarded = sides.find((side) => side?.sideNumber === winningSide);
  const exiting = sides.find((side) => side?.sideNumber === exitingSideNumber);
  if (awarded?.participantId || awarded?.qualifier || awarded?.bye || !exiting?.participantId) return undefined;
  const entry = buildCarriedExitProvenance({
    previousMatchUpStatus: matchUpStatus,
    sourceMatchUpId: matchUpId,
    exitingSideNumber,
    matchUpStatus,
  })?.[exitingSideNumber as 1 | 2];
  if (!entry) return undefined;
  const key = view.isTeam
    ? dualReceiptKey(view.inContextDrawMatchUps, matchUpId, exitingSideNumber, exiting.participantId)
    : recordedExitReceiptKey(view.inContextDrawMatchUps, matchUpId, exitingSideNumber);
  if (!key) return undefined;
  if (pending && view.retainedReceiptKey?.(match, exitingSideNumber) !== key) return undefined;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      ...(pending ? { retainedExitPlanned: true } : {}),
      ...(request.statusReasons && !view.isTeam ? { statusReasons: request.statusReasons } : {}),
      ...(view.dualSides ? { ensuredSides: view.dualSides } : {}),
      ...(omitScore ? { omitUndefinedResultKeys: 'keepScore' as const } : {}),
      ...(reset ? { resetsScore: true as const } : {}),
      ...(!reset && !omitScore && request.score ? { score: request.score } : {}),
      ...(request.matchUpFormat ? { matchUpFormat: request.matchUpFormat } : {}),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    { op: 'mergeSideExitProvenance', matchUpId, provenance: { [key]: entry } },
    { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
  ];
}
