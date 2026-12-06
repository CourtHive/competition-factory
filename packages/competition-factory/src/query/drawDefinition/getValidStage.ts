// Query
import { stageExists } from './stageGetter';

// constants
import { VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';

export function getValidStage({ stage, drawDefinition }: { stage: string; drawDefinition?: DrawDefinition }) {
  return Boolean(stage === VOLUNTARY_CONSOLATION || stageExists({ stage, drawDefinition }));
}
