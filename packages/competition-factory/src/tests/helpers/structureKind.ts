import type { ContainerStructure, ItemStructure, Structure } from '@Types/tournamentTypes';
import { CONTAINER } from '@Constants/drawDefinitionConstants';

export function requireItemStructure(structure?: Structure): ItemStructure {
  if (!structure || structure.structureType === CONTAINER) throw new Error('expected an item structure');
  return structure;
}

export function requireContainerStructure(structure?: Structure): ContainerStructure {
  if (structure?.structureType !== CONTAINER) throw new Error('expected a container structure');
  return structure;
}
