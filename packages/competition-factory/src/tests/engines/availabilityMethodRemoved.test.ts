import { tournamentEngine, competitionEngine } from '@Assemblies/engines/sync/assembled';
import asyncGlobalState from '@Server/providers/factory/engines/asyncGlobalState';
import { setStateProvider } from '@Global/state/globalState';
import { METHOD_REMOVED, METHOD_NOT_FOUND } from '@Constants/errorConditionConstants';
import syncGlobalState from '@Global/state/syncGlobalState';
import * as governors from '@Assemblies/governors';
import * as availability from '@Assemblies/engines/availability';
import asyncEngine from '@Engines/asyncEngine';
import { describe, expect, it } from 'vitest';

const methods = ['todsAvailabilityToBlocks', 'dateAvailabilityToBlocks'] as const;
const removal = (method: string) => ({
  error: {
    code: METHOD_REMOVED.code,
    message: expect.stringMatching(/todsAvailabilityToBlocks.*dateAvailabilityToBlocks.*no replacement/),
  },
  context: {
    method,
    replacement: null,
    migration: expect.stringContaining('/migration-8.0.0#'),
  },
});

describe('retired availability method', () => {
  it.each(methods)('refuses %s on assembled engines, in queues and through named dispatch', (method) => {
    for (const engine of [tournamentEngine, competitionEngine]) {
      expect(engine[method]({})).toMatchObject(removal(method));
      expect(engine.executionQueue([{ method }])).toMatchObject(removal(method));
      expect(engine.execute({ method, params: {} })).toMatchObject(removal(method));
      expect(engine.executionQueue([{ method: 'unrelatedUnknownName' }])).toMatchObject({ error: METHOD_NOT_FOUND });
    }
    expect(availability).not.toHaveProperty(method);
    expect(governors.availabilityGovernor).not.toHaveProperty(method);
  });

  it.each(methods)('refuses %s on the asynchronous engine and its queue', async (method) => {
    setStateProvider(asyncGlobalState);
    try {
      await asyncGlobalState.runWithInstanceState(async () => {
        asyncEngine.importMethods(governors, true, 1);
        expect(await asyncEngine[method]({})).toMatchObject(removal(method));
        expect(await asyncEngine.execute({ method })).toMatchObject(removal(method));
        expect(await asyncEngine.executionQueue([{ method }])).toMatchObject(removal(method));
      });
    } finally {
      setStateProvider(syncGlobalState);
    }
  });
});
