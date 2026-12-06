import { getStructureLinks } from './linkGetter';
import { intersection } from '@Tools/arrays';
import { isString } from '@Tools/objects';

// constants
import { INVALID_VALUES, MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { BOTTOM_UP, RANDOM, TOP_DOWN, WATERFALL } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, DrawLink } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import type { ResultType } from '@Types/factoryTypes';

type IsValidForQualifyingArgs = {
  structureId: string;
  drawDefinition: DrawDefinition;
};
export function isValidForQualifying({ structureId, drawDefinition }: IsValidForQualifyingArgs): ResultType {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!isString(structureId)) return { error: INVALID_VALUES };

  const result = getStructureLinks({
    drawDefinition,
    structureId,
  });
  if (result.error) return result;

  // TODO(B10): An unknown structure ID in a populated draw returns valid for qualifying.
  const targetFeedProfiles = result.links.target.flatMap((t: DrawLink) => t.target.feedProfile).filter(Boolean);

  const valid = !intersection([BOTTOM_UP, TOP_DOWN, RANDOM, WATERFALL], targetFeedProfiles).length;

  return { ...SUCCESS, valid };
}
