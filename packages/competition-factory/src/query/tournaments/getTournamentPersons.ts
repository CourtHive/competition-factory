import { filterParticipants } from '@Query/participants/filterParticipants';

// constants
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import type { Participant, Person, Tournament } from '@Types/tournamentTypes';
import type { ParticipantFilters } from '@Types/factoryTypes';

type GetTournamentPersonsArgs = {
  tournamentRecord: Tournament;
  participantFilters?: ParticipantFilters;
};
export function getTournamentPersons({ tournamentRecord, participantFilters }: GetTournamentPersonsArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  let tournamentParticipants = tournamentRecord.participants ?? [];

  if (participantFilters)
    tournamentParticipants = filterParticipants({
      participants: tournamentParticipants,
      participantFilters,
      tournamentRecord,
    });

  type PersonRow = Person & { participantIds: string[] };
  const tournamentPersons: Record<string, PersonRow> = {};
  // A person without a personId has nothing to match on, so each such person is its own row.
  const unidentifiedPersons: PersonRow[] = [];

  const extractPerson = (participant: Participant) => {
    if (participant.person) {
      const { personId } = participant.person;
      if (personId == null) {
        unidentifiedPersons.push({ ...participant.person, participantIds: [participant.participantId] });
      } else if (tournamentPersons[personId]) {
        // case where personId is used for multiple participants, e.g. COMPETITOR as well as OFFICIAL
        tournamentPersons[personId].participantIds.push(participant.participantId);
      } else {
        tournamentPersons[personId] = {
          ...participant.person,
          participantIds: [participant.participantId],
        };
      }
    }
  };

  tournamentParticipants.forEach((participant) => {
    if (participant.person) extractPerson(participant);
  });

  return { tournamentPersons: [...Object.values<unknown>(tournamentPersons), ...unidentifiedPersons] };
}
