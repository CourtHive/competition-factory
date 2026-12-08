import { definedAttributes } from '@Tools/definedAttributes';

// constants
import { MODIFY_PAIR_ASSIGNMENT, MODIFY_PAIR_ASSIGNMENT_METHOD } from '@Constants/positionActionConstants';
import type { Entry, Event, Participant } from '@Types/tournamentTypes';
import { UNGROUPED, UNPAIRED } from '@Constants/entryStatusConstants';
import type { HydratedParticipant } from '@Types/hydrated';

export function getValidModifyAssignedPairAction({
  tournamentParticipants,
  returnParticipants,
  drawPosition,
  participant,
  drawId,
  event,
}: {
  tournamentParticipants: Participant[];
  participant: HydratedParticipant;
  returnParticipants?: boolean;
  drawPosition: number;
  drawId: string;
  event?: Pick<Event, 'entries'>;
}) {
  // only ungrouped individuals who are event.entries are valid
  const availableIndividualParticipantIds =
    event?.entries
      ?.filter(({ entryStatus }: Entry) => ([UNGROUPED, UNPAIRED] as Entry['entryStatus'][]).includes(entryStatus))
      .map(({ participantId }: Entry) => participantId) ?? [];

  // a pair with no individuals has no member to replace, so there is nothing to offer
  const existingIndividualParticipantIds = participant.individualParticipantIds;

  if (availableIndividualParticipantIds.length && existingIndividualParticipantIds?.length) {
    const availableIndividualParticipants = returnParticipants
      ? tournamentParticipants.filter(({ participantId }: Pick<Participant, 'participantId'>) =>
          availableIndividualParticipantIds.includes(participantId),
        )
      : undefined;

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
