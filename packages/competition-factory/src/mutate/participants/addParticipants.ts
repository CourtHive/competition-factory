import { retiredParticipantCheck } from '@Query/participants/individualMerge/aliases';
import { definedAttributes } from '@Tools/definedAttributes';
import { indexParticipants } from './participantsIndex';
import { addNotice } from '@Global/state/globalState';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { addParticipant } from './addParticipant';
import { UUID } from '@Tools/UUID';

// constants and types
import { MISSING_TOURNAMENT_RECORD, EXISTING_PARTICIPANT } from '@Constants/errorConditionConstants';
import { Participant, Tournament } from '@Types/tournamentTypes';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { ADD_PARTICIPANTS } from '@Constants/topicConstants';
import { SUCCESS } from '@Constants/resultConstants';
import type { ResultType } from '@Types/factoryTypes';

type AddParticipantsType = {
  allowDuplicateParticipantIdPairs?: boolean;
  returnParticipants?: boolean;
  participants?: Participant[];
  tournamentRecord: Tournament;
};

export function addParticipants({
  allowDuplicateParticipantIdPairs,
  returnParticipants,
  tournamentRecord,
  participants = [],
}: AddParticipantsType): ResultType & { participants?: Participant[]; notAdded?: Participant[]; addedCount?: number } {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  const tournamentParticipants = tournamentRecord.participants ?? [];
  const retired = retiredParticipantCheck(tournamentRecord, participants.map((p) => p.participantId).filter(Boolean));
  if (retired) return retired;

  const existingParticipantIds = new Set(tournamentParticipants.map((p) => p.participantId));

  // the caller's participants are never written to: each is stored (and normalized) as a copy carrying its minted id,
  // which is reported through the copies returned
  const participantCopies: Participant[] = participants.map((participant) => {
    const copy = makeDeepCopy(participant, false, true);
    copy.participantId ??= UUID();
    return copy;
  });

  const newParticipants = participantCopies.filter(
    (participant) => !existingParticipantIds.has(participant.participantId),
  );

  const notAdded = participantCopies.filter((participant) => existingParticipantIds.has(participant.participantId));

  const individualParticipants = newParticipants.filter((participant) => participant.participantType === INDIVIDUAL);

  const groupedParticipants = newParticipants.filter((participant) => participant.participantType !== INDIVIDUAL);

  // add individual participants first so that grouped participants which include them are valid
  const participantsToAdd = individualParticipants.concat(...groupedParticipants);

  const addedParticipants: Participant[] = [];
  if (participantsToAdd.length) {
    // created here, and removed again if the call is refused: a refused call wrote an empty array
    const hadParticipants = Array.isArray(tournamentRecord.participants);
    tournamentRecord.participants = tournamentParticipants;
    const countBefore = tournamentParticipants.length;
    // the pool is read once for the batch, not once per participant
    const participantsIndex = indexParticipants(tournamentParticipants);
    for (const participant of participantsToAdd) {
      const result = addParticipant({
        allowDuplicateParticipantIdPairs,
        participantsIndex,
        returnParticipant: true,
        disableNotice: true,
        tournamentRecord,
        participant,
      });
      if (result.error) {
        // all or nothing: a participant is checked against those added before it in the call, so a refusal is known
        // only part way through; the participants appended before it are removed (they were kept, unannounced)
        tournamentParticipants.length = countBefore;
        if (!hadParticipants) delete tournamentRecord.participants;
        return result;
      }

      if (result.success && !result.existingParticipant) addedParticipants.push(result.participant!);
    }

    if (addedParticipants.length) {
      addNotice({
        topic: ADD_PARTICIPANTS,
        payload: {
          tournamentId: tournamentRecord.tournamentId,
          participants: addedParticipants,
        },
      });
    }

    const result = {
      // the added participants are returned only when asked for
      ...(returnParticipants ? { participants: makeDeepCopy(addedParticipants) } : {}),
      addedCount: addedParticipants.length,
      ...SUCCESS,
    };

    if (notAdded.length) {
      Object.assign(result, { notAdded, info: EXISTING_PARTICIPANT });
    }

    return definedAttributes(result);
  } else {
    // an accepted call leaves the record holding participants, an empty array when it added none
    tournamentRecord.participants ??= [];
    return {
      info: 'No new participants to add',
      addedCount: 0,
      ...SUCCESS,
    };
  }
}
