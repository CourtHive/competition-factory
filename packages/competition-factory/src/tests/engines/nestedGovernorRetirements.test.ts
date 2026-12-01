import { withGovernorRetirements } from '@Assemblies/engines/parts/governorRetirements';
import createEngine from '@Assemblies/engines/async';
import { METHOD_REMOVED } from '@Constants/errorConditionConstants';
import { expect, it } from 'vitest';

const queryName = 'getMatchUpType';
const retired = { methods: [queryName], query: [queryName] } as const;
const supported = () => ({ success: true });

it('retains the sealed governor and query contracts when both are imported separately', async () => {
  const query = Object.freeze({ supported });
  const original = Object.freeze({ query, supported });
  const governor = withGovernorRetirements(original, retired);

  expect(Object.keys(governor)).toEqual(Object.keys(original));
  expect(Object.getPrototypeOf(governor)).toBe(Object.getPrototypeOf(original));
  expect(Object.isExtensible(governor)).toBe(false);
  expect(Object.isExtensible(governor.query)).toBe(false);
  expect(Reflect.set(governor, 'supported', supported)).toBe(false);
  expect(Reflect.defineProperty(governor, 'query', { value: query })).toBe(false);
  expect(Reflect.defineProperty(governor, 'query', { value: governor.query })).toBe(true);
  expect(Reflect.defineProperty(governor, 'supported', { value: supported })).toBe(true);
  expect(Reflect.defineProperty(governor.query, 'supported', { value: supported })).toBe(true);
  expect(Reflect.defineProperty(governor.query, 'extra', { value: supported })).toBe(false);

  for (const receiver of [governor, governor.query]) {
    const engine = createEngine(true);
    engine.importMethods(receiver);
    expect(await engine.supported({})).toEqual({ success: true });
    expect(engine[queryName]({})).toMatchObject({ error: METHOD_REMOVED, context: { method: queryName } });
  }
});

it('retains the getter when an extensible governor exposes a sealed query namespace', () => {
  const query = Object.freeze({ supported });
  const original = {
    get query() {
      return query;
    },
  };
  const governor = withGovernorRetirements(original, retired);

  expect(Object.isExtensible(governor)).toBe(true);
  expect(Object.getOwnPropertyDescriptor(governor, 'query')?.get).toBeTypeOf('function');
  expect(Reflect.set(governor, 'query', query)).toBe(false);
  expect(governor.query.supported).toBe(supported);
  expect(governor.query).not.toBe(query);
  expect(Object.keys(governor.query)).toEqual(Object.keys(query));
});

it('identifies the missing governor section when the retirement declaration names one', () => {
  expect(() => withGovernorRetirements({}, retired)).toThrow('Missing governor section: query');
  expect(() => withGovernorRetirements({ query: true }, retired)).toThrow('Missing governor section: query');
});
