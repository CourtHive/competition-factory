import { checkAndNotifyUnpublishTournament } from '@Mutate/publishing/checkAndNotifyUnpublishTournament';
import { checkAndUpdateSchedulingProfile } from '@Mutate/tournaments/schedulingProfile';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { isTournamentPublished } from '@Query/publishing/isTournamentPublished';
import { deleteEventsNotice } from '@Mutate/notifications/eventNotifications';
import { deleteDrawNotice } from '@Mutate/notifications/drawNotifications';
import { addTournamentTimeItem } from '@Mutate/timeItems/addTimeItem';
import { decorateResult } from '@Functions/global/decorateResult';
import { addNotice, hasTopic } from '@Global/state/globalState';

// constants and types
import { AUDIT, DELETE_PARTICIPANTS, UNPUBLISH_TOURNAMENT } from '@Constants/topicConstants';
import { ARRAY, OF_TYPE, TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { EVENT_NOT_FOUND } from '@Constants/errorConditionConstants';
import { UNGROUPED } from '@Constants/entryStatusConstants';
import { Event, Tournament } from '@Types/tournamentTypes';
import { DELETE_EVENTS } from '@Constants/auditConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { DOUBLES } from '@Constants/eventConstants';

type DeletedEventDetail = Pick<Event, 'eventName' | 'eventType' | 'category' | 'eventId' | 'gender'> & {
  tournamentId: string;
};

type DeleteEventsArgs = {
  tournamentRecord: Tournament;
  eventIds: string[];
  /** also delete the PAIR participants of a deleted DOUBLES event that no other event enters */
  removePairParticipants?: boolean;
};

export function deleteEvents(params: DeleteEventsArgs) {
  const paramCheck = checkRequiredParameters(params, [
    { [TOURNAMENT_RECORD]: true },
    { eventIds: true, [OF_TYPE]: ARRAY },
  ]);
  if (paramCheck.error) return paramCheck;

  const { removePairParticipants, tournamentRecord, eventIds } = params;

  // every eventId must name an event of the record before any event is deleted; an unknown id is refused, not skipped
  const recordEventIds = new Set((tournamentRecord.events ?? []).map((event) => event?.eventId));
  const unknownEventIds = eventIds.filter((eventId) => !recordEventIds.has(eventId));
  if (unknownEventIds.length)
    return decorateResult({ result: { error: EVENT_NOT_FOUND }, context: { eventIds: unknownEventIds } });

  // Deleting the last event with a published draw unpublishes the tournament without any unpublish
  // call, so capture the roll-up now and announce the transition below.
  const wasTournamentPublished = hasTopic(UNPUBLISH_TOURNAMENT) && isTournamentPublished(tournamentRecord);

  const auditTrail: { action: string; payload: { events: Event[] } }[] = [];
  const deletedEventDetails: DeletedEventDetail[] = [];
  const deletedEventIds: string[] = [];
  const deletedDrawIds: string[] = [];

  const activePairParticipantIds: string[] = [];
  const pairParticipantIds: string[] = [];

  tournamentRecord.events = (tournamentRecord.events ?? []).filter((event) => {
    if (eventIds.includes(event.eventId)) {
      const auditData = {
        action: DELETE_EVENTS,
        payload: { events: [event] },
      };
      auditTrail.push(auditData);
      deletedEventDetails.push({
        tournamentId: tournamentRecord.tournamentId,
        eventName: event.eventName,
        eventType: event.eventType,
        category: event.category,
        eventId: event.eventId,
        gender: event.gender,
      });
    }

    const enteredPairParticipantIds: string[] =
      event.eventType === DOUBLES
        ? ((event.entries ?? [])
            .map(({ entryStatus, participantId }) => entryStatus !== UNGROUPED && participantId)
            .filter(Boolean) as string[])
        : [];

    const deleteEvent = eventIds.includes(event.eventId);

    if (deleteEvent) {
      pairParticipantIds.push(...enteredPairParticipantIds);
      deletedEventIds.push(event.eventId);
      deletedDrawIds.push(...(event.drawDefinitions ?? []).map((drawDefinition) => drawDefinition.drawId));
    } else {
      activePairParticipantIds.push(...enteredPairParticipantIds);
    }

    return !deleteEvent;
  });

  const removedParticipantIds: string[] = [];
  if (removePairParticipants) {
    const particiapntIdsToRemove = new Set(
      pairParticipantIds.filter((participantId) => !activePairParticipantIds.includes(participantId)),
    );
    removedParticipantIds.push(...particiapntIdsToRemove);
    if (tournamentRecord.participants) {
      tournamentRecord.participants = tournamentRecord.participants.filter(
        ({ participantId }) => !particiapntIdsToRemove.has(participantId),
      );
    }
  }

  // cleanup references to eventId in schedulingProfile extension
  checkAndUpdateSchedulingProfile({ tournamentRecord });

  // Cascade delete notices so external projections drop the removed subtree.
  // DELETE_EVENT + DELETED_DRAW_IDS let a consumer cascade the events' draws (and
  // their matchUps/structures/entries) via foreign keys; DELETE_PARTICIPANTS
  // covers pair participants removed with removePairParticipants.
  if (deletedEventIds.length) {
    const tournamentId = tournamentRecord.tournamentId;
    deleteEventsNotice({ tournamentId, eventIds: deletedEventIds });
    for (const drawId of deletedDrawIds) deleteDrawNotice({ tournamentId, drawId });
    if (removedParticipantIds.length) {
      addNotice({ topic: DELETE_PARTICIPANTS, payload: { tournamentId, participantIds: removedParticipantIds } });
    }
    if (wasTournamentPublished) checkAndNotifyUnpublishTournament({ tournamentRecord });
  }

  if (auditTrail.length) {
    if (hasTopic(AUDIT)) {
      const tournamentId = tournamentRecord.tournamentId;
      addNotice({ topic: AUDIT, payload: { type: DELETE_EVENTS, tournamentId, detail: auditTrail } });
    } else {
      const timeItem = {
        itemValue: deletedEventDetails,
        itemType: DELETE_EVENTS,
      };
      addTournamentTimeItem({ tournamentRecord, timeItem });
    }
  }

  return { ...SUCCESS };
}
