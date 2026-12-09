import type { GenerateDrawDefinitionArgs } from '@Types/factoryTypes';
import type { MockDrawProfile } from '@Types/mocksTypes';

/**
 * A drawProfile as `generateDrawDefinition` arguments, which it is spread into. A profile carries its enum values as
 * plain strings and its tieFormat, policies and drawMatic options as written: generateDrawDefinition validates each
 * where it applies it.
 *
 * The profile's `uuids` are for the participants it generates, sized for them, and are not passed: draw generation
 * takes its ids only from full pools sized for the draw (`structureUuids`, `matchUpUuids`, `tieFormatUuids`), which a
 * profile passes through as given.
 */
export function drawProfileArgs(drawProfile?: MockDrawProfile): Partial<GenerateDrawDefinitionArgs> {
  const { uuids: _participantIds, ...drawArgs } = drawProfile ?? {};
  return drawArgs as Partial<GenerateDrawDefinitionArgs>;
}
