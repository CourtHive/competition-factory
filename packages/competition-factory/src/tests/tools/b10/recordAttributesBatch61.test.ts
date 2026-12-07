import { processAccessors } from '@Query/drawDefinition/processAccessors';
import { getAccessorValue } from '@Tools/getAccessorValue';
import { attributeFilter } from '@Tools/attributeFilter';
import { policyComposer } from '@Global/policyComposer';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { deepMerge } from '@Tools/deepMerge';
import * as tools from '@Assemblies/tools';
import { describe, expect, it } from 'vitest';

describe('attributeFilter', () => {
  it('an OR template selects each named leaf field', () => {
    const source = { teamId: 'team-1', teamName: 'Aces', secret: 'hidden' };
    const result: any = attributeFilter({ source, template: { 'teamId||teamName': true } });
    expect(result).toEqual({ teamId: 'team-1', teamName: 'Aces' });
  });

  it('a root-level exclusion gives the same result whatever the field order', () => {
    const template = { participantName: true, participantType: ['INDIVIDUAL'] };
    const nameFirst: any = attributeFilter({ source: { participantName: 'A', participantType: 'PAIR' }, template });
    const typeFirst: any = attributeFilter({ source: { participantType: 'PAIR', participantName: 'A' }, template });
    expect(nameFirst).toEqual(typeFirst);
    expect(nameFirst).toEqual({});

    const kept: any = attributeFilter({ source: { participantName: 'A', participantType: 'INDIVIDUAL' }, template });
    expect(kept).toEqual({ participantName: 'A', participantType: 'INDIVIDUAL' });
  });
});

describe('getAccessorValue', () => {
  it('a missing intermediate key finds nothing on another object', () => {
    const result: any = getAccessorValue({ element: { b: { c: 5 } }, accessor: 'a.b.c' });
    expect(result.value).toBeUndefined();
    expect(result.values).toBeUndefined();
  });

  it('a present 0, false or empty string is a value', () => {
    for (const present of [0, false, '']) {
      const result: any = getAccessorValue({ element: { a: { b: present } }, accessor: 'a.b' });
      expect(result.value).toBe(present);
      expect(result.values).toEqual([present]);
    }
    const listed: any = getAccessorValue({ element: { list: [{ v: 0 }, { v: 3 }] }, accessor: 'list.v' });
    expect(listed.value).toBe(0);
    expect(listed.values).toEqual([0, 3]);
  });
});

describe('deepMerge', () => {
  it('the policy composer takes an incoming 0, false or empty string', () => {
    const built: any = policyComposer('TEST_POLICY')
      .extend({ profile: { count: 5, enabled: true, label: 'x' } })
      .extend({ profile: { count: 0, enabled: false, label: '' } })
      .build();
    expect(built.TEST_POLICY.profile).toEqual({ count: 0, enabled: false, label: '' });
  });

  it('array-merge mode replaces a list with an object instead of throwing', () => {
    let result: any = deepMerge({ list: [1, 2] }, { list: { a: 1 } }, true);
    expect(result).toEqual({ list: { a: 1 } });
    result = deepMerge({ list: [1, 2] }, { list: [2, 3] }, true);
    expect(result).toEqual({ list: [1, 2, 3] });
  });
});

describe('extensions converted to attributes', () => {
  it('getTournament and getState keep false, 0 and empty string', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();
    tournamentRecord.extensions = [
      { name: 'flag', value: false },
      { name: 'count', value: 0 },
      { name: 'note', value: '' },
    ];
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.getTournament({ convertExtensions: true });
    expect(result.tournamentRecord._flag).toBe(false);
    expect(result.tournamentRecord._count).toBe(0);
    expect(result.tournamentRecord._note).toBe('');

    result = tournamentEngine.getState({ convertExtensions: true });
    const record = result.tournamentRecords[tournamentRecord.tournamentId];
    expect(record._flag).toBe(false);
    expect(record._count).toBe(0);
    expect(record._note).toBe('');
  });
});

describe('makeDeepCopy', () => {
  it('a root Date becomes an ISO string, as a nested Date does', () => {
    const when = new Date('2026-10-17T12:00:00Z');
    const nested: any = tools.makeDeepCopy({ when }, false, true);
    expect(nested.when).toBe(when.toISOString());
    const root: any = tools.makeDeepCopy(when, false, true);
    expect(root).toBe(when.toISOString());
  });
});

describe('definedAttributes', () => {
  it('a top-level array stays an array', () => {
    const pairings = [
      ['a', 'd'],
      ['b', 'c'],
    ];
    let result: any = tools.definedAttributes(pairings);
    expect(Array.isArray(result)).toBe(true);
    expect(result).toEqual(pairings);

    result = tools.definedAttributes([{ a: 1, b: undefined, c: null }]);
    expect(Array.isArray(result)).toBe(true);
    expect(result).toEqual([{ a: 1 }]);
  });
});

describe('processAccessors', () => {
  it('keeps a points value of 0', () => {
    const value = { participants: [{ points: 0 }, { points: 12 }, { points: 104 }] };
    const result: any = processAccessors({ accessors: ['participants', 'points'], value });
    expect(result).toEqual([0, 12, 104]);
    expect(processAccessors({ accessors: ['points'], value: { points: 0 } })).toEqual([0]);
  });
});
