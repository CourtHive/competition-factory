import { coercePersonSex, isUnrecognizedSex, UNRECOGNIZED_SEX_INFO } from '@Helpers/coercedSex';
import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { retiredParticipantCheck } from '@Query/participants/individualMerge/aliases';
import { addNotice } from '@Global/state/globalState';
import { xa } from '@Tools/extractAttributes';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { deepMerge } from '@Tools/deepMerge';
import { isObject } from '@Tools/objects';

// constants and types
import { participantTypes } from '@Constants/participantConstants';
import {
  INVALID_PARTICIPANT_TYPE,
  INVALID_VALUES,
  MISSING_PARTICIPANT_ROLE,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';
import { PARTICIPANT_ID } from '@Constants/attributeConstants';
import { ADD_PARTICIPANTS } from '@Constants/topicConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { Participant, Tournament } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';

type MergeParticipantsArgs = {
  participants?: Participant[];
  tournamentRecord: Tournament;
  arraysToMerge?: string[];
};
export function mergeParticipants({
  participants: incomingParticipants = [] as Participant[],
  tournamentRecord,
  arraysToMerge,
}: MergeParticipantsArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  const incomplete = incompleteParticipant(incomingParticipants, tournamentRecord);
  if (incomplete) return incomplete;
  const retired = retiredParticipantCheck(
    tournamentRecord,
    incomingParticipants.map((p) => p.participantId).filter(Boolean),
  );
  if (retired) return retired;

  // Checked before anything is merged, so one bad person refuses the whole merge
  // rather than leaving the record half-written.
  const unrecognizedSex = incomingParticipants.find((p) => isUnrecognizedSex(p?.person?.sex));
  if (unrecognizedSex) {
    return {
      error: INVALID_VALUES,
      info: UNRECOGNIZED_SEX_INFO,
      context: { participantId: unrecognizedSex.participantId, sex: unrecognizedSex.person?.sex },
    };
  }
  tournamentRecord.participants ??= [];

  // the caller's participants are never written to or stored: copies are coerced, merged and stored
  const participantCopies: Participant[] = incomingParticipants.map((p) => makeDeepCopy(p, false, true));
  participantCopies.forEach((p) => coercePersonSex(p?.person));

  const mappedParticipants = participantCopies.filter(xa(PARTICIPANT_ID)).map((p: any) => ({ [p.participantId]: p }));
  const incomingIdMap = Object.assign({}, ...mappedParticipants);

  // check for overlap with existing players, add any newly retrieved attributes to existing
  const modifiedParticipants: Participant[] = [];
  tournamentRecord.participants = tournamentRecord.participants.map((participant) => {
    if (incomingIdMap[participant.participantId]) {
      const mergedParticipant = deepMerge(participant, incomingIdMap[participant.participantId], arraysToMerge);
      modifiedParticipants.push(mergedParticipant);
      return mergedParticipant;
    }
    return participant;
  });

  const existingParticipantIds = tournamentRecord.participants.map(xa(PARTICIPANT_ID)) ?? [];
  const newParticipants = participantCopies.filter(
    ({ participantId }) => !existingParticipantIds.includes(participantId),
  );

  if (newParticipants.length) {
    tournamentRecord.participants = tournamentRecord.participants.concat(...newParticipants);

    addNotice({
      topic: ADD_PARTICIPANTS,
      payload: { participants: newParticipants },
    });
  }

  // announced (and so factory-stamped) whether or not anything subscribes: gated on the subscription, the stored
  // record depended on who was listening
  if (modifiedParticipants.length) {
    modifyParticipantsNotice({
      tournamentId: tournamentRecord.tournamentId,
      participants: modifiedParticipants,
    });
  }

  return {
    modifiedParticipantsCount: modifiedParticipants.length,
    newParticipantsCount: newParticipants.length,
    ...SUCCESS,
  };
}

/**
 * An incoming participant the record does not hold is stored as given: it must be a whole participant, with a
 * participantId, a participantType and a participantRole (the merge defines no defaults for them). One that merges into
 * a participant already held may be partial. Checked before anything is written.
 */
function incompleteParticipant(incomingParticipants: unknown, tournamentRecord: Tournament): ResultType | undefined {
  if (!Array.isArray(incomingParticipants)) return { error: INVALID_VALUES, info: 'participants must be an array' };
  const existingIds = new Set((tournamentRecord.participants ?? []).map(({ participantId }) => participantId));
  for (const participant of incomingParticipants) {
    if (!isObject(participant) || typeof participant.participantId !== 'string' || !participant.participantId)
      return { error: INVALID_VALUES, info: 'each participant must be an object with a participantId' };
    if (existingIds.has(participant.participantId)) continue;
    const { participantId, participantType, participantRole } = participant;
    if (typeof participantType !== 'string' || !Object.keys(participantTypes).includes(participantType))
      return { error: INVALID_PARTICIPANT_TYPE, context: { participantId, participantType } };
    if (!participantRole) return { error: MISSING_PARTICIPANT_ROLE, context: { participantId } };
  }
  return undefined;
}
