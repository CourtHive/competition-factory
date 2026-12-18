import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { decorateResult } from '@Functions/global/decorateResult';

// constants and types
import { MISSING_ROUND_NUMBER } from '@Constants/errorConditionConstants';
import { ROUND_OUTCOME } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';

/**
 * An outcome's cascade finds each matchUp's targets by its round: the next round's matchUp, and the round's links.
 * In a ROUND_OUTCOME structure a positioned matchUp (one holding drawPositions) without a roundNumber has no targets
 * to find, and the cascade met it only after the outcome had been written (a hand-edited record; nothing the factory
 * writes lacks one). The draw is checked before the first write, so such a record is refused with nothing changed. A
 * results-only structure (matchUps with sides and results, no drawPositions) moves nobody, and is not refused.
 */
export function missingRoundNumberRefusal(drawDefinition?: DrawDefinition): ResultType | undefined {
  for (const structure of drawDefinition?.structures ?? []) {
    if (structure?.finishingPosition !== ROUND_OUTCOME) continue;
    const matchUpIds = (matchUpsOf(structure) ?? [])
      .filter((matchUp) => matchUp && Array.isArray(matchUp.drawPositions) && typeof matchUp.roundNumber !== 'number')
      .map((matchUp) => matchUp.matchUpId);
    if (matchUpIds.length)
      return decorateResult({
        result: { error: MISSING_ROUND_NUMBER },
        context: { structureId: structure.structureId, matchUpIds },
        stack: 'setMatchUpStatus',
      });
  }
  return undefined;
}
