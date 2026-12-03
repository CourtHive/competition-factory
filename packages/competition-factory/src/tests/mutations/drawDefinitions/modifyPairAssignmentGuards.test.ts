import { modifyPairAssignment } from '@Mutate/drawDefinitions/modifyPairAssignment';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants and types
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { DIRECT_ACCEPTANCE, UNGROUPED } from '@Constants/entryStatusConstants';
import { DOUBLES_EVENT } from '@Constants/eventConstants';
import type { Event, Tournament } from '@Types/tournamentTypes';

// a DOUBLES event with one PAIR and one UNGROUPED individual entered, and no draws
function doublesEventWithoutDraws() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 4, participantType: PAIR },
  });
  const participants = tournamentRecord.participants ?? [];
  const pair = participants.find(({ participantType }) => participantType === PAIR)!;
  const replacement = participants.find(
    ({ participantType, participantId }) =>
      participantType === INDIVIDUAL && !pair.individualParticipantIds?.includes(participantId),
  )!;
  const event = {
    eventId: 'doublesEvent',
    eventType: DOUBLES_EVENT,
    entries: [
      { participantId: pair.participantId, entryStatus: DIRECT_ACCEPTANCE },
      { participantId: replacement.participantId, entryStatus: UNGROUPED },
    ],
  } as Event;
  return { tournamentRecord, event, pair, replacement };
}

it('modifies a pair assignment when the event has no drawDefinitions', () => {
  const { tournamentRecord, event, pair, replacement } = doublesEventWithoutDraws();
  tournamentRecord.events = [event];

  const result = modifyPairAssignment({
    existingIndividualParticipantId: pair.individualParticipantIds![0],
    replacementIndividualParticipantId: replacement.participantId,
    participantId: pair.participantId,
    tournamentRecord: tournamentRecord as Tournament,
    event,
  });
  expect(result.success).toEqual(true);
  expect(result.participantOtherEntries).toEqual(false);
  expect(event.entries?.map(({ participantId }) => participantId)).toContain(result.newPairParticipantId);
});

it('modifies a pair assignment when the record has no events', () => {
  const { tournamentRecord, event, pair, replacement } = doublesEventWithoutDraws();
  delete tournamentRecord.events;

  const result = modifyPairAssignment({
    existingIndividualParticipantId: pair.individualParticipantIds![0],
    replacementIndividualParticipantId: replacement.participantId,
    participantId: pair.participantId,
    tournamentRecord: tournamentRecord as Tournament,
    event,
  });
  expect(result.success).toEqual(true);
  expect(result.participantOtherEntries).toEqual(false);
});
