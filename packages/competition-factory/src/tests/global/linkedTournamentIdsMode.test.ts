import { unlinkTournaments } from '@Mutate/tournaments/tournamentLinks';
import { MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { afterEach, describe, expect, it } from 'vitest';

import { findExtension } from '@Helpers/extensions/findExtension';
import competitionEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants
import { LINKED_TOURNAMENTS } from '@Constants/extensionConstants';

function loadTwoTournaments() {
  competitionEngine.reset();
  const a = mocksEngine.generateTournamentRecord();
  const b = mocksEngine.generateTournamentRecord();
  competitionEngine.setTournamentRecord(a.tournamentRecord);
  competitionEngine.setTournamentRecord(b.tournamentRecord);
  return {
    tournamentIdA: a.tournamentRecord.tournamentId,
    tournamentIdB: b.tournamentRecord.tournamentId,
  };
}

function getRecord(tournamentId: string) {
  return competitionEngine.getTournament({ tournamentId })?.tournamentRecord;
}

afterEach(() => {
  competitionEngine.reset();
});

describe('stored tournament links', () => {
  it('writes links as a first-class array', () => {
    const { tournamentIdA, tournamentIdB } = loadTwoTournaments();

    competitionEngine.linkTournaments();

    const recordA: any = getRecord(tournamentIdA);
    const recordB: any = getRecord(tournamentIdB);

    expect(Array.isArray(recordA.linkedTournamentIds)).toEqual(true);
    expect(recordA.linkedTournamentIds).toContain(tournamentIdA);
    expect(recordA.linkedTournamentIds).toContain(tournamentIdB);
    expect(recordB.linkedTournamentIds).toContain(tournamentIdA);

    // Legacy extension must not be present in NATIVE-only writes.
    expect(findExtension({ element: recordA, name: LINKED_TOURNAMENTS }).extension).toBeUndefined();
    expect(findExtension({ element: recordB, name: LINKED_TOURNAMENTS }).extension).toBeUndefined();
  });

  it.each([true, false])('reads a legacy wrapper and writes native links, native field present=%s', (both) => {
    competitionEngine.reset();
    const ids = ['a', 'b'];
    for (const tournamentId of ids) {
      competitionEngine.setTournamentRecord({
        tournamentId,
        tournamentName: tournamentId,
        ...(both ? { linkedTournamentIds: ids } : {}),
        extensions: [{ name: LINKED_TOURNAMENTS, value: { tournamentIds: ids } }],
      });
    }
    expect(competitionEngine.getLinkedTournamentIds().linkedTournamentIds).toEqual({ a: ['b'], b: ['a'] });
    expect(competitionEngine.linkTournaments()).toMatchObject({ success: true });
    for (const id of ids) {
      const record = getRecord(id);
      expect(record.linkedTournamentIds).toEqual(ids);
      expect(findExtension({ element: record, name: LINKED_TOURNAMENTS }).extension).toBeUndefined();
    }
  });

  it('getLinkedTournamentIds reads NATIVE-written records correctly', () => {
    const { tournamentIdA, tournamentIdB } = loadTwoTournaments();
    competitionEngine.linkTournaments();

    const { linkedTournamentIds } = competitionEngine.getLinkedTournamentIds();
    // returns map: for each tournament, its OTHER linked ids
    expect(linkedTournamentIds[tournamentIdA]).toEqual([tournamentIdB]);
    expect(linkedTournamentIds[tournamentIdB]).toEqual([tournamentIdA]);
  });

  it('unlinkTournament removes the id and preserves remaining links', () => {
    const { tournamentIdA, tournamentIdB } = loadTwoTournaments();
    const { tournamentRecord: c } = mocksEngine.generateTournamentRecord();
    competitionEngine.setTournamentRecord(c);
    const tournamentIdC = c.tournamentId;

    competitionEngine.linkTournaments();
    competitionEngine.unlinkTournament({ tournamentId: tournamentIdC });

    const recordA: any = getRecord(tournamentIdA);
    const recordB: any = getRecord(tournamentIdB);

    expect(recordA.linkedTournamentIds).not.toContain(tournamentIdC);
    expect(recordB.linkedTournamentIds).not.toContain(tournamentIdC);
    expect(recordA.linkedTournamentIds).toContain(tournamentIdB);

    const extA = findExtension<{ tournamentIds: string[] }>({ element: recordA, name: LINKED_TOURNAMENTS }).extension;
    expect(extA).toBeUndefined();
  });

  it('unlinkTournaments clears both surfaces', () => {
    const { tournamentIdA } = loadTwoTournaments();
    competitionEngine.linkTournaments();
    competitionEngine.unlinkTournaments();

    const recordA: any = getRecord(tournamentIdA);
    expect(recordA.linkedTournamentIds).toBeUndefined();
    expect(findExtension({ element: recordA, name: LINKED_TOURNAMENTS }).extension).toBeUndefined();
  });
});

it('refuses to unlink an empty set of tournament records', () => {
  expect(unlinkTournaments({ tournamentRecords: {} }).error).toEqual(MISSING_TOURNAMENT_RECORDS);
});

it('clears a peer whose only stored link is the tournament being removed', () => {
  competitionEngine.reset();
  for (const tournamentId of ['a', 'b']) {
    competitionEngine.setTournamentRecord({ tournamentId, tournamentName: tournamentId, linkedTournamentIds: ['a'] });
  }
  expect(competitionEngine.unlinkTournament({ tournamentId: 'a' }).success).toBe(true);
  expect(getRecord('a').linkedTournamentIds).toBeUndefined();
  expect(getRecord('b').linkedTournamentIds).toBeUndefined();
});
