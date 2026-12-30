import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';

// types
import type { Structure } from '@Types/tournamentTypes';
import type { ScoringPolicy } from '@Types/policyShapes';

/** A requirement at any applicable level closes result entry until the last seat is assigned. */
export function positionsReadyForResult(structure: Structure | undefined, scoring?: ScoringPolicy, assigned?: boolean) {
  if (!structure || !scoring) return true;
  const stage = structure.stage && scoring.stage?.[structure.stage];
  const sequence = structure.stageSequence ? stage?.stageSequence?.[structure.stageSequence] : undefined;
  const required =
    scoring.requireAllPositionsAssigned || stage?.requireAllPositionsAssigned || sequence?.requireAllPositionsAssigned;
  return !required || (assigned ?? !!structureAssignedDrawPositions({ structure }).allPositionsAssigned);
}
