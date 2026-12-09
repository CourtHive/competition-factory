import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { PUBLISH, STATUS } from '@Constants/timeItemConstants';

it('publishing stages writes no stage key for a structure stored without a stage', () => {
  const {
    eventIds: [eventId],
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });

  // a stored structure may omit its stage
  const structure = tournamentRecord.events?.[0]?.drawDefinitions?.[0]?.structures?.[0];
  if (!structure) throw new Error('no structure was generated');
  delete structure.stage;
  tournamentEngine.setState(tournamentRecord);

  const result = tournamentEngine.publishEvent({
    drawDetails: { [drawId]: { stagesToAdd: [QUALIFYING] } },
    eventId,
  });
  expect(result.success).toEqual(true);

  const { event } = tournamentEngine.getEvent({ eventId });
  const publish = event.timeItems.find(({ itemType }) => itemType === `${PUBLISH}.${STATUS}`);
  const stageDetails = Object.values<any>(publish.itemValue)[0].drawDetails[drawId].stageDetails;
  expect(Object.keys(stageDetails)).toEqual([QUALIFYING]);
  expect(stageDetails[QUALIFYING]).toEqual({ published: true });
  expect(stageDetails[MAIN]).toBeUndefined();
});
