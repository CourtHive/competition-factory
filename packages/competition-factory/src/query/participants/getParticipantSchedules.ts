import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { getMatchUpDependencies } from '@Query/matchUps/getMatchUpDependencies';

// constants and types
import { INVALID_OBJECT, MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { PolicyDefinitions, ParticipantFilters } from '@Types/factoryTypes';
import { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import { BYE } from '@Constants/matchUpStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { Tournament } from '@Types/tournamentTypes';

/** a participant's matchUps: those they are in, and those they may yet reach from a scheduled source matchUp */
export type ParticipantSchedule = {
  participant: HydratedParticipant;
  matchUps: HydratedMatchUp[];
  potentialMatchUps: HydratedMatchUp[];
};

type GetParticipantSchedulesArgs = {
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord: Tournament;
  participantFilters?: ParticipantFilters;
};
export function getParticipantSchedules({
  participantFilters = {},
  policyDefinitions,
  tournamentRecord,
}: GetParticipantSchedulesArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  if (typeof participantFilters !== 'object') return { error: INVALID_OBJECT, context: { participantFilters } };

  const contextFilters = { eventIds: participantFilters.eventIds };
  // Every participant this surface emits is read off a hydrated `side.participant`, so threading the
  // policy into matchUp hydration is what governs the whole response — the schedules, the matchUps
  // they carry, and the `sides[].participant` inside those.
  const matchUps =
    allTournamentMatchUps({
      policyDefinitions,
      tournamentRecord,
      contextFilters,
    }).matchUps ?? [];

  const matchUpsMap = Object.assign({}, ...matchUps.map((matchUp) => ({ [matchUp.matchUpId]: matchUp })));

  const scheduledMatchUps = matchUps.filter(({ schedule }) => schedule && Object.keys(schedule).length);

  const sourceMatchUpIds = (getMatchUpDependencies({
    tournamentRecord,
    matchUps,
  }).sourceMatchUpIds ?? []) as Partial<Record<string, string[]>>;

  const participantAggregator: { [participantId: string]: ParticipantSchedule } = {};
  for (const matchUp of scheduledMatchUps) {
    const { sides } = matchUp;
    // a side still awaiting its participant is fed by the matchUp's undecided source matchUps
    const awaitsParticipant = sides?.some((side) => !side.participant);
    const relevantSourceMatchUps: HydratedMatchUp[] | undefined =
      awaitsParticipant && sourceMatchUpIds[matchUp.matchUpId]
        ? (sourceMatchUpIds[matchUp.matchUpId] ?? [])
            .map((matchUpId) => matchUpsMap[matchUpId])
            // a BYE has no winningSide and is decided: its participant is already in this matchUp
            .filter(({ winningSide, matchUpStatus }) => !winningSide && matchUpStatus !== BYE)
        : undefined;

    const participants =
      sides
        ?.map((side) =>
          side.participant ? [side.participant].concat(...(side.participant.individualParticipants ?? [])) : undefined,
        )
        .filter((participants): participants is HydratedParticipant[] => !!participants)
        .flat() ?? [];

    for (const participant of participants) {
      const { participantId } = participant;
      if (!participantAggregator[participantId]) {
        participantAggregator[participantId] = {
          potentialMatchUps: [],
          participant,
          matchUps: [],
        };
      }

      participantAggregator[participantId].matchUps.push(matchUp);
    }

    const potentialParticipants =
      relevantSourceMatchUps
        // a source matchUp has drawPositions, so hydration gives it sides
        ?.flatMap(({ sides }) => sides ?? [])
        .map(({ participant }) => participant && [participant].concat(...(participant.individualParticipants ?? [])))
        .filter((participants): participants is HydratedParticipant[] => !!participants)
        .flat() ?? [];

    for (const participant of potentialParticipants) {
      const { participantId } = participant;
      if (!participantAggregator[participantId]) {
        participantAggregator[participantId] = {
          potentialMatchUps: [],
          participant,
          matchUps: [],
        };
      }

      participantAggregator[participantId].potentialMatchUps.push(matchUp);
    }
  }

  const aggregators: ParticipantSchedule[] = Object.values(participantAggregator);
  const participantSchedules = aggregators.filter(({ participant }) => {
    return !(
      (participantFilters.participantIds && !participantFilters.participantIds.includes(participant.participantId)) ||
      (participantFilters.participantTypes &&
        !participantFilters.participantTypes.includes(participant.participantType!))
    );
  });

  return {
    participantSchedules,
    ...SUCCESS,
  };
}
