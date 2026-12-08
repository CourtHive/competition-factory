import { getSiblingPositionedIds, structureRoundTarget } from '@Helpers/entries/qualifyingSiblings';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getQualifiersCount } from '@Query/drawDefinition/getQualifiersCount';
import { getStageEntries } from '@Query/drawDefinition/stageGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { getParticipantId } from '@Functions/global/extractors';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import { DIRECT_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { ResultType } from '@Types/factoryTypes';
import {
  INSUFFICIENT_DRAW_POSITIONS,
  INVALID_PARTICIPANT_IDS,
  INVALID_VALUES,
  PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

type ChosenParticipantsArgs = {
  provisionalPositioning?: boolean;
  drawDefinition: DrawDefinition;
  placementGroup?: number;
  participantIds?: unknown;
  structureId: string;
};

const stack = 'automatedPositioning';

/** A structure's entries as positioning reads them: its stage, its sequence and, for QUALIFYING, its MAIN round. */
function structureEntries({ drawDefinition, structure, ...params }: ChosenParticipantsArgs & { structure: Structure }) {
  return getStageEntries({
    roundTarget: structure.stage === QUALIFYING ? structureRoundTarget(structure) : undefined,
    provisionalPositioning: params.provisionalPositioning,
    entryStatuses: DIRECT_ENTRY_STATUSES,
    placementGroup: params.placementGroup,
    stageSequence: structure.stageSequence,
    structureId: structure.structureId,
    stage: structure.stage,
    drawDefinition,
  });
}

/**
 * The refusals of positioning a chosen set of participants (`participantIds`) in a structure, asked without writing:
 * the set must be a non-empty list of distinct participants of the structure's unplaced candidates, none positioned
 * in a parallel qualifying structure, and no more than the structure's open positions.
 */
export function chosenParticipantsRefusal(params: ChosenParticipantsArgs): ResultType | undefined {
  const { drawDefinition, participantIds, structureId } = params;
  const refuse = (error: ResultType['error'], context: Record<string, unknown>) =>
    decorateResult({ result: { error }, context, stack });

  if (!Array.isArray(participantIds) || !participantIds.length || participantIds.some((id) => typeof id !== 'string'))
    return refuse(INVALID_VALUES, { participantIds });
  const chosen: string[] = participantIds;

  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return refuse(STRUCTURE_NOT_FOUND, { structureId });

  const repeated = chosen.filter((participantId, index) => chosen.indexOf(participantId) !== index);
  if (repeated.length) return refuse(INVALID_PARTICIPANT_IDS, { participantIds: repeated });

  const inSibling = getSiblingPositionedIds({ drawDefinition, structureId });
  const elsewhere = chosen.filter((participantId) => inSibling.has(participantId));
  if (elsewhere.length) return refuse(PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE, { participantIds: elsewhere });

  const { positionAssignments = [] } = getPositionAssignments({ drawDefinition, structure });
  const placed = new Set(positionAssignments.map(getParticipantId).filter(Boolean));
  const candidates = new Set(
    structureEntries({ ...params, structure })
      .map(getParticipantId)
      .filter((participantId) => !placed.has(participantId)),
  );
  const invalid = chosen.filter((participantId) => !candidates.has(participantId));
  if (invalid.length) return refuse(INVALID_PARTICIPANT_IDS, { participantIds: invalid });

  // the positions open to entries: the empty ones, less those the structure's own inbound qualifiers still take
  const empty = positionAssignments.filter(({ participantId, bye, qualifier }) => !participantId && !bye && !qualifier);
  const { qualifiersCount = 0 } = getQualifiersCount({
    provisionalPositioning: params.provisionalPositioning,
    stageSequence: structure.stageSequence,
    stage: structure.stage,
    drawDefinition,
    structureId,
  });
  const reserved = positionAssignments.filter(({ qualifier }) => qualifier).length;
  const drawPositionsCount = Math.max(0, empty.length - Math.max(0, qualifiersCount - reserved));
  if (chosen.length > drawPositionsCount)
    return refuse(INSUFFICIENT_DRAW_POSITIONS, { participantsCount: chosen.length, drawPositionsCount, structureId });

  return undefined;
}

/**
 * Hides from `drawDefinition` the entries of a structure's stage that are neither chosen nor already positioned in
 * it, so that everything positioning reads (seeding, BYEs, the unseeded) sees the chosen set as the structure's
 * entries. Returns the function that puts the draw's entries back: call it in a `finally`.
 */
export function narrowEntriesToChosen({
  drawDefinition,
  participantIds,
  structureId,
}: {
  drawDefinition: DrawDefinition;
  participantIds: string[];
  structureId: string;
}): () => void {
  const { structure } = findStructure({ drawDefinition, structureId });
  const entries = drawDefinition.entries;
  if (!structure || !entries) return () => undefined;
  const { positionAssignments = [] } = getPositionAssignments({ drawDefinition, structure });
  const kept = new Set([...participantIds, ...positionAssignments.map(getParticipantId).filter(Boolean)]);
  drawDefinition.entries = entries.filter(
    (entry) => entry.entryStage !== structure.stage || kept.has(entry.participantId),
  );
  return () => {
    drawDefinition.entries = entries;
  };
}
