import { describe, expect, it } from 'vitest';

import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import asyncGlobalState from '@Server/providers/factory/engines/asyncGlobalState';
import syncGlobalState from '@Global/state/syncGlobalState';
import asyncEngine from '@Engines/asyncEngine';
import {
  getProvider,
  setMethods,
  setStateProvider,
  setSchemaWriteMode,
  getSchemaWriteMode,
  writeNativeEnabled,
  writeLegacyEnabled,
} from '@Global/state/globalState';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { BRIDGE, LEGACY, NATIVE } from '@Constants/schemaWriteModeConstants';
import { INVALID_VALUES, METHOD_REMOVED } from '@Constants/errorConditionConstants';

const TALLY_NAME = 'tally';
const TALLY_VALUE = { wins: 2, losses: 1 };

const removed = (method: string) => ({
  error: METHOD_REMOVED,
  context: { method, migration: expect.stringContaining('/migration-8.0.0#') },
});

it.each([NATIVE, BRIDGE, LEGACY, undefined, 'bogus'])('refuses mode selection with %s', (mode) => {
  expect(tournamentEngine.schemaWriteMode(mode)).toMatchObject(removed('schemaWriteMode'));
  expect(setSchemaWriteMode(mode)).toMatchObject(removed('setSchemaWriteMode'));
  expect(tournamentEngine.getSchemaWriteMode()).toMatchObject(removed('getSchemaWriteMode'));
  expect(getSchemaWriteMode()).toMatchObject(removed('getSchemaWriteMode'));
  expect(tournamentEngine.inspect().schemaWriteMode).toBe(NATIVE);
  expect(writeNativeEnabled()).toBe(true);
  expect(writeLegacyEnabled()).toBe(false);
});

it.each(['schemaWriteMode', 'getSchemaWriteMode'])('refuses named dispatch of %s', (method) => {
  expect(tournamentEngine.executionQueue([{ method }])).toMatchObject(removed(method));
  expect(tournamentEngine.execute({ method })).toMatchObject(removed(method));
});

it('refuses mode selection when the provider cannot install local methods', () => {
  const previous = getProvider();
  setStateProvider({ ...syncGlobalState, setMethods: undefined });
  try {
    expect(setMethods({ schemaWriteMode: () => LEGACY })).toEqual({
      error: INVALID_VALUES,
      info: 'provider has no setMethods',
    });
    expect(tournamentEngine.schemaWriteMode(LEGACY)).toMatchObject(removed('schemaWriteMode'));
    expect(tournamentEngine.inspect().schemaWriteMode).toBe(NATIVE);
  } finally {
    setStateProvider(previous);
  }
});

it('refuses the retired names on the asynchronous engine', async () => {
  setStateProvider(asyncGlobalState);
  try {
    await asyncGlobalState.runWithInstanceState(async () => {
      expect(await asyncEngine.schemaWriteMode(BRIDGE)).toMatchObject(removed('schemaWriteMode'));
      expect(await asyncEngine.getSchemaWriteMode()).toMatchObject(removed('getSchemaWriteMode'));
      for (const method of ['schemaWriteMode', 'getSchemaWriteMode']) {
        expect(await asyncEngine.executionQueue([{ method }])).toMatchObject(removed(method));
      }
    });
  } finally {
    setStateProvider(syncGlobalState);
  }
});

describe('NATIVE mode', () => {
  it('writes only the first-class attribute and removes any stale legacy extension', () => {
    const element: any = {};

    setFirstClassOrExtension({
      element,
      attribute: 'tally',
      name: TALLY_NAME,
      value: TALLY_VALUE,
      creationTime: false,
    });

    expect(element.tally).toEqual(TALLY_VALUE);
    expect(element.extensions).toBeUndefined();

    // pre-existing legacy extension on the same name must be cleaned up
    const seeded: any = { extensions: [{ name: TALLY_NAME, value: { wins: 0, losses: 0 } }] };
    setFirstClassOrExtension({
      element: seeded,
      attribute: 'tally',
      name: TALLY_NAME,
      value: TALLY_VALUE,
      creationTime: false,
    });

    expect(seeded.tally).toEqual(TALLY_VALUE);
    expect(seeded.extensions.some((ext: any) => ext.name === TALLY_NAME)).toEqual(false);
  });

  it('deleting via undefined value removes both surfaces', () => {
    const element: any = {
      tally: TALLY_VALUE,
      extensions: [{ name: TALLY_NAME, value: TALLY_VALUE }],
    };

    setFirstClassOrExtension({ element, attribute: 'tally', name: TALLY_NAME, value: undefined });

    expect(element.tally).toBeUndefined();
    expect(element.extensions.some((ext: any) => ext.name === TALLY_NAME)).toEqual(false);
  });
});

it.each([BRIDGE, LEGACY])('a refused %s selector leaves writes native', (mode) => {
  const element = { extensions: [{ name: TALLY_NAME, value: { wins: 0, losses: 0 } }] };
  expect(setSchemaWriteMode(mode)).toMatchObject(removed('setSchemaWriteMode'));
  setFirstClassOrExtension({ element, attribute: 'tally', name: TALLY_NAME, value: TALLY_VALUE });
  expect(element).toMatchObject({ tally: TALLY_VALUE, extensions: [] });
});

describe('firstClassOrExtension read helper', () => {
  it('prefers the first-class attribute when both are present', () => {
    const element = {
      tally: { wins: 5 },
      extensions: [{ name: TALLY_NAME, value: { wins: 999 } }],
    };
    expect(firstClassOrExtension({ element, attribute: 'tally', name: TALLY_NAME })).toEqual({ wins: 5 });
  });

  it('falls back to the legacy extension when the first-class attribute is missing', () => {
    const element = {
      extensions: [{ name: TALLY_NAME, value: TALLY_VALUE }],
    };
    expect(firstClassOrExtension({ element, attribute: 'tally', name: TALLY_NAME })).toEqual(TALLY_VALUE);
  });

  it('returns undefined when neither surface holds a value', () => {
    expect(firstClassOrExtension({ element: {}, attribute: 'tally', name: TALLY_NAME })).toBeUndefined();
  });
});

it('reads a stored bridge record and promotes a stored legacy value on its next write', () => {
  const previous = { wins: 0, losses: 0 };
  const legacy = { extensions: [{ name: TALLY_NAME, value: previous }] };
  const bridge = { ...legacy, tally: TALLY_VALUE };
  const read = (element: typeof legacy) => firstClassOrExtension({ element, attribute: 'tally', name: TALLY_NAME });
  expect(read(legacy)).toEqual(previous);
  expect(read(bridge)).toEqual(TALLY_VALUE);
  setFirstClassOrExtension({ element: legacy, attribute: 'tally', name: TALLY_NAME, value: TALLY_VALUE });
  expect(read(legacy)).toEqual(TALLY_VALUE);
  expect(legacy.extensions).toEqual([]);
});
