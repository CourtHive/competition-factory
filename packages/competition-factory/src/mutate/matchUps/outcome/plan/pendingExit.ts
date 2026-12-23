import { buildCarriedExitProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { recordedExitReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { noScoreSubmitted } from '../noScoreSubmitted';

// constants and types
import { TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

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
  if (view.isTeam || view.line) return undefined;
  if (existing.matchUpStatus !== TO_BE_PLAYED || existing.winningSide) return undefined;
  if (existing.hasSideExitProvenance || existing.carriedExit) return undefined;
  // A submitted default score belongs to this match whether or not the loser carries the exit onward.
  if (matchUpStatus === WALKOVER && request.score?.sets?.length) return undefined;
  const submitted = !!request.score && (!noScoreSubmitted(request.score) || !noScoreSubmitted(existing.score));
  const reset = matchUpStatus === WALKOVER && (!!existing.score || submitted);
  const exitingSideNumber = 3 - winningSide;
  // the exit waits only where the old writer makes it wait: the awarded seat holds nobody and no qualifier placeholder
  // (an exit awarded to a seat held for a qualifier keeps its winner), and the exiting side holds a participant
  const sides = view.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId)?.sides ?? [];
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
  const key = recordedExitReceiptKey(view.inContextDrawMatchUps, matchUpId, exitingSideNumber);
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      ...(!submitted && !existing.score ? { omitUndefinedResultKeys: true as const } : {}),
      ...(reset ? { resetsScore: true as const } : {}),
      ...(matchUpStatus !== WALKOVER && submitted ? { score: request.score } : {}),
      ...(request.matchUpFormat ? { matchUpFormat: request.matchUpFormat } : {}),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    { op: 'mergeSideExitProvenance', matchUpId, provenance: { [key]: entry } },
    { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
  ];
}
