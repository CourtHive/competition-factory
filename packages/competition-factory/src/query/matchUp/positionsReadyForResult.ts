import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';

// constants and types
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { Structure } from '@Types/tournamentTypes';
import type { ScoringPolicy } from '@Types/policyShapes';

type PositionCheck = {
  structure?: Structure;
  containingStructure?: Structure;
  allPositionsAssigned?: boolean;
  scoring?: ScoringPolicy;
  inherited?: ScoringPolicy;
};

/** The container owns the stage, sequence and positions of its groups. A policy supplied
 * on the call takes precedence over the structure's policy, then the inherited one. */
export function positionsReadyForResult(check: PositionCheck) {
  const structure = check.containingStructure ?? check.structure;
  if (!structure) return true;
  const scoring =
    check.scoring ??
    getAppliedPolicies({ structure, policyTypes: [POLICY_TYPE_SCORING] }).appliedPolicies?.scoring ??
    check.inherited;
  if (!scoring) return true;
  const stage = structure.stage && scoring.stage?.[structure.stage];
  const sequence = structure.stageSequence ? stage?.stageSequence?.[structure.stageSequence] : undefined;
  const required =
    scoring.requireAllPositionsAssigned || stage?.requireAllPositionsAssigned || sequence?.requireAllPositionsAssigned;
  const assigned = check.containingStructure ? undefined : check.allPositionsAssigned;
  return !required || (assigned ?? !!structureAssignedDrawPositions({ structure }).allPositionsAssigned);
}
