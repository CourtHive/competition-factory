import definitionTemplate from '@Generators/templates/drawDefinitionTemplate';
import { UUID } from '@Tools/UUID';

// types
import type { DrawDefinition, DrawTypeUnion, EventTypeUnion } from '@Types/tournamentTypes';

type NewDrawDefinitionArgs = {
  processCodes?: string[];
  matchUpType?: EventTypeUnion;
  drawType?: DrawTypeUnion;
  drawId?: string;
};
export function newDrawDefinition(params?: NewDrawDefinitionArgs): DrawDefinition {
  const { drawId = UUID(), processCodes, matchUpType, drawType } = params ?? {};
  // A spread, not Object.assign onto the template: the template's `drawId: undefined` intersected with the string
  // drawId reduced the inferred type to `never`, so every caller's drawDefinition was typed never.
  const drawDefinition: DrawDefinition = { ...definitionTemplate(), processCodes, matchUpType, drawType, drawId };
  // a key the caller did not give is left out, not held as undefined (the template's own `matchUpType` included)
  if (processCodes === undefined) delete drawDefinition.processCodes;
  if (matchUpType === undefined) delete drawDefinition.matchUpType;
  if (drawType === undefined) delete drawDefinition.drawType;
  return drawDefinition;
}
