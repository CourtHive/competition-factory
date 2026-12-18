import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { decorateResult } from '@Functions/global/decorateResult';

// constants and types
import { INVALID_MATCHUP, MISSING_ROUND_NUMBER } from '@Constants/errorConditionConstants';
import { ROUND_OUTCOME } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';

/**
 * A positioned matchUp needs a round number for its targets. A third draw position invalidates the
 * entire round index in getRoundMatchUps, even when the loser being placed belongs to another round.
 * Refuse either saved defect before the first write. Results-only matchUps move nobody.
 */
export function roundOutcomeRefusal(drawDefinition?: DrawDefinition): ResultType | undefined {
  for (const structure of drawDefinition?.structures ?? []) {
    if (structure?.finishingPosition !== ROUND_OUTCOME) continue;
    const missingRound: string[] = [];
    const overfull: string[] = [];
    for (const matchUp of matchUpsOf(structure) ?? []) {
      if (!Array.isArray(matchUp?.drawPositions)) continue;
      if (typeof matchUp.roundNumber !== 'number') missingRound.push(matchUp.matchUpId);
      if (matchUp.drawPositions.length > 2) overfull.push(matchUp.matchUpId);
    }
    if (!missingRound.length && !overfull.length) continue;
    const matchUpIds = missingRound.length ? missingRound : overfull;
    return decorateResult({
      result: { error: missingRound.length ? MISSING_ROUND_NUMBER : INVALID_MATCHUP },
      context: { structureId: structure.structureId, matchUpIds },
      stack: 'setMatchUpStatus',
    });
  }
  return undefined;
}
