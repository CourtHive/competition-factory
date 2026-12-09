import { getStructureSeedAssignments } from '@Query/structure/getStructureSeedAssignments';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { isValidSeedPosition, SeedBlockInfo } from '@Query/drawDefinition/seedGetter';
import { modifySeedAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { participantInEntries } from '@Query/drawDefinition/entryGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import { SUCCESS } from '@Constants/resultConstants';
import { SeedingProfile } from '@Types/factoryTypes';
import {
  DrawDefinition,
  Event,
  type SeedAssignment,
  SeedingBasisUnion,
  SeedingProfileUnion,
  Tournament,
} from '@Types/tournamentTypes';
import {
  INVALID_DRAW_POSITION_FOR_SEEDING,
  INVALID_PARTICIPANT_ID,
  INVALID_SEED_NUMBER,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

type PendingSeedAssignment = Omit<SeedAssignment, 'seedValue'> & { seedValue?: SeedAssignment['seedValue'] };

type AssignSeedArgs = {
  provisionalPositioning?: boolean;
  tournamentRecord?: Tournament;
  seedingProfile?: SeedingProfile | SeedingProfileUnion;
  drawDefinition: DrawDefinition;
  participantId: string;
  seedBlockInfo?: SeedBlockInfo;
  structureId: string;
  seedNumber: number;
  /** Why the seed was awarded; see {@link SeedingBasisEnum}. Absent leaves any existing basis alone. */
  seedingBasis?: SeedingBasisUnion;
  seedValue?: string | number;
  eventId?: string;
  event?: Event;
};
export function assignSeed({
  provisionalPositioning,
  tournamentRecord,
  drawDefinition,
  seedingProfile,
  participantId,
  seedBlockInfo,
  structureId,
  seedingBasis,
  seedNumber,
  seedValue,
  eventId,
  event,
}: AssignSeedArgs) {
  const stack = 'assignSeed';
  const refusal = assignSeedRefusal({ drawDefinition, participantId, seedBlockInfo, structureId, seedNumber });
  if (refusal) return refusal;
  const { structure } = findStructure({ drawDefinition, structureId });
  // without a structure the seed list below would be a detached empty list, and an assignment would report success
  // without writing anything
  if (!structure) return decorateResult({ result: { error: STRUCTURE_NOT_FOUND }, context: { structureId }, stack });
  const seedAssignments = getStructureSeedAssignments({
    provisionalPositioning,
    drawDefinition,
    structure,
  }).seedAssignments as PendingSeedAssignment[];
  const seedNumbers = seedAssignments.map((assignment) => assignment.seedNumber);

  const flightsCount = event ? getFlightProfile({ event }).flightProfile?.flights?.length : 0;
  const flighted = flightsCount && flightsCount > 1;

  if (!seedNumbers.includes(seedNumber)) {
    seedAssignments.push({ seedNumber, seedValue, seedingBasis });
  }

  let success;
  seedAssignments.forEach((assignment) => {
    // ensure that this participantId is not assigned to any other seedNumber
    if (assignment.participantId === participantId && assignment.seedNumber !== seedNumber) {
      assignment.participantId = undefined;
    }
    // assign participantId to target seedNumber
    if (assignment.seedNumber === seedNumber) {
      assignment.participantId = participantId;
      // a bare positioning string carries no group seeding threshold
      const groupSeeded = typeof seedingProfile === 'object' && !!seedingProfile.groupSeedingThreshold;
      if (!groupSeeded && !flighted) assignment.seedValue = seedValue ?? seedNumber;
      // An absent basis means "the ordinary one", which is also what an untouched assignment
      // already says — so an omitted param must not erase a basis a prior call recorded.
      if (seedingBasis) assignment.seedingBasis = seedingBasis;
      success = true;
    }
  });

  if (success) {
    modifySeedAssignmentsNotice({
      tournamentId: tournamentRecord?.tournamentId,
      drawDefinition,
      structure,
      eventId,
    });
    return { ...SUCCESS };
  }

  return decorateResult({ result: { error: INVALID_SEED_NUMBER }, stack });
}

type AssignSeedRefusalArgs = Pick<
  AssignSeedArgs,
  'drawDefinition' | 'participantId' | 'seedBlockInfo' | 'structureId' | 'seedNumber'
>;

/**
 * The refusal `assignSeed` would return for this assignment, decided without writing; undefined when it would
 * proceed. What it checks depends only on the record and the one assignment, never on other assignments, so a
 * batch can check every assignment before writing any.
 */
export function assignSeedRefusal({
  drawDefinition,
  participantId,
  seedBlockInfo,
  structureId,
  seedNumber,
}: AssignSeedRefusalArgs) {
  const stack = 'assignSeed';
  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return decorateResult({ result: { error: STRUCTURE_NOT_FOUND }, context: { structureId }, stack });

  if (participantId && !participantInEntries({ drawDefinition, participantId }))
    return decorateResult({
      result: { error: INVALID_PARTICIPANT_ID },
      context: { participantId },
      stack,
    });

  const { positionAssignments } = structureAssignedDrawPositions({ structure });
  const assignedDrawPosition = positionAssignments?.find(
    (assignment) => assignment.participantId === participantId,
  )?.drawPosition;

  if (
    assignedDrawPosition &&
    !isValidSeedPosition({ drawPosition: assignedDrawPosition, drawDefinition, seedBlockInfo, structureId, seedNumber })
  )
    return decorateResult({
      result: { error: INVALID_DRAW_POSITION_FOR_SEEDING },
      context: { assignedDrawPosition },
      info: 'invalid seed position',
      stack,
    });

  return undefined;
}
