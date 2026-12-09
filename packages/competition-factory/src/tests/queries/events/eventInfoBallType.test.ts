import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

describe("an event's ball type in its event info", () => {
  it("is read from the event's category, where it is kept", () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [
        { ballType: 'STAGE1GREEN', category: { ageCategoryCode: 'U10' }, drawProfiles: [{ drawSize: 4 }] },
      ],
      setState: true,
    });
    const { eventData } = tournamentEngine.getEventData({ eventId });
    expect(eventData?.eventInfo.ballType).toEqual('STAGE1GREEN');
    const { allEventData } = tournamentEngine.getAllEventData();
    expect(allEventData?.eventsData?.[0]?.ballType).toEqual('STAGE1GREEN');
    const { tournamentInfo } = tournamentEngine.getTournamentInfo();
    expect(tournamentInfo?.eventInfo?.[0]?.ballType).toEqual('STAGE1GREEN');
  });

  it('is read from the event itself for a record that keeps it there, as 7.x mocks wrote it', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ drawProfiles: [{ drawSize: 4 }] }],
    });
    const [event] = tournamentRecord.events ?? [];
    Object.assign(event, { ballType: 'STAGE2ORANGE' });
    tournamentEngine.setState(tournamentRecord);
    const { eventData } = tournamentEngine.getEventData({ eventId: event.eventId });
    expect(eventData?.eventInfo.ballType).toEqual('STAGE2ORANGE');
  });
});
