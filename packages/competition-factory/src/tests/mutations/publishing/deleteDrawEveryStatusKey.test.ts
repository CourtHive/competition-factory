import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { PUBLIC, PUBLISH, STATUS } from '@Constants/timeItemConstants';

const INTERNAL = 'INTERNAL';

const eventPublishItemValue = (eventId: string) =>
  tournamentEngine
    .getEvent({ eventId })
    .event.timeItems?.filter(({ itemType }: any) => itemType === `${PUBLISH}.${STATUS}`)
    .at(-1)?.itemValue;

function setup() {
  const eventId = 'event1';
  mocksEngine.generateTournamentRecord({
    eventProfiles: [
      {
        eventId,
        drawProfiles: [
          { drawSize: 8, drawId: 'draw1' },
          { drawSize: 8, drawId: 'draw2' },
        ],
      },
    ],
    setState: true,
  });
  return { eventId, deletedDrawId: 'draw1', keptDrawId: 'draw2' };
}

it('a deleted draw leaves the published draws under every status key, in one write', () => {
  const { eventId, deletedDrawId, keptDrawId } = setup();

  let result: any = tournamentEngine.publishEvent({ eventId });
  expect(result.success).toEqual(true);
  result = tournamentEngine.publishEvent({ eventId, status: INTERNAL });
  expect(result.success).toEqual(true);

  // CONTROL: both draws are published under both keys before the deletion
  for (const status of [PUBLIC, INTERNAL]) {
    const { publishState } = tournamentEngine.getPublishState({ eventId, status });
    expect(publishState.status.publishedDrawIds).toEqual([deletedDrawId, keptDrawId]);
  }

  const timeItemsBefore = tournamentEngine.getEvent({ eventId }).event.timeItems.length;
  result = tournamentEngine.deleteDrawDefinitions({ eventId, drawIds: [deletedDrawId] });
  expect(result.success).toEqual(true);

  for (const status of [PUBLIC, INTERNAL]) {
    const { publishState } = tournamentEngine.getPublishState({ eventId, status });
    expect(publishState.status.publishedDrawIds).toEqual([keptDrawId]);
    expect(publishState[deletedDrawId]).toBeUndefined();

    const { eventData } = tournamentEngine.getEventData({ eventId, usePublishState: true, status });
    expect(eventData.drawsData.map(({ drawId }: any) => drawId)).toEqual([keptDrawId]);

    expect(Object.keys(eventPublishItemValue(eventId)[status].drawDetails)).toEqual([keptDrawId]);
  }

  // one publish-status write replaced the prior value: the event holds no more time items than before
  expect(tournamentEngine.getEvent({ eventId }).event.timeItems.length).toEqual(timeItemsBefore);
});

it('a draw published only under INTERNAL leaves INTERNAL and leaves PUBLIC as it was', () => {
  const { eventId, deletedDrawId, keptDrawId } = setup();

  tournamentEngine.publishEvent({ eventId, drawIdsToAdd: [keptDrawId] });
  tournamentEngine.publishEvent({ eventId, status: INTERNAL });
  const publicBefore = eventPublishItemValue(eventId)[PUBLIC];

  const result: any = tournamentEngine.deleteDrawDefinitions({ eventId, drawIds: [deletedDrawId] });
  expect(result.success).toEqual(true);

  const itemValue = eventPublishItemValue(eventId);
  expect(Object.keys(itemValue[INTERNAL].drawDetails)).toEqual([keptDrawId]);
  expect(itemValue[PUBLIC]).toEqual(publicBefore);
});

it('display settings keyed by a deleted draw leave every status key', () => {
  const { eventId, deletedDrawId, keptDrawId } = setup();
  const displaySettings = {
    draws: { [deletedDrawId]: { scheduleDetails: [] }, [keptDrawId]: { scheduleDetails: [] } },
  };

  let result: any = tournamentEngine.setEventDisplay({ eventId, displaySettings });
  expect(result.success).toEqual(true);
  result = tournamentEngine.setEventDisplay({ eventId, displaySettings, status: INTERNAL });
  expect(result.success).toEqual(true);

  result = tournamentEngine.deleteDrawDefinitions({ eventId, drawIds: [deletedDrawId] });
  expect(result.success).toEqual(true);

  const itemValue = eventPublishItemValue(eventId);
  for (const status of [PUBLIC, INTERNAL]) {
    expect(Object.keys(itemValue[status].displaySettings.draws)).toEqual([keptDrawId]);
  }
});
