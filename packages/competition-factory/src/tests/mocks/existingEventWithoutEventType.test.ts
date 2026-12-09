import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, test } from 'vitest';

// constants and types
import { INVALID_EVENT_TYPE } from '@Constants/errorConditionConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { SINGLES } from '@Constants/eventConstants';
import type { Event } from '@Types/tournamentTypes';

// an existing event given drawProfiles by modifyTournamentRecord draws from the tournament's own participants
function drawForExistingEvent(eventType?: Event['eventType']) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 32 } });
  const event: Event = { eventId: 'existing', eventName: 'Existing' };
  if (eventType) event.eventType = eventType;
  tournamentRecord.events = [event];

  const result = mocksEngine.modifyTournamentRecord({
    eventProfiles: [{ eventId: 'existing', drawProfiles: [{ drawSize: 8 }] }],
    tournamentRecord,
  });

  tournamentEngine.setState(tournamentRecord);
  const { event: drawnEvent } = tournamentEngine.getEvent({ eventId: 'existing' });
  const positionAssignments = drawnEvent?.drawDefinitions?.[0]?.structures?.[0]?.positionAssignments ?? [];
  const participantTypes = new Set(
    (drawnEvent?.entries ?? []).map(
      (entry) => tournamentRecord.participants?.find((p) => p.participantId === entry.participantId)?.participantType,
    ),
  );

  return {
    assigned: positionAssignments.filter((assignment) => assignment.participantId).length,
    drawsCount: drawnEvent?.drawDefinitions?.length ?? 0,
    entries: drawnEvent?.entries?.length ?? 0,
    participantTypes: [...participantTypes],
    error: result.error,
  };
}

test('drawProfiles for an existing event that states no eventType are refused, not drawn empty', () => {
  // control: the event states SINGLES, and its draw is filled from the tournament's participants
  expect(drawForExistingEvent(SINGLES)).toEqual({
    participantTypes: [INDIVIDUAL],
    error: undefined,
    drawsCount: 1,
    assigned: 8,
    entries: 8,
  });

  // no eventType: no participant can be chosen or entered, so nothing is generated
  expect(drawForExistingEvent()).toEqual({
    error: INVALID_EVENT_TYPE,
    participantTypes: [],
    drawsCount: 0,
    assigned: 0,
    entries: 0,
  });
});
