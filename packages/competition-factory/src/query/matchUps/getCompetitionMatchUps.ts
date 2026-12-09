import { tournamentMatchUps } from './getTournamentMatchUps';
import { withContextExclusion } from './contextExclusion';

// constants and types
import { MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import type { HydratingByDefaultSelector } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import {
  ContextProfile,
  GroupInfo,
  type GroupsMatchUpsResult,
  MatchUpFilters,
  ParticipantsProfile,
  PolicyDefinitions,
  ResultType,
  ScheduleVisibilityFilters,
  TournamentRecords,
} from '@Types/factoryTypes';

type CompetitionMatchUpsArgs = {
  scheduleVisibilityFilters?: ScheduleVisibilityFilters;
  participantsProfile?: ParticipantsProfile;
  tournamentRecords: TournamentRecords;
  policyDefinitions?: PolicyDefinitions;
  matchUpFilters?: MatchUpFilters;
  contextFilters?: MatchUpFilters;
  contextProfile?: ContextProfile;
  hydrateParticipants?: boolean;
  afterRecoveryTimes?: boolean;
  useParticipantMap?: boolean;
  usePublishState?: boolean;
  nextMatchUps?: boolean;
  inContext?: boolean;
  status?: string;
};

type CompetitionMatchUpsResult<M extends MatchUp = MatchUp> = ResultType & {
  mappedParticipants?: { [key: string]: HydratedParticipant };
  abandonedMatchUps?: M[];
  completedMatchUps?: M[];
  upcomingMatchUps?: M[];
  pendingMatchUps?: M[];
  byeMatchUps?: M[];
  groupInfo?: GroupInfo;
};

/** In context unless `inContext: false`: every matchUp is hydrated; asked for no context, each is the stored matchUp. */
export function getCompetitionMatchUps(
  params: CompetitionMatchUpsArgs & HydratingByDefaultSelector,
): CompetitionMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function getCompetitionMatchUps(params: CompetitionMatchUpsArgs): CompetitionMatchUpsResult;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function getCompetitionMatchUps(params: CompetitionMatchUpsArgs): CompetitionMatchUpsResult {
  return withContextExclusion(params, competitionMatchUpsUnredacted);
}

function competitionMatchUpsUnredacted({
  scheduleVisibilityFilters,
  hydrateParticipants,
  afterRecoveryTimes,
  participantsProfile,
  tournamentRecords,
  useParticipantMap,
  policyDefinitions,
  usePublishState,
  matchUpFilters,
  contextFilters,
  contextProfile,
  nextMatchUps,
  inContext,
  status,
}: CompetitionMatchUpsArgs): CompetitionMatchUpsResult {
  // null is typeof 'object': it is refused like an absent collection
  if (!tournamentRecords || typeof tournamentRecords !== 'object' || !Object.keys(tournamentRecords).length)
    return { error: MISSING_TOURNAMENT_RECORDS };

  const tournamentIds = Object.keys(tournamentRecords);
  const tournamentsMatchUps = tournamentIds.map((tournamentId) => {
    const tournamentRecord = tournamentRecords[tournamentId];
    return tournamentMatchUps({
      scheduleVisibilityFilters,
      hydrateParticipants,
      afterRecoveryTimes,
      participantsProfile,
      useParticipantMap,
      policyDefinitions,
      tournamentRecord,
      usePublishState,
      matchUpFilters,
      contextFilters,
      contextProfile,
      nextMatchUps,
      inContext,
      status,
    });
  });

  const mappedParticipants: Record<string, HydratedParticipant> = {};
  const groupInfo: GroupInfo = {};

  const competitionMatchUpsResult = tournamentsMatchUps.reduce<Record<string, MatchUp[]>>(
    (groupings, matchUpGroupings) => {
      const keys = Object.keys(matchUpGroupings) as (keyof GroupsMatchUpsResult)[];
      keys.forEach((key) => {
        if (key === 'groupInfo') {
          Object.assign(groupInfo, matchUpGroupings[key]);
        } else if (key === 'participants') {
          for (const participant of matchUpGroupings[key] ?? []) {
            mappedParticipants[participant.participantId] = participant;
          }
        } else if (Array.isArray(matchUpGroupings[key])) {
          if (!groupings[key]) groupings[key] = [];
          groupings[key] = groupings[key].concat(matchUpGroupings[key]);
        }
      });

      return groupings;
    },
    {},
  );

  return { ...competitionMatchUpsResult, groupInfo, mappedParticipants };
}
