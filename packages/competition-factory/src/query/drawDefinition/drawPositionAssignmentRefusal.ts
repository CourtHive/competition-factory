import { getValidSeedBlocks, isValidSeedPosition, SeedBlockInfo } from '@Query/drawDefinition/seedGetter';
import { getStructureSeedAssignments } from '@Query/structure/getStructureSeedAssignments';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { getSiblingPositionedIds } from '@Helpers/drawTopology/qualifyingSiblings';
import { isStructureDrawPosition } from '@Query/structure/isStructureDrawPosition';
import { findTournamentParticipant } from '@Acquire/findTournamentParticipant';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { decorateResult } from '@Functions/global/decorateResult';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import { DrawDefinition, Event, PositionAssignment, Structure, Tournament } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';
import {
  EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT,
  INVALID_DRAW_POSITION_FOR_SEEDING,
  INVALID_DRAW_POSITION,
  PARTICIPANT_ENTRY_NOT_FOUND,
  PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE,
  MISSING_PARTICIPANT_ID,
  PARTICIPANT_NOT_FOUND,
  STRUCTURE_NOT_FOUND,
  INVALID_MATCHUP,
} from '@Constants/errorConditionConstants';

type DrawPositionAssignmentRefusalArgs = {
  /** seats the caller empties BEFORE the assignment; the participant may sit in one of them now */
  vacatedDrawPositions?: number[];
  /** the seats as the assignment will find them, when earlier steps of the caller change them */
  seats?: PositionAssignment[];
  /** the structure as the assignment will find it (its seedAssignments), when the caller changes it first */
  structure?: Structure;
  provisionalPositioning?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  isQualifierPosition?: boolean;
  participantId?: string;
  drawPosition: number;
  seedBlockInfo?: SeedBlockInfo;
  structureId: string;
  event?: Event;
};

/**
 * The refusals `assignDrawPosition` makes of a placement into an EMPTY seat — asked without writing.
 *
 * A position action that empties a seat (a BYE, or the participant a swap moves away) and THEN
 * assigns into it asks this first, so a placement that will be refused is refused before the seat is
 * emptied. The seat being assigned, and every seat in `vacatedDrawPositions`, is treated as empty:
 * that is the state the assignment will meet.
 *
 * Mirrors the guards at the top of `assignDrawPosition` (drawPositionPlacement.ts), in the same order
 * so the same input meets the same refusal; `drawPositionAssignmentRefusal.test.ts` holds the two
 * to agreement.
 */
