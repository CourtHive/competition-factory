import { getFactoryBackend, setFactoryBackend } from '@Global/state/factoryBackend';
import { describe, expect, it, vi } from 'vitest';
import * as factory from '../../../index';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

const REMOVED = ['getFactoryBackend', 'setFactoryBackend', 'FactoryBackend', 'FactoryBackendCall'];

describe('the second-backend hook is internal', () => {
  it('is not on the globalState namespace or the package entry point', () => {
    for (const name of REMOVED) {
      expect({ name, inGlobalState: name in factory.globalState }).toEqual({ name, inGlobalState: false });
      expect({ name, inEntryPoint: name in factory }).toEqual({ name, inEntryPoint: false });
    }
  });

  it('keeps the installed backend when a replacement cannot dispatch methods', () => {
    const previous = getFactoryBackend();
    const backend = { name: 'fixture', implements: () => false, invoke: vi.fn() };
    try {
      expect(setFactoryBackend(backend)).toEqual({ success: true });
      for (const invalid of [null, { implements: backend.implements }, { invoke: backend.invoke }]) {
        expect(Reflect.apply(setFactoryBackend, undefined, [invalid])).toEqual({ error: INVALID_VALUES });
        expect(getFactoryBackend()).toBe(backend);
      }
    } finally {
      setFactoryBackend(previous);
    }
  });
});
