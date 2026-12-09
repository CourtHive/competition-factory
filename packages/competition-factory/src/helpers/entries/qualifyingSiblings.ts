import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';

// constants and types
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { ROUND_TARGET } from '@Constants/extensionConstants';

/** The MAIN round a qualifying structure feeds: an absent `roundTarget` is round 1. */
export function structureRoundTarget(structure?: Structure): number {
  return firstClassOrExtension({ element: structure, attribute: 'roundTarget', name: ROUND_TARGET }) ?? 1;
}

/** The top-level structure holding `structureId`: a round robin group is read through its container. */
function topLevelStructure(drawDefinition: DrawDefinition, structureId?: string): Structure | undefined {
  if (!structureId) return undefined;
  return drawDefinition.structures?.find(
    (structure) =>
      structure.structureId === structureId ||
      structuresOf(structure)?.some((member) => member.structureId === structureId),
  );
}

/**
 * The other QUALIFYING structures of the draw that share a structure's stageSequence and the MAIN round it feeds:
 * parallel qualifying structures, which share one qualifying pool. Empty for a structure that is not QUALIFYING, or
 * that is the only one feeding its round.
 */
export function getQualifyingSiblings({
  drawDefinition,
  structureId,
}: {
  drawDefinition?: DrawDefinition;
  structureId?: string;
}): Structure[] {
  if (!drawDefinition) return [];
  const structure = topLevelStructure(drawDefinition, structureId);
  if (structure?.stage !== QUALIFYING) return [];
  const stageSequence = structure.stageSequence ?? 1;
  const roundTarget = structureRoundTarget(structure);
  return (drawDefinition.structures ?? []).filter(
    (sibling) =>
      sibling.structureId !== structure.structureId &&
      sibling.stage === QUALIFYING &&
      (sibling.stageSequence ?? 1) === stageSequence &&
      structureRoundTarget(sibling) === roundTarget,
  );
}

/** The participants positioned in a structure, its round robin groups included. */
export function positionedParticipantIds(structure: Structure): string[] {
  return [structure, ...(structuresOf(structure) ?? [])]
    .flatMap((member) => positionAssignmentsOf(member) ?? [])
    .map(({ participantId }) => participantId)
    .filter((participantId): participantId is string => !!participantId);
}

/**
 * The participants a parallel qualifying structure may not take: those positioned in any of its siblings. A
 * structure's share of the shared pool is who is positioned in it; nothing else records it.
 */
export function getSiblingPositionedIds(params: {
  drawDefinition?: DrawDefinition;
  structureId?: string;
}): Set<string> {
  return new Set(getQualifyingSiblings(params).flatMap(positionedParticipantIds));
}
