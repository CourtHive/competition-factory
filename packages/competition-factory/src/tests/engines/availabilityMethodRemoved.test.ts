import { tournamentEngine, competitionEngine } from '@Assemblies/engines/sync/assembled';
import asyncGlobalState from '@Server/providers/factory/engines/asyncGlobalState';
import { setStateProvider } from '@Global/state/globalState';
import { METHOD_REMOVED, METHOD_NOT_FOUND } from '@Constants/errorConditionConstants';
import syncGlobalState from '@Global/state/syncGlobalState';
import * as governors from '@Assemblies/governors';
import asyncEngine from '@Engines/asyncEngine';
import { describe, expect, it } from 'vitest';

const method = 'todsAvailabilityToBlocks';
const removal = {
  error: { code: METHOD_REMOVED.code, message: expect.stringContaining('availability governor') },
  context: {
    method,
    replacement: 'dateAvailabilityToBlocks',
    migration: expect.stringContaining('/migration-8.0.0#'),
  },
};

describe('retired availability method', () => {
  it('names the replacement on both engines and through named dispatch', () => {
    for (const engine of [tournamentEngine, competitionEngine]) {
      expect(engine.todsAvailabilityToBlocks({})).toMatchObject(removal);
      expect(engine.executionQueue([{ method }])).toMatchObject(removal);
      expect(engine.execute({ method, params: {} })).toMatchObject(removal);
      expect(engine.executionQueue([{ method: 'unrelatedUnknownName' }])).toMatchObject({ error: METHOD_NOT_FOUND });
      expect(engine.dateAvailabilityToBlocks).toBeTypeOf('function');
    }
    expect(governors.availabilityGovernor).not.toHaveProperty(method);
  });

  it('names the same replacement on the async engine and its queue', async () => {
    setStateProvider(asyncGlobalState);
    try {
      await asyncGlobalState.runWithInstanceState(async () => {
        asyncEngine.importMethods(governors, true, 1);
        expect(await asyncEngine.todsAvailabilityToBlocks({})).toMatchObject(removal);
        expect(await asyncEngine.executionQueue([{ method }])).toMatchObject(removal);
      });
    } finally {
      setStateProvider(syncGlobalState);
    }
  });
});
