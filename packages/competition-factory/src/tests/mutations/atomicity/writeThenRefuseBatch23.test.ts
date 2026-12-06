import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES, MISSING_PARTICIPANT_ID } from '@Constants/errorConditionConstants';

const positions = (eventId: string) =>
  Object.fromEntries(
    tournamentEngine
      .getEvent({ eventId })
      .event.entries.map(({ participantId, entryPosition }) => [participantId, entryPosition]),
  );

describe('a refused call leaves the record as it was', () => {
  it('setEntryPositions refuses an invalid later position before changing any entry', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ participantsProfile: { participantsCount: 4 } }],
      setState: true,
    });
    const before = positions(eventId);
    const [first, second] = Object.keys(before);

    let result: any = tournamentEngine.setEntryPositions({
      entryPositions: [
        { participantId: first, entryPosition: 3 },
        { participantId: second, entryPosition: 1.5 },
      ],
      eventId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(positions(eventId)).toEqual(before);

    result = tournamentEngine.setEntryPositions({
      entryPositions: [{ participantId: first, entryPosition: 3 }, { entryPosition: 2 }],
      eventId,
    });
    expect(result.error).toEqual(MISSING_PARTICIPANT_ID);
    expect(positions(eventId)).toEqual(before);
  });

  it('modifyEvent refuses an invalid entry profile before applying the dates of the same request', () => {
    const {
      eventIds: [eventId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ participantsProfile: { participantsCount: 4 } }],
      setState: true,
    });
    const { startDate, endDate } = tournamentEngine.getEvent({ eventId }).event;

    const result: any = tournamentEngine.modifyEvent({
      eventUpdates: {
        startDate: tournamentRecord.startDate,
        endDate: tournamentRecord.startDate,
        entryProfile: { notAKnownKey: 1 } as any,
      },
      eventId,
    });
    expect(result.error).toBeDefined();

    const event = tournamentEngine.getEvent({ eventId }).event;
    expect(event.startDate).toEqual(startDate);
    expect(event.endDate).toEqual(endDate);
  });
});
