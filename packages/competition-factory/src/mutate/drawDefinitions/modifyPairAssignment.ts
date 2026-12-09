import { modifyDrawEntriesNotice, modifyEventEntriesNotice } from '@Mutate/notifications/entriesNotifications';
import { deleteParticipants, resolveParticipantRemoval } from '@Mutate/participants/deleteParticipants';
import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getPairedParticipant } from '@Query/participant/getPairedParticipant';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { addParticipant } from '@Mutate/participants/addParticipant';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { entriesKey } from '@Mutate/events/eventChangeNotice';
import { isString } from '@Tools/objects';
import { takeUUID } from '@Tools/UUID';

// constants and types
import {
  DrawDefinition,
  type Entry,
  Event,
  PositionAssignment,
  Structure,
  Participant,
  Tournament,
} from '@Types/tournamentTypes';
import { ERROR, EVENT, TOURNAMENT_RECORD, UUIDS, VALIDATE } from '@Constants/attributeConstants';
import { UNGROUPED, UNPAIRED } from '@Constants/entryStatusConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { PAIR } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { DOUBLES } from '@Constants/eventConstants';
import {
  INVALID_EVENT_TYPE,
  INVALID_PARTICIPANT,
  INVALID_PARTICIPANT_ID,
  MISSING_PARTICIPANT_ID,
} from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';

type ModifyPairAssignmentArgs = {
  /** an UNPAIRED or UNGROUPED individual entered in the event */
  replacementIndividualParticipantId: string;
  existingIndividualParticipantId: string;
  /** the PAIR participant to modify */
  participantId: string;
  tournamentRecord: Tournament;
  drawDefinition?: DrawDefinition;
  uuids?: string[];
  event: Event;
};

type ModifyPairAssignmentResult = ResultType & {
  participantOtherEntries?: boolean;
  newPairParticipantId?: string;
  participant?: Participant;
};

// the declared request
export function modifyPairAssignment(params: ModifyPairAssignmentArgs): ModifyPairAssignmentResult;
// eslint-disable-next-line no-redeclare -- overload implementation
export function modifyPairAssignment(params: ModifyPairAssignmentArgs): ModifyPairAssignmentResult {
  const paramsCheck = checkRequiredParameters(params, [
    { [EVENT]: true, [TOURNAMENT_RECORD]: true, [UUIDS]: false },
    {
      replacementIndividualParticipantId: true,
      [VALIDATE]: (value: unknown) => isString(value),
      existingIndividualParticipantId: true,
      [ERROR]: MISSING_PARTICIPANT_ID,
      participantId: true,
    },
  ]);
  const {
    replacementIndividualParticipantId,
    existingIndividualParticipantId,
    tournamentRecord,
    drawDefinition,
    participantId,
    event,
    uuids,
  } = params;
  if (paramsCheck.error) return paramsCheck;

  if (event?.eventType !== DOUBLES) return { error: INVALID_EVENT_TYPE };

  // ensure that replacementIndividualPartiicpant is UNPAIRED
  const availableIndividualParticipantIds =
    event?.entries
      ?.filter(({ entryStatus }: Entry) => ([UNGROUPED, UNPAIRED] as Entry['entryStatus'][]).includes(entryStatus))
      .map(({ participantId }: Entry) => participantId) ?? [];
  if (!availableIndividualParticipantIds.includes(replacementIndividualParticipantId)) {
    return { error: INVALID_PARTICIPANT_ID };
  }

  const participant = (tournamentRecord.participants ?? []).find(
    (participant: Participant) => participant.participantId === participantId,
  );

  // a stored PAIR without its member list is refused here, before the replacement pair is added
  if (participant?.participantType !== PAIR || !Array.isArray(participant.individualParticipantIds)) {
    return { error: INVALID_PARTICIPANT, participant };
  }
  const existingIndividualParticipantIds = participant.individualParticipantIds;
  const individualParticipantIds: string[] = [
    replacementIndividualParticipantId,
    ...existingIndividualParticipantIds.filter(
      (individualParticipantId: string) => individualParticipantId !== existingIndividualParticipantId,
    ),
  ];

  // if participant has no other entries then the pair can be destroyed
  const participantOtherEntries = (tournamentRecord.events ?? []).some(
    ({ entries, eventId, drawDefinitions }: Event) => {
      if (event.eventId === eventId) {
        return (drawDefinitions ?? []).some(({ drawId, entries }: DrawDefinition) =>
          drawId === drawDefinition?.drawId ? false : entries?.find((entry) => entry.participantId === participantId),
        );
      } else {
        return entries?.find((entry) => entry.participantId === participantId);
      }
    },
  );

  // The pair being replaced is deleted at the end when nothing else enters it. Whether that deletion would be refused
  // (the pair is still placed in a team lineup, for instance) is decided here, before the replacement pair is added,
  // against the record as it will be: this draw's positions no longer hold the pair once it is replaced.
  if (!participantOtherEntries) {
    const removal = resolveParticipantRemoval({
      tournamentRecord: withoutDraw({ tournamentRecord, eventId: event.eventId, drawId: drawDefinition?.drawId }),
      participantIds: [participantId],
    });
    if ('error' in removal) return removal;
  }

  const { participant: existingPairParticipant } = getPairedParticipant({
    participantIds: individualParticipantIds,
    tournamentRecord,
  });

  // if no existing pair participant, add new pair participant
  let newPairParticipantId;
  if (!existingPairParticipant) {
    // a supplied pool is strict (see takeUUID): an exhausted one is refused before the pair is added
    const { uuid, error } = takeUUID({ uuids });
    if (error) return { error };
    const newPairParticipant: Parameters<typeof addParticipant>[0]['participant'] = {
      participantId: uuid,
      participantRole: COMPETITOR,
      individualParticipantIds,
      participantType: PAIR,
    };
    const result = addParticipant({
      participant: newPairParticipant,
      returnParticipant: true,
      tournamentRecord,
    });
    if (result.error) return result;
    newPairParticipantId = result.participant!.participantId;
  } else {
    newPairParticipantId = existingPairParticipant.participantId;
  }
  const tournamentId = tournamentRecord.tournamentId;
  const { flightProfile } = getFlightProfile({ event });
  if (drawDefinition) {
    // modify all positionAssignments in event, drawDefinition and flight
    const flight = flightProfile?.flights?.find(({ drawId }) => drawId === drawDefinition.drawId);
    if (flight) {
      const before = entriesKey(flight.drawEntries);
      flight.drawEntries = flight.drawEntries.map((entry: Entry) =>
        entry.participantId === participantId ? { ...entry, participantId: newPairParticipantId } : entry,
      );
      // a flight's drawEntries live in the event's flight profile: changing them modifies the event
      if (entriesKey(flight.drawEntries) !== before) modifyEventNotice({ tournamentId, event });
    }

    // a draw without an entries list has no draw entries to rewrite: it no longer throws after the pair was added
    if (Array.isArray(drawDefinition.entries)) {
      const drawEntriesBefore = entriesKey(drawDefinition.entries);
      drawDefinition.entries = drawDefinition.entries.map((entry: Entry) =>
        entry.participantId === participantId ? { ...entry, participantId: newPairParticipantId } : entry,
      );
      if (entriesKey(drawDefinition.entries) !== drawEntriesBefore) {
        modifyDrawEntriesNotice({ eventId: event.eventId, drawDefinition, tournamentId });
      }
    }

    reassignPositionAssignments({ drawDefinition, participantId, newPairParticipantId, tournamentId, event });
  }

  const eventEntriesBefore = entriesKey(event.entries);
  // the replacement was found among the event's entries above: the list is there
  event.entries = (event.entries ?? []).map(
    (entry: Entry) =>
      // replace previous pair participantId with newPairParticipantid
      // remove replacmentIndividualParticipantId from event.entries
      (entry.participantId === participantId && {
        ...entry,
        participantId: newPairParticipantId,
      }) ||
      // add existingIndividualParticipantId removed from original PAIR to event.entries as UNGROUPED
      (entry.participantId === replacementIndividualParticipantId && {
        ...entry,
        participantId: existingIndividualParticipantId,
      }) ||
      entry,
  );
  if (entriesKey(event.entries) !== eventEntriesBefore) modifyEventEntriesNotice({ tournamentId, event });

  if (!participantOtherEntries) {
    const result = deleteParticipants({
      addIndividualParticipantsToEvents: false,
      participantIds: [participantId],
      tournamentRecord,
    });
    if (result.error) return result;
  }

  return { ...SUCCESS, participantOtherEntries, newPairParticipantId };
}

