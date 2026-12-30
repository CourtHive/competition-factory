import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { isEntryStructure } from '@Helpers/drawTopology/entryStructure';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';

// constants and types
import { APPLIED_POLICIES } from '@Constants/extensionConstants';
import type { Event, Structure } from '@Types/tournamentTypes';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import type { ScoringPolicy } from '@Types/policyShapes';

export function attachedScoring(element?: Event | Structure): ScoringPolicy | undefined {
  if (!element?.extensions?.length) return element?.appliedPolicies?.scoring;
  return firstClassOrExtension({ element, attribute: APPLIED_POLICIES, name: APPLIED_POLICIES })?.scoring;
}

type PositionCheck = {
  structure?: Structure;
  structures?: Structure[];
  scoring?: ScoringPolicy;
  inherited?: ScoringPolicy;
  appliedPolicies?: PolicyDefinitions;
};

/** The call overrides the structure, which overrides the inherited policy.
 * The actions query already resolved all three together.
 * Only a structure a draw is entered through is asked to be full: the others fill as results come in. */
function requiresPositions(structure: Structure, check: PositionCheck) {
  if (!isEntryStructure(structure)) return false;
  const scoring = check.appliedPolicies
    ? check.appliedPolicies.scoring
    : (check.scoring ?? attachedScoring(structure) ?? check.inherited);
  if (!scoring) return false;
  const stage = structure.stage && scoring.stage?.[structure.stage];
  const sequence = structure.stageSequence ? stage?.stageSequence?.[structure.stageSequence] : undefined;
  return (
    scoring.requireAllPositionsAssigned || stage?.requireAllPositionsAssigned || sequence?.requireAllPositionsAssigned
  );
}

export function positionsReadyForResult(check: PositionCheck) {
  const { structure, structures } = check;
  if (!structure) return true;
  const required = requiresPositions(structure, check);

  // Only a direct group read needs to find its container. It owns the stage,
  // sequence and positions. Skip the group search if neither policy requires it.
  if (structures && !structures.includes(structure)) {
    for (const parent of structures) {
      const groups = structuresOf(parent);
      if (!groups) continue;
      const parentRequired = requiresPositions(parent, check);
      if (!required && !parentRequired) continue;
      if (groups.some((group) => group.structureId === structure.structureId))
        return !parentRequired || !!structureAssignedDrawPositions({ structure: parent }).allPositionsAssigned;
    }
  }
  return !required || !!structureAssignedDrawPositions({ structure }).allPositionsAssigned;
}
