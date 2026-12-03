import { generateDrawTypeAndModifyDrawDefinition } from '@Generators/drawDefinitions/generateDrawTypeAndModifyDrawDefinition';

/** Populate a test's detached fixture so its downstream assertions can share the generated structures. */
export function populateDrawTopology(params: Parameters<typeof generateDrawTypeAndModifyDrawDefinition>[0]) {
  const result = generateDrawTypeAndModifyDrawDefinition(params);
  if (result.drawDefinition) {
    params.drawDefinition.structures = result.structures;
    params.drawDefinition.links = result.links;
  }
  return result;
}
