import { definedAttributes } from '@Tools/definedAttributes';

// constants and types
import { INVALID_VALUES, MISSING_STRUCTURE_ID } from '@Constants/errorConditionConstants';
import { LinkTypeUnion, PendingQualifyingDrawLink } from '@Types/tournamentTypes';
import { DRAW, POSITION, WINNER } from '@Constants/drawDefinitionConstants';

type GenerateQualifyingLinkArgs = {
  qualifyingPositions?: number;
  targetEntryRound?: number;
  // a qualifying structure that was not generated has no source: refused below as MISSING_STRUCTURE_ID
  sourceRoundNumber?: number;
  finishingPositions?: number[];
  sourceStructureId?: string;
  targetStructureId: string;
  linkType?: LinkTypeUnion;
};
export function generateQualifyingLink({
  qualifyingPositions,
  targetEntryRound = 1,
  finishingPositions,
  sourceRoundNumber,
  sourceStructureId,
  targetStructureId,
  linkType = WINNER,
}: GenerateQualifyingLinkArgs) {
  if (!sourceStructureId || !targetStructureId) return { error: MISSING_STRUCTURE_ID };

  const link = definedAttributes({
    linkType,
    source: {
      roundNumber: sourceRoundNumber,
      structureId: sourceStructureId,
      qualifyingPositions,
      finishingPositions,
    },
    target: {
      feedProfile: DRAW, // positions are not automatically placed
      roundNumber: targetEntryRound,
      structureId: targetStructureId,
    },
  });

  return { link };
}

export function pendingQualifyingLink(
  sourceStructureId: string,
  targetStructureId: string,
  qualifyingPositions = 0,
): { link: PendingQualifyingDrawLink; error?: never } | { error: typeof INVALID_VALUES; link?: never } {
  if (!Number.isSafeInteger(qualifyingPositions) || qualifyingPositions < 0) return { error: INVALID_VALUES };
  return {
    link: {
      linkType: POSITION,
      source: { structureId: sourceStructureId, qualifyingPositions, roundNumber: 0 },
      target: { structureId: targetStructureId, roundNumber: 1, feedProfile: DRAW },
    },
  };
}