export function drawPositionAssignmentRefusal({
  vacatedDrawPositions = [],
  seats,
  provisionalPositioning,
  isQualifierPosition,
  tournamentRecord,
  drawDefinition,
  participantId,
  seedBlockInfo,
  drawPosition,
  structureId,
  structure: structureOverride,
  event,
}: DrawPositionAssignmentRefusalArgs): ResultType | undefined {
  const stack = 'assignDrawPosition';

  if (!participantId && !isQualifierPosition)
    return decorateResult({ result: { error: MISSING_PARTICIPANT_ID }, stack });

  const found = structureOverride ? { structure: structureOverride } : findStructure({ drawDefinition, structureId });
  const structure = found.structure;
  if (!structure) return decorateResult({ result: { error: STRUCTURE_NOT_FOUND }, stack });

  // an AD_HOC or LADDER structure has no seats: a drawPosition it does not have is named as such, as the position
  // removals name it, before anything else is read
  if (isAdHoc({ structure })) {
    const error = isStructureDrawPosition({ structure, drawPosition }) ? INVALID_MATCHUP : INVALID_DRAW_POSITION;
    return decorateResult({ result: { error }, context: { drawPosition }, stack });
  }

  // a round robin group is placed through its CONTAINER (`placementStructureId`): its seats, its seeds and every
  // participant already seated are the container's, across all of its groups
  const seatStructure = ('containingStructure' in found && found.containingStructure) || structure;
  const positionAssignments =
    seats ?? structureAssignedDrawPositions({ structure: seatStructure }).positionAssignments ?? [];

  // a participant ENTERING the structure must be one of the tournament's: an unknown or deleted participantId is
  // refused, not written into a seat. One already seated here (a swap moving it, a re-assertion) is not asked again.
  const seatedHere = positionAssignments.some(
    (assignment) => participantId && assignment.participantId === participantId,
  );
  if (
    participantId &&
    tournamentRecord &&
    !seatedHere &&
    !findTournamentParticipant({ tournamentRecord, participantId }).participant
  )
    return decorateResult({ result: { error: PARTICIPANT_NOT_FOUND }, context: { participantId }, stack });

  // ...and entered in the event or the draw: a tournament participant with no entry is refused rather than seated
  // with no entry to account for them
  const hasEntry = (entries?: { participantId?: string }[]) =>
    entries?.some((entry) => entry.participantId === participantId);
  const entryLists = [event?.entries, drawDefinition.entries].filter(Boolean);
  if (
    participantId &&
    tournamentRecord &&
    !seatedHere &&
    entryLists.length &&
    !entryLists.some((entries) => hasEntry(entries))
  )
    return decorateResult({ result: { error: PARTICIPANT_ENTRY_NOT_FOUND }, context: { participantId }, stack });

  // parallel qualifying structures share one pool: a participant is positioned in one of them only
  if (
    participantId &&
    !seatedHere &&
    getSiblingPositionedIds({ drawDefinition, structureId: seatStructure.structureId }).has(participantId)
  )
    return decorateResult({
      result: { error: PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE },
      context: { participantId },
      stack,
    });

  const { seedAssignments } = getStructureSeedAssignments({
    structure: seatStructure,
    provisionalPositioning,
    drawDefinition,
  });
  const seedNumber =
    participantId && seedAssignments?.find((assignment) => assignment.participantId === participantId)?.seedNumber;
  if (seedNumber) {
    const { appliedPolicies } = getAppliedPolicies({
      tournamentRecord,
      drawDefinition,
      structure: seatStructure,
      event,
    });
    // a structure the caller has not yet written is asked for its seed blocks directly
    if (structureOverride && !seedBlockInfo)
      seedBlockInfo = getValidSeedBlocks({ appliedPolicies, drawDefinition, structure: seatStructure });
    const isValidDrawPosition = isValidSeedPosition({
      structureId: seatStructure.structureId,
      appliedPolicies,
      drawDefinition,
      seedBlockInfo,
      drawPosition,
      seedNumber,
    });
    if (!isValidDrawPosition)
      return decorateResult({ result: { error: INVALID_DRAW_POSITION_FOR_SEEDING }, context: { drawPosition }, stack });
  }

  // a seat a matchUp of the structure lists is the structure's own even where no assignment was stored for it: the
  // placement adds the assignment (`isStructureDrawPosition`). A drawPosition that is neither is refused. A group's
  // own seats are asked of the group: a drawPosition of another group is not one of its seats.
  const ownSeats =
    seatStructure === structure
      ? positionAssignments
      : (structureAssignedDrawPositions({ structure }).positionAssignments ?? []);
  const assigned = ownSeats.some((assignment) => assignment.drawPosition === drawPosition);
  if (!assigned && !isStructureDrawPosition({ structure, drawPosition }))
    return decorateResult({ result: { error: INVALID_DRAW_POSITION }, context: { drawPosition }, stack });

  const emptied = [drawPosition, ...vacatedDrawPositions];
  const seatedElsewhere =
    participantId &&
    positionAssignments.some(
      (assignment) => assignment.participantId === participantId && !emptied.includes(assignment.drawPosition),
    );
  if (seatedElsewhere)
    return decorateResult({
      result: { error: EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT },
      context: { drawPosition },
      stack,
    });

  return undefined;
}

/**
 * The structureId a placement writes. A round robin group's seat is written through the group's CONTAINER: the
 * container holds the seats, the seeds and the matchUp statuses a placement updates, and a group's own structureId
 * reached the elimination path instead, which wrote the seat and then refused (ERR_NOT_FOUND_STRUCTURE) with the write
 * left in place. `positionActions` resolves a group the same way. A drawPosition that is not one of the group's own
 * seats keeps the group's structureId, so the placement's refusal (INVALID_DRAW_POSITION) names it.
 */
export function placementStructureId({
  drawDefinition,
  drawPosition,
  structureId,
}: {
  drawDefinition: DrawDefinition;
  drawPosition?: number;
  structureId: string;
}): string {
  const { structure, containingStructure } = findStructure({ drawDefinition, structureId });
  if (!structure || !containingStructure || !drawPosition) return structureId;
  return isStructureDrawPosition({ structure, drawPosition }) ? containingStructure.structureId : structureId;
}
