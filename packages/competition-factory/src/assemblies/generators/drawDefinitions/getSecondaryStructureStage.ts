import { MAIN, PLAY_OFF } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_DRAWS } from '@Constants/policyConstants';
import { PolicyDefinitions } from '@Types/factoryTypes';

// the stages a secondary structure may take: PLAY_OFF (the default since 2.4.6) or MAIN (the stage every COMPASS and
// OLYMPIC structure had before it)
const SECONDARY_STAGES = [MAIN, PLAY_OFF];

type GetSecondaryStructureStageArgs = {
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  drawType?: string;
};

/**
 * The stage given to the structures a COMPASS, OLYMPIC, ADAPTIVE or PLAYOFF draw generates after its first (West, North,
 * ...). A draws policy's `secondaryStructureStage` sets it, for every draw type (`MAIN`) or per draw type
 * (`{ COMPASS: MAIN }`); a `policyDefinitions` passed to the generator comes before the applied policies, as
 * `drawTypeCoercion` does. Anything but MAIN or PLAY_OFF is ignored.
 */
export function getSecondaryStructureStage({
  policyDefinitions,
  appliedPolicies,
  drawType,
}: GetSecondaryStructureStageArgs): string {
  for (const policies of [policyDefinitions, appliedPolicies]) {
    const value = policies?.[POLICY_TYPE_DRAWS]?.secondaryStructureStage;
    const stage = typeof value === 'string' ? value : drawType && value?.[drawType];
    if (SECONDARY_STAGES.includes(stage)) return stage;
  }
  return PLAY_OFF;
}
