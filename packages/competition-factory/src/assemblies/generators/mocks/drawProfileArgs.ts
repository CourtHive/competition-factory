import type { GenerateDrawDefinitionArgs } from '@Types/factoryTypes';
import type { MockDrawProfile } from '@Types/mocksTypes';

/**
 * A drawProfile as `generateDrawDefinition` arguments, which it is spread into. A profile carries its enum values as
 * plain strings and its tieFormat, policies and drawMatic options as written: generateDrawDefinition validates each
 * where it applies it.
 */
export function drawProfileArgs(drawProfile?: MockDrawProfile): Partial<GenerateDrawDefinitionArgs> {
  return { ...drawProfile } as Partial<GenerateDrawDefinitionArgs>;
}
