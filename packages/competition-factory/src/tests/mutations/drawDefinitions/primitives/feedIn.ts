import { populateDrawTopology } from '@Tests/helpers/populateDrawTopology';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getDrawStructures } from '@Acquire/findStructure';

// constants and types
import { newDrawDefinition } from '@Assemblies/generators/drawDefinitions/newDrawDefinition';
import { MAIN, CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DrawDefinition } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

export function feedInChampionship(
  params: Pick<Parameters<typeof populateDrawTopology>[0], 'drawType' | 'drawSize' | 'feedPolicy' | 'drawTypeCoercion'>,
): ResultType & {
  consolationStructure?: any;
  consolationMatchUps?: any;
  mainDrawMatchUps?: any;
  drawDefinition?: DrawDefinition;
  links?: any;
} {
  const { drawSize, drawType, feedPolicy, drawTypeCoercion } = params;
  const drawDefinition: DrawDefinition = newDrawDefinition();
  const result = populateDrawTopology({
    drawTypeCoercion,
    drawDefinition,
    feedPolicy,
    drawSize,
    drawType,
  });
  if (result.error) return result;

  const { links } = result;
  const {
    structures: [mainStructure],
  } = getDrawStructures({ drawDefinition, stage: MAIN });
  const mainDrawMatchUps = matchUpsOf(mainStructure);
  const {
    structures: [consolationStructure],
  } = getDrawStructures({ drawDefinition, stage: CONSOLATION });
  const consolationMatchUps = matchUpsOf(consolationStructure);

  return {
    consolationStructure,
    consolationMatchUps,
    mainDrawMatchUps,
    drawDefinition,
    links,
  };
}
