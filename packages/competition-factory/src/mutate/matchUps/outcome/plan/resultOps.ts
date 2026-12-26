import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { blankScore } from '@Mutate/matchUps/outcome/plan/planShared';

// constants and types
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpWrite, OutcomeRequest, OutcomeView } from '../types';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';
import type { OutcomeOp } from '../ops';

/**
 * The call's own result on its matchUp: the score as v1 stores it, the auto-calc stamp a dual's call writes,
 * and the result op with the notes v1 adds inside `modifyMatchUpScore`.
 */

/**
 * A reset projects an empty score into the group tally. An absent input there would
 * reuse the previous games. A clear removes the score when writing the match.
 */
export function writtenScore(request: OutcomeRequest, write: MatchUpWrite): Score | undefined {
  if (write.omitsScore) return undefined;
  return write.resetsScore ? blankScore() : (request.score as Score | undefined);
}

/** the call's own result on its matchUp, and the matchUp's stamp */
/**
 * a dual's own call that disables auto-calc writes `disableAutoCalc` on the dual, one that enables it removes it
 * (`handleTeamAutoCalc`, through `setFirstClassOrExtension`); enabling also projects the dual's winner and score from its
 * lines, which the route and the write read (`dualProjection`)
 */
export function autoCalcWrite(request: OutcomeRequest, view: OutcomeView): true | null | undefined {
  if (!view.isTeam) return undefined;
  if (request.flags.disableAutoCalc) return true;
  return request.flags.enableAutoCalc ? null : undefined;
}

export function resultOps(
  request: OutcomeRequest,
  write: MatchUpWrite,
  matchUpId: string,
  ensuredSides?: unknown[],
  disableAutoCalc?: true | null,
  returnsQualifierRemoved?: true,
): OutcomeOp[] {
  const score = write.resetsScore && write.matchUpStatus === TO_BE_PLAYED ? undefined : writtenScore(request, write);
  return [
    {
      op: 'setMatchUpResult',
      ...(returnsQualifierRemoved ? { returnsQualifierRemoved } : {}),
      matchUpId,
      ...(matchUpId === request.matchUpId && write.matchUpStatus === TO_BE_PLAYED && isClearOutcome(request)
        ? { clearsResult: true as const }
        : {}),
      ...(write.resetsScore ? { resetsScore: true as const } : {}),
      ...(write.omitsScore ? { omitUndefinedResultKeys: 'keepScore' as const } : {}),
      ...(write.removesWinningSide ? { removesWinningSide: true as const } : {}),
      ...(ensuredSides ? { ensuredSides } : {}),
      ...(disableAutoCalc === undefined ? {} : { disableAutoCalc }),
      ...(write.dropsScore ? { initializesScore: true as const } : {}),
      matchUpStatus: write.matchUpStatus as MatchUpStatusUnion,
      ...(score ? { score } : {}),
      ...(request.matchUpFormat ? { matchUpFormat: request.matchUpFormat } : {}),
      ...(write.winningSide ? { winningSide: write.winningSide as 1 | 2 } : {}),
      // the call's own reasons land on its own matchUp, from the status and winner the op writes
      ...(request.statusReasons && matchUpId === request.matchUpId ? { statusReasons: request.statusReasons } : {}),
      // the call's notes land on its own matchUp (a deciding line's dual, planned through here too, takes none)
      ...(typeof request.carries?.notes === 'string' && matchUpId === request.matchUpId
        ? { notes: request.carries.notes }
        : {}),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
}
