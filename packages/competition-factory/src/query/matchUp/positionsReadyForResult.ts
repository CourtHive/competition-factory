import { findExtension } from '@Helpers/extensions/findExtension';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';

// constants and types
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { APPLIED_POLICIES } from '@Constants/extensionConstants';
import type { Event, Structure } from '@Types/tournamentTypes';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import type { ScoringPolicy } from '@Types/policyShapes';

export function attachedScoring(element?: Event | Structure): ScoringPolicy | undefined {
  const policies = element?.appliedPolicies;
  if (policies != null || !element?.extensions?.length) return policies?.scoring;
  return findExtension<PolicyDefinitions>({ element, name: APPLIED_POLICIES }).extension?.value?.scoring;
}

type PositionCheck = {
  structure?: Structure;
  structures?: Structure[];
  scoring?: ScoringPolicy;
  inherited?: ScoringPolicy;
  appliedPolicies?: PolicyDefinitions;
};

/** The call takes precedence over the structure, then the inherited policy.
 * Actions already merged these policies. An explicit undefined can mask the
 * structure's scoring policy in that merge, so check the structure in that case. */
function requiresPositions(structure: Structure, check: PositionCheck) {
  if (check.appliedPolicies && !Object.hasOwn(check.appliedPolicies, POLICY_TYPE_SCORING)) return false;
  const scoring = check.appliedPolicies?.scoring ?? check.scoring ?? attachedScoring(structure) ?? check.inherited;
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
