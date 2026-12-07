import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { requireParams } from '@Helpers/parameters/requireParams';

// constants and types
import { PENALTY_NOT_FOUND, ErrorType, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { TOURNAMENT_RECORD, PENALTY_ID } from '@Constants/attributeConstants';
import { Participant, Penalty, Tournament } from '@Types/tournamentTypes';
import type { TournamentRecords } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

export function removePenalty(params: { tournamentRecords?: TournamentRecords; penaltyId?: string }) {
  const { tournamentRecords } = params;
  if (typeof tournamentRecords !== 'object' || !Object.keys(tournamentRecords).length)
    return { error: MISSING_TOURNAMENT_RECORDS };

  // checked across every record before anything is written: an unknown penaltyId is refused, not a no-op success
  const records = Object.values(tournamentRecords);
  for (const tournamentRecord of records) {
    const paramsCheck = requireParams({ tournamentRecord, penaltyId: params.penaltyId }, [
      TOURNAMENT_RECORD,
      PENALTY_ID,
    ]);
    if (paramsCheck.error) return paramsCheck;
  }
  const holdsPenalty = (tournamentRecord: Tournament) =>
    (tournamentRecord.participants ?? []).some((participant) =>
      penaltiesOf(participant).some(isPenalty(params.penaltyId)),
    );
  if (!records.some(holdsPenalty)) return { error: PENALTY_NOT_FOUND };

  for (const tournamentRecord of records) {
    if (holdsPenalty(tournamentRecord)) penaltyRemove({ tournamentRecord, penaltyId: params.penaltyId! });
  }

  return { ...SUCCESS };
}

// stored penalties that are not an array are read as none
const penaltiesOf = (participant: Participant): Penalty[] =>
  Array.isArray(participant.penalties) ? participant.penalties : [];
const isPenalty = (penaltyId?: string) => (penalty: Penalty) => penalty?.penaltyId === penaltyId;

type RemovePenaltyArgs = {
  tournamentRecord: Tournament;
  penaltyId: string;
};
function penaltyRemove({ tournamentRecord, penaltyId }: RemovePenaltyArgs): {
  error?: ErrorType;
  success?: boolean;
  penalty?: Penalty;
} {
  const paramsCheck = requireParams({ tournamentRecord, penaltyId }, [TOURNAMENT_RECORD, PENALTY_ID]);
  if (paramsCheck.error) return paramsCheck;

  const participants = tournamentRecord?.participants ?? [];
  const modifiedParticipants: Participant[] = [];

  // only a participant holding the penalty is written to: one with no penalties is left without the attribute
  let removedPenalty: Penalty | undefined;
  for (const participant of participants) {
    const penalties = penaltiesOf(participant);
    const removed = penalties.find(isPenalty(penaltyId));
    if (!removed) continue;
    removedPenalty ??= removed;
    participant.penalties = penalties.filter((penalty) => !isPenalty(penaltyId)(penalty));
    modifiedParticipants.push(participant);
  }

  if (removedPenalty) {
    modifyParticipantsNotice({
      tournamentId: tournamentRecord.tournamentId,
      participants: modifiedParticipants,
    });
  }

  return removedPenalty ? { ...SUCCESS, penalty: removedPenalty } : { error: PENALTY_NOT_FOUND };
}
