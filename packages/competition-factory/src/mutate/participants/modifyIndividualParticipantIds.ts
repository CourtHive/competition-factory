import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { removeIndividualParticipantIds } from './removeIndividualParticipantIds';
import { addIndividualParticipantIds } from './addIndividualParticipantIds';
import { decorateResult } from '@Functions/global/decorateResult';

// constants
import { GROUP, INDIVIDUAL, TEAM } from '@Constants/participantConstants';
import {
  INVALID_PARTICIPANT_IDS,
  INVALID_PARTICIPANT_TYPE,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VALUE,
  PARTICIPANT_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import type { Tournament } from '@Types/tournamentTypes';

type ModifyIndividualParticipantIdsArgs = {
  individualParticipantIds?: string[];
  groupingParticipantId?: string;
  tournamentRecord?: Tournament;
};
/**
 *
 * @param {object} tournamentRecord - passed in automatically by tournamentEngine
 * @param {string} groupingParticipantId - grouping participant to which participantIds are to be added
 * @param {string[]} individualParticipantIds - new value for individualParticipantIds array
 *
 */
// prettier-ignore
export function modifyIndividualParticipantIds({ individualParticipantIds, groupingParticipantId, tournamentRecord }: ModifyIndividualParticipantIdsArgs) {
  const stack = 'modifyIndividualParticipantIds';
  if (!tournamentRecord)
    return decorateResult({
      result: { error: MISSING_TOURNAMENT_RECORD },
      stack,
    });
  if (!groupingParticipantId || !individualParticipantIds)
    return decorateResult({ result: { error: MISSING_VALUE }, stack });

  const tournamentParticipants = tournamentRecord.participants ?? [];

  const groupingParticipant = tournamentParticipants.find((participant) => {
    return participant.participantId === groupingParticipantId;
  });
  if (!groupingParticipant) return decorateResult({ result: { error: PARTICIPANT_NOT_FOUND }, stack });

  if (!([TEAM, GROUP] as (string | undefined)[]).includes(groupingParticipant.participantType)) {
    return decorateResult({
      result: { error: INVALID_PARTICIPANT_TYPE },
      context: {
        participantType: groupingParticipant.participantType,
      },
      stack,
    });
  }

  // an id that names no participant is not found; one naming a participant that is not an individual is invalid
  const notFound = individualParticipantIds.find(
    (participantId) =>
      typeof participantId === 'string' &&
      !tournamentParticipants.some((tournamentParticipant) => tournamentParticipant.participantId === participantId),
  );
  if (notFound) return decorateResult({ result: { participantId: notFound, error: PARTICIPANT_NOT_FOUND }, stack });

  // integrity check to ensure only individuals can be added to groupings
  const invalidParticipantIds = individualParticipantIds.filter((participantId) => {
    const participant = tournamentParticipants.find(
      (tournamentParticipant) => tournamentParticipant.participantId === participantId,
    );
    return participant?.participantType !== INDIVIDUAL;
  });
  if (invalidParticipantIds.length)
    return decorateResult({
      result: { error: INVALID_PARTICIPANT_IDS, invalidParticipantIds },
      stack,
    });

  const existingIndividualParticipantIds = groupingParticipant.individualParticipantIds ?? [];

  const individualParticipantIdsToAdd = individualParticipantIds.filter((participantId) => {
    return !existingIndividualParticipantIds.includes(participantId);
  });

  const individualParticipantIdsToRemove = existingIndividualParticipantIds.filter((participantId) => {
    return !individualParticipantIds.includes(participantId);
  });

  const addResult = addIndividualParticipantIds({
    individualParticipantIds: individualParticipantIdsToAdd,
    groupingParticipantId,
    tournamentRecord,
  });
  if (addResult.error) return decorateResult({ result: addResult, stack });

  const removeResult = removeIndividualParticipantIds({
    individualParticipantIds: individualParticipantIdsToRemove,
    groupingParticipantId,
    tournamentRecord,
  });
  if (removeResult.error) return decorateResult({ result: removeResult, stack });

  // announced (and so factory-stamped) whether or not anything subscribes: gated on the subscription, the stored
  // record depended on who was listening
  const updatedParticipant = tournamentParticipants.find(
    ({ participantId }) => participantId === groupingParticipantId,
  );

  modifyParticipantsNotice({
    tournamentId: tournamentRecord.tournamentId,
    participants: [updatedParticipant],
  });

  return { ...addResult, ...removeResult };
}
