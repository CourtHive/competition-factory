import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { INVALID_CATEGORY, MISSING_TIE_FORMAT } from '@Constants/errorConditionConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';

const { COLLEGE_D3 } = tieFormatConstants;

const LEVELS = ['draw', 'structure', 'matchUp'] as const;

it.each(LEVELS)('refuses an event category that a %s format cannot contain, before and after aggregation', (level) => {
  const {
    eventIds: [eventId],
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [
      {
        drawProfiles: [{ drawSize: 4, tieFormat: resolveTieFormat(COLLEGE_D3) }],
        category: { ratingType: 'WTN', ratingMin: 1, ratingMax: 40 },
        eventType: TEAM,
      },
    ],
    setState: true,
  });

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structureId = level === 'structure' ? drawDefinition.structures[0].structureId : undefined;

  // a WTN 10-20 collection on the draw's (or one structure's) own format; the event's format has none
  const added = tournamentEngine.addCollectionDefinition({
    collectionDefinition: {
      category: { ratingType: 'WTN', ratingMin: 10, ratingMax: 20 },
      matchUpFormat: 'SET1-S:TB10',
      matchUpType: SINGLES,
      matchUpValue: 1,
      matchUpCount: 1,
    },
    updateInProgressMatchUps: true,
    tieFormatName: 'With WTN 10-20',
    structureId,
    drawId,
  });
  expect(added.success).toEqual(true);

  const modifyCategory = (ratingMin: number, ratingMax: number) =>
    tournamentEngine.modifyEvent({ eventId, eventUpdates: { category: { ratingType: 'WTN', ratingMin, ratingMax } } });

  // WTN 25-40 cannot contain a WTN 10-20 collection
  expect(modifyCategory(25, 40).error).toEqual(INVALID_CATEGORY);

  expect(tournamentEngine.aggregateTieFormats().success).toEqual(true);
  const { event } = tournamentEngine.getEvent({ drawId });
  expect(event.drawDefinitions[0].tieFormat).toBeUndefined();
  expect(event.drawDefinitions[0].structures.every((structure) => !structure.tieFormat)).toBe(true);

  // the collection is now in a format the event registers; it still cannot sit under WTN 25-40
  expect(modifyCategory(25, 40).error).toEqual(INVALID_CATEGORY);
  expect(tournamentEngine.getEvent({ eventId }).event.category.ratingMin).toEqual(1);

  // a category that can contain it is accepted
  expect(modifyCategory(5, 30).success).toEqual(true);
});

it('refuses a category change while a format reference resolves to nothing', () => {
  const {
    eventIds: [eventId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [
      {
        drawProfiles: [{ drawSize: 4, tieFormat: resolveTieFormat(COLLEGE_D3) }],
        category: { ratingType: 'WTN', ratingMin: 1, ratingMax: 40 },
        eventType: TEAM,
      },
    ],
  });

  // a draw naming a format the event does not register: its collections' categories cannot be read
  const drawDefinition = tournamentRecord.events?.[0]?.drawDefinitions?.[0];
  if (!drawDefinition) throw new Error('no draw was generated');
  delete drawDefinition.tieFormat;
  drawDefinition.tieFormatId = 'unregistered';
  tournamentEngine.setState(tournamentRecord);

  const result = tournamentEngine.modifyEvent({
    eventUpdates: { category: { ratingType: 'WTN', ratingMin: 25, ratingMax: 40 } },
    eventId,
  });
  expect(result.error).toEqual(MISSING_TIE_FORMAT);
  expect(tournamentEngine.getEvent({ eventId }).event.category.ratingMin).toEqual(1);
});
