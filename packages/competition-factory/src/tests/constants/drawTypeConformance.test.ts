import { expect, test } from 'vitest';

// constants and types
import { drawDefinitionConstants, generatedDrawTypes } from '@Constants/drawDefinitionConstants';
import { DrawTypeEnum } from '@Types/tournamentTypes';

/**
 * `generatedDrawTypes` is what `generateDrawDefinition` accepts; `DrawTypeEnum` is what a TypeScript
 * consumer can NAME, since `DrawTypeUnion` derives from it. Nothing kept them in step, and LADDER
 * was added to the first without the second — leaving a draw type the factory generates but a typed
 * caller cannot declare. Values rather than keys, because CURTIS is an alias for CURTIS_CONSOLATION.
 */
test('every generated drawType is nameable through DrawTypeEnum', () => {
  const nameable = new Set(Object.values(DrawTypeEnum));
  const missing = generatedDrawTypes.filter((drawType) => !nameable.has(drawType as any));
  expect(generatedDrawTypes.length).toBeGreaterThan(0); // a vacuous pass here would hide the point
  expect(missing).toEqual([]);
});

/**
 * The exported `drawDefinitionConstants` object is maintained by hand beside the named exports, and LADDER and
 * CURTIS_CONSOLATION were exported by name but left out of it: `drawDefinitionConstants.LADDER` read undefined, so a
 * mocks drawProfile built from it silently generated SINGLE_ELIMINATION. Every DrawTypeEnum name must be readable on
 * the object under that same name (OTHER is a CODES value with no generator and no constant).
 */
test('every DrawTypeEnum name is a key of the exported drawDefinitionConstants object', () => {
  const names = Object.keys(DrawTypeEnum).filter((name) => name !== 'OTHER');
  const missing = names.filter((name) => (drawDefinitionConstants as Record<string, unknown>)[name] !== name);
  expect(names.length).toBeGreaterThan(0);
  expect(missing).toEqual([]);
});
