import { governorsProviding } from '@Assemblies/engines/parts/governorMethodLookup';
import { asyncEngine as createAsyncEngine } from '@Assemblies/engines/async';
import { syncEngine } from '@Assemblies/engines/sync';
import { askEngine } from '@Assemblies/engines/ask';
import { describe, expect, it } from 'vitest';

// constants
import { METHOD_NOT_FOUND, METHOD_REMOVED } from '@Constants/errorConditionConstants';

/**
 * WITH NO GOVERNOR REGISTERED, A MISSING METHOD IS NOT FOUND. The governor method-name table is installed by governor
 * registration, so a bundle that imports no governor does not carry it. This file imports engines only: a governor
 * method stays METHOD_NOT_FOUND, as in 7.x, and a retired name still returns METHOD_REMOVED. Runs isolated
 * (vitest.config.mts), since a shared worker may already have registered governors for another file.
 */
const notFound = (methodName: string) => ({ error: METHOD_NOT_FOUND, methodName });

describe('an engine in a bundle with no governor', () => {
  it('has no method-name table installed', () => {
    expect(governorsProviding('addEvent')).toBeUndefined();
  });

  it('the bare sync engine returns METHOD_NOT_FOUND for a governor method, by name and in a queue', () => {
    let result: any = syncEngine.execute({ method: 'addEvent', params: {} });
    expect(result).toEqual(notFound('addEvent'));
    result = syncEngine.executionQueue([{ method: 'addEvent', params: {} }]);
    expect(result).toMatchObject(notFound('addEvent'));
    expect(result.error.code).toEqual('ERR_NOT_FOUND_METHOD');
  });

  it('the ask engine and a bare async engine return METHOD_NOT_FOUND', async () => {
    expect(askEngine.execute({ method: 'getEvents', params: {} })).toEqual(notFound('getEvents'));
    const engine = createAsyncEngine(true);
    expect(await engine.execute({ method: 'addEvent', params: {} })).toEqual(notFound('addEvent'));
  });

  it('a retired name still returns METHOD_REMOVED', () => {
    const result: any = syncEngine.executionQueue([{ method: 'setMatchUpState', params: {} }]);
    expect(result).toMatchObject({ error: METHOD_REMOVED, methodName: 'setMatchUpState' });
  });
});
