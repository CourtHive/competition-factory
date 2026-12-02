import { getParticipants as participantGetter } from './getParticipants';

// constants and types
import { ParticipantMap, ResultType, TournamentRecords } from '@Types/factoryTypes';
import type { DerivedDrawInfo, DerivedEventInfo } from './getParticipantEntries';
import { MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import { MatchUp } from '@Types/tournamentTypes';

type GetCompetitionParticipantsArgs = Omit<Parameters<typeof participantGetter>[0], 'tournamentRecord'> & {
  tournamentRecords?: TournamentRecords;
};

export function getCompetitionParticipants(params?: GetCompetitionParticipantsArgs): ResultType & {
  mappedMatchUps?: { [key: string]: HydratedMatchUp };
  participantIdsWithConflicts?: string[];
  participants?: HydratedParticipant[];
  participantMap?: ParticipantMap;
  matchUps?: MatchUp[];
  derivedEventInfo?: DerivedEventInfo;
  derivedDrawInfo?: DerivedDrawInfo;
  success?: boolean;
} {
  const { tournamentRecords } = params ?? {};
  if (typeof tournamentRecords !== 'object' || !Object.keys(tournamentRecords).length) {
    return { error: MISSING_TOURNAMENT_RECORDS };
  }

  const participants: HydratedParticipant[] = [];
  const participantMap: ParticipantMap = {}; // turn into Map
  const derivedEventInfo: DerivedEventInfo = {};
  const derivedDrawInfo: DerivedDrawInfo = {};
  const matchUps: MatchUp[] = [];
  const mappedMatchUps = {};

  const participantIdsWithConflicts: string[] = [];
  for (const tournamentRecord of Object.values(tournamentRecords)) {
    const {
      participantIdsWithConflicts: idsWithConflicts,
      mappedMatchUps: tournamentMappedMatchUps,
      participantMap: tournamentParticipantMap,
      participants: tournamentParticipants,
      matchUps: tournamentMatchUps,
      derivedEventInfo: eventInfo,
      derivedDrawInfo: drawInfo,
    } = participantGetter({ ...params, tournamentRecord });

    Object.assign(mappedMatchUps, tournamentMappedMatchUps);
    Object.assign(participantMap, tournamentParticipantMap);
    Object.assign(derivedEventInfo, eventInfo);
    Object.assign(derivedDrawInfo, drawInfo);

    participants.push(...(tournamentParticipants ?? []));
    matchUps.push(...(tournamentMatchUps ?? []));

    idsWithConflicts?.forEach((participantId) => {
      if (!participantIdsWithConflicts.includes(participantId)) participantIdsWithConflicts.push(participantId);
    });
  }
  return {
    participantIdsWithConflicts,
    derivedEventInfo,
    derivedDrawInfo,
    participantMap,
    mappedMatchUps,
    participants,
    ...SUCCESS,
    matchUps,
  };
}
