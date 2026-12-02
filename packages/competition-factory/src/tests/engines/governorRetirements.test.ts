import { competitionEngineAsync } from '@Assemblies/engines/async/assembled';
import * as availability from '@Assemblies/engines/availability';
import createEngine from '@Assemblies/engines/async';
import { availabilityGovernor } from '@Assemblies/governors';
import { getMethods, setStateMethods, setStateProvider } from '@Global/state/globalState';
import syncGlobalState from '@Global/state/syncGlobalState';
import { METHOD_NOT_FOUND, METHOD_REMOVED } from '@Constants/errorConditionConstants';
import { beforeEach, describe, expect, it } from 'vitest';

const retired = 'hhmmToMinutes';
const custom = { [retired]: () => ({ success: true, source: 'custom' }) };
const directive = { method: retired, params: {} };
const refusal = { error: METHOD_REMOVED, context: { method: retired, migration: expect.any(String) } };

beforeEach(() => {
  setStateProvider(syncGlobalState);
  competitionEngineAsync.reset();
});

describe('retired governor routes on composed engines', () => {
  it.each([
    ['a governor', availabilityGovernor, false, undefined],
    ['a spread governor', { ...availabilityGovernor }, false, undefined],
    ['a nested collection', { collection: { owner: availabilityGovernor } }, true, 2],
  ] as const)(
    'refuses a removed method from %s before a preceding directive writes',
    async (_label, methods, traverse, depth) => {
      const engine = createEngine(true);
      let calls = 0;
      engine.importMethods({
        countWrite: () => {
          calls++;
          return { success: true };
        },
      });
      engine.importMethods(methods, traverse, depth);
      expect(engine[retired]({})).toEqual(refusal);
      expect(await engine.execute(directive)).toMatchObject(refusal);
      expect(await engine.executionQueue([{ method: 'countWrite', params: {} }, directive])).toMatchObject(refusal);
      expect(calls).toBe(0);
      expect((await engine.execute({ method: 'unknownGovernorMethod', params: {} })).error).toEqual(METHOD_NOT_FOUND);
    },
  );

  it('keeps unselected namespaces and individual retained imports off a bare receiver', () => {
    const engine = createEngine(true);
    engine.importMethods({ collection: { owner: availabilityGovernor } }, true, 1);
    engine.importMethods({ calculateCapacityStats: availability.calculateCapacityStats });
    expect(engine).not.toHaveProperty(retired);
  });

  it('walks a custom method collection once and keeps its symbol metadata private', () => {
    const engine = createEngine(true);
    let visits = 0;
    const metadata = Symbol();
    const methods = new Proxy(
      {
        get [metadata]() {
          throw new Error('a private symbol must not be read');
        },
        local: () => ({ success: true }),
      },
      {
        ownKeys: (target) => {
          visits++;
          return Reflect.ownKeys(target);
        },
      },
    );
    engine.importMethods(methods);
    expect(visits).toBe(1);
    expect(engine).toHaveProperty('local');
    expect(engine).not.toHaveProperty(retired);
  });

  it('ignores caller-owned symbol metadata while visiting a marked namespace', async () => {
    const methods = {
      ...availabilityGovernor,
      get [Symbol('tods/g1/scope')]() {
        throw new Error('private symbol getter must stay unread');
      },
    };
    const engine = createEngine(true);
    engine.importMethods(methods);
    expect(engine[retired]({})).toEqual(refusal);
    engine.importMethods({ [Symbol.for('tods/g1')]: true, retained: () => ({ success: true }) });
    expect(await engine.retained({})).toMatchObject({ success: true });
  });

  it('reinstalls a refusal after a custom override without updating a different engine', async () => {
    const first = createEngine(true);
    const second = createEngine(true);
    first.importMethods(availabilityGovernor);
    second.importMethods(availabilityGovernor);
    first.importMethods(custom);
    expect(await first[retired]({})).toMatchObject({ source: 'custom' });
    expect(second[retired]({})).toEqual(refusal);
    expect(first.error).toBeUndefined();
    first.importMethods(availabilityGovernor);
    expect(first[retired]({})).toEqual(refusal);
    expect(first.error).toEqual(METHOD_REMOVED);
  });

  it('returns a named refusal from the public raw registry even without an engine', () => {
    setStateMethods(custom, false, 0, false);
    expect(getMethods()[retired]({})).toMatchObject({ source: 'custom' });
    setStateMethods(availabilityGovernor, false, 0, false);
    expect(getMethods()[retired]({})).toEqual(refusal);
    expect(setStateMethods).toHaveLength(4);
  });

  it('keeps the order of an owner and a same-name custom method for both direct calls and queues', async () => {
    const engine = createEngine(true);
    engine.importMethods({ owner: availabilityGovernor, custom }, true, 1);
    expect(await engine[retired]({})).toMatchObject({ source: 'custom' });
    expect((await engine.executionQueue([directive])).results[0]).toMatchObject({ source: 'custom' });
    engine.importMethods({ custom, owner: availabilityGovernor }, true, 1);
    expect(engine[retired]({})).toEqual(refusal);
    expect(await engine.executionQueue([directive])).toMatchObject(refusal);
  });
});
