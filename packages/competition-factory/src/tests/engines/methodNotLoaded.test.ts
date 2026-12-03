import { GOVERNOR_METHOD_NAMES } from '@Assemblies/engines/parts/governorMethodNames';
import { governorsProviding } from '@Assemblies/engines/parts/governorMethodLookup';
import { asyncEngine as createAsyncEngine } from '@Assemblies/engines/async';
import { BASE_REMOVED_METHODS } from '@Global/state/methodRemoved';
import { scaleEngine } from '@Assemblies/engines/scale';
import { syncEngine } from '@Assemblies/engines/sync';
import { askEngine } from '@Assemblies/engines/ask';
import * as governors from '@Assemblies/governors';
import { describe, expect, it } from 'vitest';

// constants
import { METHOD_NOT_FOUND, METHOD_NOT_LOADED, METHOD_REMOVED } from '@Constants/errorConditionConstants';

/**
 * A METHOD THE ENGINE DOES NOT CARRY NAMES ITS GOVERNOR. The package is built one module per file, so an engine carries
 * only the governors its bundle imported. Once any governor is registered (this file imports them), an engine asked by
 * name for a governor method it does not carry returns METHOD_NOT_LOADED with the governors that provide it, not the
 * METHOD_NOT_FOUND a misspelled name gets. A retired name still returns METHOD_REMOVED, checked first. With no governor
 * registered at all, see methodNotLoadedBare.test.ts.
 */
const notLoaded = (methodName: string, governorNames: string[]) => ({
  error: METHOD_NOT_LOADED,
  methodName,
  governors: governorNames,
  message: expect.stringContaining(`import ${governorNames.join(' or ')}`),
});

const governorFunctions = Object.fromEntries(
  Object.entries(governors)
    .filter(([, governor]) => !!governor && typeof governor === 'object')
    .map(([name, governor]) => [
      name,
      Object.keys(governor)
        .filter((key) => typeof (governor as Record<string, unknown>)[key] === 'function')
        .sort((a, b) => a.localeCompare(b, 'en')),
    ])
    .filter(([, keys]) => keys.length),
);

describe('the generated governor method names', () => {
  it('lists every governor function under its governor, and nothing else', () => {
    const listed = Object.fromEntries(
      Object.entries(GOVERNOR_METHOD_NAMES).map(([name, keys]) => [
        name,
        [...keys].sort((a, b) => a.localeCompare(b, 'en')),
      ]),
    );
    expect(Object.keys(governorFunctions).length).toBeGreaterThan(20);
    expect(listed).toEqual(governorFunctions);
  });

  it('names every governor that provides a method shared by several', () => {
    expect(governorsProviding('getMutationLocks')).toEqual(['queryGovernor', 'tournamentGovernor']);
    expect(governorsProviding('addEvent')).toEqual(['eventGovernor']);
    expect(governorsProviding('notAnEngineMethod')).toBeUndefined();
  });

  it('holds no retired name, so METHOD_REMOVED never depends on the order of the checks', () => {
    const removed = new Set<string>(BASE_REMOVED_METHODS);
    expect(Object.values(GOVERNOR_METHOD_NAMES).flatMap((keys) => keys.filter((key) => removed.has(key)))).toEqual([]);
  });
});

describe('an engine without the governor, once a governor is registered', () => {
  it('the sync engine names the governor of a method it does not carry, by name and in a queue', () => {
    expect(syncEngine.addEvent).toBeUndefined();
    let result: any = syncEngine.execute({ method: 'addEvent', params: {} });
    expect(result).toEqual(notLoaded('addEvent', ['eventGovernor']));
    result = syncEngine.executionQueue([{ method: 'addEvent', params: {} }]);
    expect(result).toMatchObject(notLoaded('addEvent', ['eventGovernor']));
  });

  it('scaleEngine, which carries rankingGovernor only, names both governors that provide getMutationLocks', () => {
    expect(scaleEngine.getTournamentPoints).toBeTypeOf('function');
    expect(scaleEngine.getMutationLocks).toBeUndefined();
    const result: any = scaleEngine.execute({ method: 'getMutationLocks', params: {} });
    expect(result).toEqual(notLoaded('getMutationLocks', ['queryGovernor', 'tournamentGovernor']));
    expect(result.error.code).toEqual('ERR_METHOD_NOT_LOADED');
  });

  it('the ask engine names the governor', () => {
    const result: any = askEngine.execute({ method: 'getEvents', params: {} });
    expect(result).toEqual(notLoaded('getEvents', ['eventGovernor', 'queryGovernor']));
  });

  it('an async engine with no methods imported names the governor, by name and in a queue', async () => {
    const engine = createAsyncEngine(true);
    expect(await engine.execute({ method: 'addEvent', params: {} })).toEqual(notLoaded('addEvent', ['eventGovernor']));
    expect(await engine.executionQueue([{ method: 'addEvent', params: {} }])).toMatchObject(
      notLoaded('addEvent', ['eventGovernor']),
    );
  });

  it('finds the method once the governor is imported', () => {
    const engine = createAsyncEngine(true);
    engine.importMethods({ getMutationLocks: governors.tournamentGovernor.getMutationLocks });
    const result: any = engine.execute({ method: 'getMutationLocks', params: {} });
    expect(result.error?.code).not.toEqual('ERR_METHOD_NOT_LOADED');
  });
});

describe('names no governor provides', () => {
  it('an unknown name keeps METHOD_NOT_FOUND', () => {
    const result: any = syncEngine.execute({ method: 'notAnEngineMethod', params: {} });
    expect(result).toEqual({ error: METHOD_NOT_FOUND, methodName: 'notAnEngineMethod' });
    expect(result.error.code).toEqual('ERR_NOT_FOUND_METHOD');
  });

  it('a retired name keeps METHOD_REMOVED, by name and in a queue', () => {
    for (const method of ['setMatchUpState', 'outcomePipeline', 'getParticipantPoints']) {
      let result: any = syncEngine.execute({ method, params: {} });
      expect(result).toMatchObject({ error: METHOD_REMOVED, context: { method } });
      // a queue resolves from the method registry, where no stub is mounted, so it reaches the missing-method check
      result = syncEngine.executionQueue([{ method, params: {} }]);
      expect(result).toMatchObject({ error: METHOD_REMOVED, methodName: method, context: { method } });
      expect(result.error.code).toEqual('ERR_METHOD_REMOVED');
    }
  });
});
