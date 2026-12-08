// first iteration only links to a single playoff structure
// future iteration should allow structureOptions to specify
// groups of finishing drawPositions which playoff

import { processPlayoffGroups } from '@Generators/drawDefinitions/drawTypes/processPlayoffGroups';
import { decorateResult } from '@Functions/global/decorateResult';
import { generateRoundRobin } from './roundRobin';
import { constantToString } from '@Tools/strings';

// constants and types
import type { DrawDefinition } from '@Types/tournamentTypes';
import { INVALID_CONFIGURATION } from '@Constants/errorConditionConstants';
import { MAIN, PLAY_OFF } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';

export function generateRoundRobinWithPlayOff(
  params: Parameters<typeof generateRoundRobin>[0] & { drawDefinition?: DrawDefinition; requireSequential?: boolean },
) {
  const { drawDefinition, structureOptions, requireSequential } = params;

  const mainDrawProperties = {
    structureName: constantToString(MAIN),
    ...params,
    stage: MAIN,
  }; // default structureName
  const mainResult = generateRoundRobin(mainDrawProperties);
  // a main structure with no group (too few players) cannot feed a playoff
  if (mainResult.error || mainResult.groupCount < 1) {
    return { error: INVALID_CONFIGURATION };
  }
  const { structures, groupCount, groupSize } = mainResult;

  // define a default playoff group if none specified
  const playoffGroups = structureOptions?.playoffGroups || [
    { finishingPositions: [1], structureName: constantToString(PLAY_OFF) },
  ];
  const [mainStructure] = structures;

  const playoffResult = processPlayoffGroups({
    sourceStructureId: mainStructure.structureId,
    requireSequential,
    drawDefinition,
    playoffGroups,
    groupCount,
    groupSize,
    ...params,
  });

  // a refused playoff group refuses the draw: the Main structure alone is not the draw that was asked for
  if (playoffResult.error) return decorateResult({ result: playoffResult, stack: 'generateRoundRobinWithPlayOff' });

  const { structures: playoffStructures, links } = playoffResult;
  if (playoffStructures) structures.push(...playoffStructures);

  return {
    ...SUCCESS,
    structures,
    links,
  };
}