// a structure's own positionAssignments, or those of its child structures (round robin groups)
function positionAssignmentsKey(structure: Structure) {
  return JSON.stringify([
    positionAssignmentsOf(structure),
    structuresOf(structure)?.map((subStructure) => positionAssignmentsOf(subStructure)),
  ]);
}

// replace the PAIR in every structure's positionAssignments, announcing each structure that changed
type ReassignPositionAssignmentsArgs = {
  newPairParticipantId: string;
  drawDefinition: DrawDefinition;
  participantId: string;
  tournamentId: string;
  event: Event;
};
function reassignPositionAssignments({
  newPairParticipantId,
  drawDefinition,
  participantId,
  tournamentId,
  event,
}: ReassignPositionAssignmentsArgs) {
  const swap = (assignments: PositionAssignment[]) =>
    assignments.map((assignment) =>
      assignment.participantId === participantId ? { ...assignment, participantId: newPairParticipantId } : assignment,
    );

  // update positionAssignments for all structures within the drawDefinition
  for (const structure of drawDefinition.structures ?? []) {
    const assignmentsBefore = positionAssignmentsKey(structure);
    if ('structures' in structure && structure.structures) {
      // a container holds no positionAssignments of its own (Object.assign: the 8.0.0 form types it `never`)
      Object.assign(structure, { positionAssignments: undefined });
      for (const subStructure of structure.structures) {
        if ('positionAssignments' in subStructure && subStructure.positionAssignments) {
          subStructure.positionAssignments = swap(subStructure.positionAssignments);
        }
      }
    } else if ('positionAssignments' in structure && structure.positionAssignments) {
      structure.positionAssignments = swap(structure.positionAssignments);
    }
    if (positionAssignmentsKey(structure) !== assignmentsBefore) {
      modifyPositionAssignmentsNotice({ drawDefinition, tournamentId, structure, event });
    }
  }
}

// the record as a deletion check sees it once this draw no longer positions the replaced pair
function withoutDraw({
  tournamentRecord,
  eventId,
  drawId,
}: {
  tournamentRecord: Tournament;
  eventId: string;
  drawId?: string;
}): Tournament {
  if (!drawId) return tournamentRecord;
  const events = (tournamentRecord.events ?? []).map((event) =>
    event.eventId === eventId
      ? {
          ...event,
          drawDefinitions: event.drawDefinitions?.filter((drawDefinition) => drawDefinition.drawId !== drawId),
        }
      : event,
  );
  return { ...tournamentRecord, events };
}
