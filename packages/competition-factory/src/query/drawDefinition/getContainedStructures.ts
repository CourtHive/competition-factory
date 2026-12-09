import { structuresOf } from '@Helpers/drawTopology/structureMembers';

import { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';

/**
 * Finds all container structures within a tournament object and returns a mapping of container structureIds to arrays of contained structureIds
 */
type GetContainedStructuresArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  event?: Event;
};
export function getContainedStructures({ tournamentRecord, drawDefinition, event }: GetContainedStructuresArgs) {
  const events = tournamentRecord?.events ?? (event && [event]);
  const drawDefinitions =
    events
      ?.map((event) => event?.drawDefinitions)
      .flat()
      .filter(Boolean) ??
    (drawDefinition && [drawDefinition]) ??
    [];

  const containedStructures: Record<string, string[]> = {};
  const containerStructures: Record<string, string> = {};

  const structureContainers = drawDefinitions
    .map((dd) => dd?.structures?.filter((structure) => structuresOf(structure)))
    .flat()
    .filter(Boolean);

  for (const structureContainer of structureContainers) {
    const { structureId } = structureContainer ?? {};
    const structures = structuresOf(structureContainer);
    structures &&
      structureId &&
      (containedStructures[structureId] = structures?.map((structure) => structure.structureId)) &&
      structures.forEach(
        (structure) => (containerStructures[structure.structureId] = structureContainer?.structureId as string),
      );
  }

  return { containedStructures, containerStructures };
}
