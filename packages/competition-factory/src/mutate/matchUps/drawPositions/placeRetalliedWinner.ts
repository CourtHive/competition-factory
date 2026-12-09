import { rereadTargets } from '@Mutate/drawDefinitions/matchUpGovernor/rereadTargets';
import { withdrawDirectedPositions, type RemoveDirectedParticipantsArgs } from './removeDirectedParticipants';
import { directScoredParticipants, type DirectParticipantsArgs } from './directParticipants';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { MISSING_MATCHUP_ID } from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

/** A line entered without a winner may still decide its dual on the other lines. */
export function placeRetalliedWinner(
  params: RemoveDirectedParticipantsArgs & Omit<DirectParticipantsArgs, 'targetData'>,
  winningSide: number | undefined,
  previousDirectionWithdrawn = false,
): ResultType {
  const priorWinner = params.targetData?.matchUp?.winningSide;
  if (params.winningSide || !winningSide || priorWinner === winningSide || isAdHoc(params)) return SUCCESS;
  const targets = params.targetData?.targetMatchUps;
  if (!targets?.winnerMatchUp && !targets?.loserMatchUp && !targets?.byeMatchUp) return SUCCESS;
  if (priorWinner && !previousDirectionWithdrawn) {
    // only a line's dual is retallied to a winner, and a line is read hydrated with its dual's id
    if (!params.matchUpTieId) return { error: MISSING_MATCHUP_ID };
    const withdrawn = withdrawDirectedPositions({ ...params, matchUpId: params.matchUpTieId });
    if (withdrawn.error) return withdrawn;
  }
  rereadTargets(params);
  // targets were found above, so the dual they are read from is in hand; a reread replaces both or leaves them
  const targetData = params.targetData!;
  return directScoredParticipants(
    { ...params, targetData, projectedWinningSide: winningSide, winningSide },
    targetData.matchUp!.drawPositions,
    undefined,
    'placeRetalliedWinner',
  );
}
