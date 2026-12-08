import { getAssignedParticipantIds } from '@Query/drawDefinition/getAssignedParticipantIds';
import { modifyDrawEntriesNotice } from '@Mutate/notifications/entriesNotifications';
import { refreshEntryPositions } from '@Mutate/entries/refreshEntryPositions';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { writeAdHocRosters } from '@Mutate/structures/adHocRoster';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { entriesKey } from '@Mutate/events/eventChangeNotice';
import { overlap } from '@Tools/arrays';

// constants
import type { DrawDefinition, Entry, Event, StageTypeUnion, Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  MISSING_EVENT,
  MISSING_PARTICIPANT_IDS,
  MISSING_DRAW_ID,
  EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT,
} from '@Constants/errorConditionConstants';

type RemoveDrawEntriesArgs = {
  autoEntryPositions?: boolean;
  tournamentRecord: Tournament;
  participantIds: string[];
  drawDefinition: DrawDefinition;
  disableNotice?: boolean;
  drawId: string;
  stages?: StageTypeUnion[];
  event: Event;
};
export function removeDrawEntries({
  autoEntryPositions = true,
  tournamentRecord,
  participantIds,
  drawDefinition,
  disableNotice,
  drawId,
  stages,
  event,
}: RemoveDrawEntriesArgs) {
  if (!event) return { error: MISSING_EVENT };
  if (!drawId) return { error: MISSING_DRAW_ID };
  if (!participantIds?.length) return { error: MISSING_PARTICIPANT_IDS };

  const assignedParticipantIds =
    getAssignedParticipantIds({
      drawDefinition,
      stages,
    }).assignedParticipantIds ?? [];
  const someAssignedParticipantIds = overlap(assignedParticipantIds, participantIds);

  if (someAssignedParticipantIds) return { error: EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT };

  const filterEntry = (entry: Entry) => {
    const entryId = entry.participantId;
    return !participantIds.includes(entryId);
  };

  const { flightProfile } = getFlightProfile({ event });
  const flight = flightProfile?.flights?.find((flight) => flight.drawId === drawId);
  if (flight?.drawEntries) {
    const before = entriesKey(flight.drawEntries);
    flight.drawEntries = flight.drawEntries.filter(filterEntry);
    if (autoEntryPositions) {
      flight.drawEntries = refreshEntryPositions({
        entries: flight.drawEntries,
      });
    }
    // a flight's drawEntries live in the event's flight profile: changing them modifies the event
    if (!disableNotice && entriesKey(flight.drawEntries) !== before) {
      modifyEventNotice({ tournamentId: tournamentRecord?.tournamentId, event });
    }
  }

  if (drawDefinition?.entries) {
    const before = drawDefinition.entries.length;
    drawDefinition.entries = drawDefinition.entries.filter(filterEntry);
    if (autoEntryPositions) {
      drawDefinition.entries = refreshEntryPositions({
        entries: drawDefinition.entries,
      });
    }
    if (!disableNotice && drawDefinition.entries.length !== before) {
      modifyDrawEntriesNotice({
        drawDefinition,
        tournamentId: tournamentRecord?.tournamentId,
        eventId: event?.eventId,
      });
    }
    // a participant no longer entered leaves the draw's ad hoc rosters (`writeAdHocRoster`)
    const { changed } = writeAdHocRosters({
      tournamentRecord,
      drawDefinition,
      event,
      removeParticipantIds: participantIds,
    });
    if (!disableNotice && changed) modifyDrawNotice({ drawDefinition });
  }

  return { ...SUCCESS };
}
