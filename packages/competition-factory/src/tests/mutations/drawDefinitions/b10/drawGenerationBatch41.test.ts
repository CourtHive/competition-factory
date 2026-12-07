import { validateAndDeriveDrawValues } from '@Generators/drawDefinitions/validateAndDeriveDrawValues';
import { getGenerators } from '@Generators/drawDefinitions/getGenerators';
import tieFormatDefaults from '@Helpers/tieFormats/tieFormatDefaults';
import { getAllowedDrawTypes } from '@Query/tournaments/allowedTypes';
import { getDrawFormat } from '@Generators/drawDefinitions/getDrawFormat';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES, MISSING_DRAW_SIZE, MISSING_STRUCTURE_ID } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_DRAWS, POLICY_TYPE_FEED_IN } from '@Constants/policyConstants';
import { MAIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

const FORMAT = 'SET3-S:6/TB7';

describe('draw size derivation', () => {
  it('counts direct entries whose status is omitted', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 8 },
    });
    tournamentEngine.setState(tournamentRecord);
    const participantIds = tournamentRecord.participants!.map((p: any) => p.participantId);
    let result: any = tournamentEngine.addEvent({ event: { eventName: 'E', eventType: SINGLES } });
    const eventId = result.event.eventId;
    const drawEntries = participantIds.map((participantId: string) => ({ participantId, entryStage: MAIN }));

    result = tournamentEngine.generateDrawDefinition({ eventId, drawEntries });
    expect(result.error).toBeUndefined();
    expect(result.drawDefinition.structures[0].matchUps.length).toEqual(7);
  });

  it('reports a missing draw size when there is neither a size nor entries', () => {
    let result: any = validateAndDeriveDrawValues({ eventEntries: [] } as any);
    expect(result.error).toEqual(MISSING_DRAW_SIZE);
  });
});

describe('allowed draw types by category', () => {
  it('generates a draw type the category lists', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ category: { categoryName: 'U18' }, participantsProfile: { participantsCount: 8 } }],
      policyDefinitions: {
        [POLICY_TYPE_DRAWS]: { allowedDrawTypes: [{ drawType: SINGLE_ELIMINATION, categoryNames: ['U18'] }] },
      },
    });
    tournamentEngine.setState(tournamentRecord);
    const eventId = tournamentRecord.events![0]!.eventId;
    expect(tournamentRecord.events![0]!.category?.categoryName).toEqual('U18');
    let result: any = getAllowedDrawTypes({ tournamentRecord, categoryName: 'U18' });
    expect(result.map((d: any) => d.drawType)).toContain(SINGLE_ELIMINATION);

    result = tournamentEngine.generateDrawDefinition({ eventId, drawType: SINGLE_ELIMINATION, drawSize: 8 });
    expect(result.error).toBeUndefined();
    expect(result.drawDefinition).toBeDefined();
  });
});

describe('draw format scope', () => {
  it('keeps a requested doubles match-up type when the format equals the singles event format', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 8 },
    });
    tournamentEngine.setState(tournamentRecord);
    let result: any = tournamentEngine.addEvent({
      event: { eventName: 'E', eventType: SINGLES, matchUpFormat: FORMAT },
    });
    const eventId = result.event.eventId;

    result = tournamentEngine.generateDrawDefinition({
      matchUpFormat: FORMAT,
      matchUpType: DOUBLES,
      drawSize: 4,
      eventId,
    });
    expect(result.error).toBeUndefined();
    expect(result.drawDefinition.matchUpType).toEqual(DOUBLES);
  });

  it('refuses both a match format and a team format for singles', () => {
    const tieFormat = tieFormatDefaults({});
    let result: any = getDrawFormat({
      matchUpFormat: FORMAT,
      matchUpType: SINGLES,
      eventType: SINGLES,
      tieFormat: tieFormat as any,
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.tieFormat).toBeUndefined();
  });
});

describe('qualifying added to an existing draw', () => {
  it('returns the missing-structure error for an empty qualifying group', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 16 }] });
    tournamentEngine.setState(tournamentRecord);
    const before = tournamentEngine.getEvent({ drawId }).drawDefinition;

    let result: any = tournamentEngine.generateDrawDefinition({
      qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [] }],
      drawId,
      eventId,
    });
    expect(result.error).toEqual(MISSING_STRUCTURE_ID);
    expect(tournamentEngine.getEvent({ drawId }).drawDefinition).toEqual(before);
  });
});

describe('four-player generator setup', () => {
  it('reads an attached feed-from-final policy as the explicit one is read', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      policyDefinitions: { [POLICY_TYPE_FEED_IN]: { feedFromMainFinal: true } },
    });
    const attached: any = { drawSize: 4, tournamentRecord };
    getGenerators(attached);
    const explicit: any = {
      drawSize: 4,
      policyDefinitions: { [POLICY_TYPE_FEED_IN]: { feedFromMainFinal: true } },
    };
    getGenerators(explicit);
    expect(explicit.skipRounds).toEqual(0);
    expect(attached.skipRounds).toEqual(0);
  });
});
