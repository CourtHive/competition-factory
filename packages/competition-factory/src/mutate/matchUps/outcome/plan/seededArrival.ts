import { getStructureSeedAssignments } from '@Query/structure/getStructureSeedAssignments';
import { participantInEntries } from '@Query/drawDefinition/entryGetter';
import { isValidSeedPosition } from '@Query/drawDefinition/seedGetter';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { SeedAssignment } from '@Types/tournamentTypes';
import type { DirectionPlan, OutcomeView } from '../types';

/** A first loss carries the participant's seed into the structure they
 * enter. Check the receiving position as it will stand after placement.
 * Re-seeding, proxies and conflicts still need the full assignment writer. */
export function arrivalSeed(view: OutcomeView, loser: NonNullable<DirectionPlan['loser']>): SeedAssignment | undefined {
  const { drawDefinition, targets, existing } = view;
  const { participantId } = loser;
  if (!targets.seededParticipantIds?.includes(participantId) || !drawDefinition) return;
  if (
    view.line ||
    view.isTeam ||
    view.matchUpTieId ||
    existing.matchUpStatus !== TO_BE_PLAYED ||
    existing.winningSide ||
    loser.exit ||
    loser.converged
  )
    return;
  const { loserStructureId: structureId, loserTargetDrawPosition: drawPosition, source } = targets;
  if (
    !structureId ||
    structureId === source.structureId ||
    !source.structureId ||
    !drawPosition ||
    !targets.loserTargetSeat?.free
  )
    return;
  const from = findStructure({ drawDefinition, structureId: source.structureId }).structure;
  const seed = from?.seedAssignments?.find((s) => s.participantId === participantId);
  if (!seed || 'seedProxy' in seed || !participantInEntries({ drawDefinition, participantId })) return;
  const structure = findStructure({ drawDefinition, structureId }).structure;
  if (
    !structure?.seedAssignments ||
    getStructureSeedAssignments({ drawDefinition, structure }).seedAssignments !== structure.seedAssignments
  )
    return;
  const { seedNumber, seedValue, seedingBasis } = seed;
  if (structure.seedAssignments.some((s) => s.seedNumber === seedNumber || s.participantId === participantId)) return;
  if (!isValidSeedPosition({ drawDefinition, structureId, drawPosition, seedNumber })) return;
  return { seedNumber, seedValue: seedValue ?? seedNumber, seedingBasis, participantId };
}
