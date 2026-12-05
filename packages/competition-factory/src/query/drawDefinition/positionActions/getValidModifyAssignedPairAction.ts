import { definedAttributes } from '@Tools/definedAttributes';

// constants
import { MODIFY_PAIR_ASSIGNMENT, MODIFY_PAIR_ASSIGNMENT_METHOD } from '@Constants/positionActionConstants';
import { UNGROUPED, UNPAIRED } from '@Constants/entryStatusConstants';
import type { Entry, Participant } from '@Types/tournamentTypes';

export function getValidModifyAssignedPairAction({
  tournamentParticipants,
  returnParticipants,
  drawPosition,
  participant,
  drawId,
  event,
}) {
  // only ungrouped individuals who are event.entries are valid
  const availableIndividualParticipantIds =
    event?.entries
      ?.filter(({ entryStatus }: Entry) => ([UNGROUPED, UNPAIRED] as Entry['entryStatus'][]).includes(entryStatus))
      .map(({ participantId }: Entry) => participantId) ?? [];

  if (availableIndividualParticipantIds.length) {
    const existingIndividualParticipantIds = participant.individualParticipantIds;

    const availableIndividualParticipants = returnParticipants
      ? tournamentParticipants.filter(({ participantId }: Pick<Participant, 'participantId'>) =>
          availableIndividualParticipantIds.includes(participantId),
        )
      : undefined;

    // TODO(B10): A pair without individualParticipantIds cannot supply this member lookup.
    const existingIndividualParticipants = returnParticipants
      ? tournamentParticipants.filter(({ participantId }: Pick<Participant, 'participantId'>) =>
          existingIndividualParticipantIds.includes(participantId),
        )
      : undefined;

    const validModifyAssignedPairAction = definedAttributes(
      {
        payload: {
          participantId: participant.participantId,
          replacementIndividualParticipantId: undefined,
          existingIndividualParticipantId: undefined,
          drawPosition,
          drawId,
        },
        method: MODIFY_PAIR_ASSIGNMENT_METHOD,
        availableIndividualParticipantIds,
        availableIndividualParticipants,
        existingIndividualParticipantIds,
        existingIndividualParticipants,
        type: MODIFY_PAIR_ASSIGNMENT,
      },
      false,
      false,
      true,
    );

    return { validModifyAssignedPairAction };
  }

  return {};
}
