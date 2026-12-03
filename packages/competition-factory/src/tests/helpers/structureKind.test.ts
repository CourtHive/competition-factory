import type { Structure } from '@Types/tournamentTypes';
import { expect, it } from 'vitest';

import { requireContainerStructure, requireItemStructure } from './structureKind';

it('preserves item and container identity, including a tagless item', () => {
  const item: Structure = { structureId: 'item' };
  const container: Structure = { structureId: 'container', structureType: 'CONTAINER', structures: [item] };
  expect(requireItemStructure(item)).toBe(item);
  expect(requireContainerStructure(container)).toBe(container);
  expect(() => requireItemStructure(container)).toThrow('expected an item structure');
  expect(() => requireContainerStructure(item)).toThrow('expected a container structure');
  expect(() => requireItemStructure()).toThrow('expected an item structure');
  expect(() => requireContainerStructure()).toThrow('expected a container structure');
});
