import { requireParams } from '@Helpers/parameters/requireParams';
import { getParticipants } from './getParticipants';

// constants and types
import { TOURNAMENT_RECORD, PARTICIPANT_ID } from '@Constants/attributeConstants';
import { GROUP, PAIR, TEAM } from '@Constants/participantConstants';
import type { HydratedParticipant } from '@Types/hydrated';
import { Tournament } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

// Returns all grouping participants which include individual participantId

/** the grouping participants (PAIR, TEAM, GROUP) that include the individual, keyed by participantType */
export type ParticipantMembership = { [participantType: string]: HydratedParticipant[] };

type GetMembershipArgs = {
  tournamentRecord: Tournament;
  participantId: string;
};

export function getParticipantMembership({
  tournamentRecord,
  participantId,
}: GetMembershipArgs): ResultType | ParticipantMembership {
  const paramsCheck = requireParams({ tournamentRecord, participantId }, [TOURNAMENT_RECORD, PARTICIPANT_ID]);
  if (paramsCheck.error) return paramsCheck;

  const { participants } = getParticipants({
    participantFilters: { participantTypes: [TEAM, PAIR, GROUP] },
    tournamentRecord,
  });

  const memberOf = (participants ?? []).filter((participant) => {
    return participant.individualParticipantIds?.includes(participantId);
  });

  // each list holds the grouping participants themselves, as the query has always returned them
  return memberOf.reduce<ParticipantMembership>((groupingTypesMap, participant) => {
    const participantType = participant.participantType;
    if (participantType) {
      if (!groupingTypesMap[participantType]) groupingTypesMap[participantType] = [];

      groupingTypesMap[participantType].push(participant);
    }
    return groupingTypesMap;
  }, {});
}
