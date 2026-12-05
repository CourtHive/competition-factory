import { attachPlayoffStructures } from '@Mutate/drawDefinitions/attachStructures';
import { decorateResult } from '@Functions/global/decorateResult';
import {
  generateAndPopulatePlayoffStructures,
  type GenerateAndPopulateArgs,
} from '@Generators/drawDefinitions/generateAndPopulatePlayoffStructures';

// types
import type { Structure } from '@Types/tournamentTypes';

export function addPlayoffStructures(params: GenerateAndPopulateArgs & { eventId?: string }) {
  const result = generateAndPopulatePlayoffStructures(params);
  // the refusal is returned whole: its info and context name what was refused
  if (result.error) return decorateResult({ result, stack: 'addPlayoffStructures' });
  // a generator that did not refuse returned its structures
  const { structures, links, matchUpModifications } = result as typeof result & { structures: Structure[] };

  const drawDefinition = params.drawDefinition;

  return attachPlayoffStructures({
    tournamentId: params.tournamentRecord?.tournamentId,
    eventId: params.event?.eventId || params.eventId,
    matchUpModifications,
    drawDefinition,
    structures,
    links,
  });
}
