import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { requireParams } from '@Helpers/parameters/requireParams';

// constants
import { MISSING_PARTICIPANT_IDS, MISSING_VALUE } from '@Constants/errorConditionConstants';
import type { Participant, Tournament } from '@Types/tournamentTypes';
import { TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import type { ScaleAttributes } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { SCALE } from '@Constants/timeItemConstants';

type RemoveParticipantScalesArgs = {
  tournamentRecord?: Pick<Tournament, 'tournamentId' | 'participants'>;
  scaleAttributes?: Partial<ScaleAttributes>;
  participantIds?: string[];
};

export function removeParticipantsScaleItems({
  tournamentRecord,
  scaleAttributes,
  participantIds,
}: RemoveParticipantScalesArgs) {
  const paramsCheck = requireParams({ tournamentRecord }, [TOURNAMENT_RECORD]);
  if (paramsCheck.error) return paramsCheck;
  if (!participantIds) return { error: MISSING_PARTICIPANT_IDS };
  if (!scaleAttributes) return { error: MISSING_VALUE, info: 'scaleAttributes required' };

  const { scaleType, eventType, scaleName } = scaleAttributes;
  const itemType = [SCALE, scaleType, eventType, scaleName].join('.');
  const modifiedParticipants: Participant[] = [];
  tournamentRecord!.participants?.forEach((participant) => {
    if (participantIds.includes(participant.participantId) && participant.timeItems) {
      const before = participant.timeItems.length;
      participant.timeItems = participant.timeItems.filter((timeItem) => {
        return timeItem && timeItem?.itemType !== itemType;
      });
      if (participant.timeItems.length !== before) modifiedParticipants.push(participant);
    }
  });

  if (modifiedParticipants.length) {
    modifyParticipantsNotice({ tournamentId: tournamentRecord!.tournamentId, participants: modifiedParticipants });
  }

  return { ...SUCCESS };
}
