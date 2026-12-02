import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { PUBLIC, PUBLISH, STATUS } from '@Constants/timeItemConstants';

const itemType = `${PUBLISH}.${STATUS}`;
const storedSeeding = (eventId: string) =>
  (tournamentEngine.getEvent({ eventId }).event?.timeItems ?? []).filter((item) => item.itemType === itemType).at(-1)
    ?.itemValue?.[PUBLIC]?.seeding;

const setup = () => {
  const {
    eventIds: [eventId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }] });
  tournamentEngine.setState(tournamentRecord);
  return eventId;
};

it('unPublishEventSeeding succeeds as a no-op for an event published without seeding', () => {
  const eventId = setup();
  expect(tournamentEngine.publishEvent({ eventId }).success).toEqual(true);
  expect(storedSeeding(eventId)).toBeUndefined();

  let result: any = tournamentEngine.unPublishEventSeeding({ eventId });
  expect(result.success).toEqual(true);
  result = tournamentEngine.unPublishEventSeeding({ eventId, stages: ['MAIN'], seedingScaleNames: ['U18'] });
  expect(result.success).toEqual(true);
  expect(storedSeeding(eventId)).toBeUndefined();
  expect(tournamentEngine.getPublishState({ eventId }).publishState?.status?.published).toEqual(true);
});

it('unPublishEventSeeding removes scale names from the stored seedingScaleNames map', () => {
  const eventId = setup();
  let result: any = tournamentEngine.publishEventSeeding({ eventId, seedingScaleNames: ['U18', 'U16'] });
  expect(result.success).toEqual(true);

  result = tournamentEngine.unPublishEventSeeding({ eventId, seedingScaleNames: ['U18'] });
  expect(result.success).toEqual(true);
  const seeding = storedSeeding(eventId);
  expect(seeding.published).toEqual(true);
  expect(Object.values(seeding.seedingScaleNames)).toEqual(['U16']);

  result = tournamentEngine.unPublishEventSeeding({ eventId, seedingScaleNames: ['U16'] });
  expect(result.success).toEqual(true);
  expect(storedSeeding(eventId).published).toEqual(false);
});
