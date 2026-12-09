import { generateEventsFromTieFormat } from '@Generators/events/generateEventsFromTieFormat';
import { resolveTieFormat, tieFormats } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// Constants
import { INSUFFICIENT_UUIDS } from '@Constants/errorConditionConstants';

// A catalogue tie format carries no collectionIds (a collectionId identifies a collection within a record), so
// generateEventsFromTieFormat mints the missing ones before validating, rather than refusing the catalogue's own
// formats.
const names = Object.keys(tieFormats);

describe('generateEventsFromTieFormat takes every catalogue tie format as published', () => {
  it('has catalogue formats to check', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('%s generates one event per collection', (name) => {
    mocksEngine.generateTournamentRecord({ setState: true });
    const tieFormat: any = resolveTieFormat(name);
    expect(tieFormat.collectionDefinitions.every((definition: any) => definition.collectionId === undefined)).toBe(
      true,
    );
    const result: any = tournamentEngine.generateEventsFromTieFormat({ tieFormat });
    expect(result.error).toBeUndefined();
    expect(result.events.length).toEqual(tieFormat.collectionDefinitions.length);
    // the caller's tieFormat is not written to
    expect(tieFormat.collectionDefinitions.every((definition: any) => definition.collectionId === undefined)).toBe(
      true,
    );
  });

  it('draws only event ids from a supplied pool, and refuses a short one', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();
    const tieFormat: any = resolveTieFormat(names[0]);
    const count = tieFormat.collectionDefinitions.length;
    const uuids = Array.from({ length: count }, (_, index) => `event-${index}`);
    const result: any = generateEventsFromTieFormat({ tournamentRecord, tieFormat, uuids });
    expect(result.events.map((event: any) => event.eventId).sort()).toEqual(uuids);

    const short: any = generateEventsFromTieFormat({ tournamentRecord, tieFormat, uuids: uuids.slice(1) });
    expect(short.error).toEqual(INSUFFICIENT_UUIDS);
  });
});
