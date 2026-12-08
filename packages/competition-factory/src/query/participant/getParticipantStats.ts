import { countGames, countPoints, countSets } from '@Query/matchUps/roundRobinTally/scoreCounters';
import { getMatchUpCompetitiveProfile } from '@Query/matchUp/getMatchUpCompetitiveProfile';
import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { getParticipants } from '@Query/participants/getParticipants';
import { decorateResult } from '@Functions/global/decorateResult';
import { getParticipantId } from '@Functions/global/extractors';
import { intersection } from '@Tools/arrays';
import { isObject } from '@Tools/objects';

// constants and types
import { ParticipantTypeUnion, Tournament } from '@Types/tournamentTypes';
import type { ScalesType } from '@Query/participant/getScaleValues';
import { TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import { ResultType, Tally } from '@Types/factoryTypes';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { SUCCESS } from '@Constants/resultConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import {
  INVALID_MATCHUP,
  INVALID_PARTICIPANT_IDS,
  MISSING_MATCHUPS,
  MISSING_TOURNAMENT_RECORD,
  PARTICIPANT_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import type { RoundRobinTallyPolicy } from '@Types/roundRobinTallyPolicy';

export type StatCounters = {
  participantName: string;
  competitorIds: string[];
  participantId: string;

  matchUpStatuses: { [key: string]: number };
  competitiveness: { [key: string]: Tally };
  competitiveRatio?: number;
  decisiveRatio?: number;
  routineRatio?: number;

  tiebreaksRatio?: number;
  matchUpsRatio?: number;
  pointsRatio?: number;
  gamesRatio?: number;
  setsRatio?: number;

  tiebreaksRank?: number;
  matchUpsRank?: number;
  pointsRank?: number;
  gamesRank?: number;
  setsRank?: number;

  tiebreaks: Tally;
  matchUps: Tally;
  points: Tally;
  games: Tally;
  sets: Tally;
};

type GetTeamStatistics = {
  withCompetitiveProfiles?: boolean;
  opponentParticipantId?: string;
  withIndividualStats?: boolean;
  tournamentRecord: Tournament;
  matchUps?: HydratedMatchUp[];
  teamParticipantId?: string;
  withScaleValues?: boolean;
  tallyPolicy?: RoundRobinTallyPolicy;
};

type ParticipantDetails = Map<string, { participantName: string; ratings?: ScalesType }>;
type TeamSides = Pick<GetTeamStatistics, 'withIndividualStats' | 'teamParticipantId' | 'opponentParticipantId'> & {
  participantStats: Map<string, StatCounters>;
  teamMap: Map<string, string[]>;
  sides: HydratedSide[];
};
// A failed membership test returns false, and an empty pair returns zero. Neither value has a length.
type NoCompetitors = (false | 0) & { readonly length?: never };
type SideParticipantIds = [string[], string[]];
type StatTallies = {
  setsTally: Tally;
  gamesTally: number[];
  pointsTally: Tally;
  tiebreaksTally: Tally;
};
type Competitiveness = string | false | 0 | undefined;

type TeamStatsResults = {
  allParticipantStats?: StatCounters[];
  relevantMatchUps: HydratedMatchUp[];
  participatingTeamsCount?: number;
  opponentStats?: StatCounters;
  teamStats?: StatCounters;
  success: boolean;
};

export function getParticipantStats({
  withCompetitiveProfiles,
  opponentParticipantId,
  withIndividualStats,
  teamParticipantId,
  tournamentRecord,
  withScaleValues,
  tallyPolicy,
  matchUps,
}: GetTeamStatistics): ResultType | TeamStatsResults {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (matchUps && !Array.isArray(matchUps)) return { error: INVALID_MATCHUP };

  const participantsProfile = withScaleValues ? { withScaleValues } : undefined;
  matchUps = matchUps ?? allTournamentMatchUps({ tournamentRecord, participantsProfile }).matchUps;
  if (!matchUps?.length) return { error: MISSING_MATCHUPS };

  const teamParticipantIds: string[] = [];
  if (opponentParticipantId) teamParticipantIds.push(opponentParticipantId);
  if (teamParticipantId) teamParticipantIds.push(teamParticipantId);

  const participantFilters = !teamParticipantIds.length
    ? { participantTypes: [TEAM_PARTICIPANT as ParticipantTypeUnion] }
    : { participantIds: teamParticipantIds };

  const teamParticipants = getParticipants({ participantFilters, tournamentRecord }).participants ?? [];

  if (!teamParticipants.every(({ participantType }) => participantType === TEAM_PARTICIPANT)) {
    return { error: INVALID_PARTICIPANT_IDS };
  }

  if (!teamParticipantIds.length) teamParticipantIds.push(...teamParticipants.map(getParticipantId));

  const participantDetails: ParticipantDetails = new Map();
  const participantStats = new Map<string, StatCounters>();
  const participating = new Map<string, boolean>();
  const teamMap = new Map<string, string[]>();

  const initStats = (participantId: string, participantName = '') =>
    participantStats.get(participantId) ??
    (participantStats.set(participantId, {
      participantName,
      participantId,

      competitorIds: [],
      competitiveness: {},
      matchUpStatuses: {},

      tiebreaks: [0, 0],
      matchUps: [0, 0],
      points: [0, 0],
      games: [0, 0],
      sets: [0, 0],
    }) &&
      participantStats.get(participantId));

  for (const teamParticipant of teamParticipants) {
    const { participantId, individualParticipantIds } = teamParticipant;
    teamMap.set(participantId, individualParticipantIds ?? []);
    initStats(participantId, teamParticipant.participantName);
  }

  if (teamParticipantId && !teamMap.get(teamParticipantId))
    return decorateResult({
      result: { error: PARTICIPANT_NOT_FOUND },
      context: { teamParticipantId },
    });

  if (opponentParticipantId && !teamMap.get(opponentParticipantId))
    return decorateResult({
      result: { error: PARTICIPANT_NOT_FOUND },
      context: { opponentParticipantId },
    });

  const relevantMatchUps: HydratedMatchUp[] = [];

  for (const matchUp of matchUps) {
    if (!isObject(matchUp)) return { error: INVALID_MATCHUP };

    const { matchUpStatus, matchUpFormat, matchUpType, winningSide, score, sides } = matchUp;

    if (!sides || !score || matchUpType === TEAM_MATCHUP || matchUpStatus === BYE) continue;

    const sideParticipantIds = getSideParticipantIds({
      sides,
      participantDetails,
      participantStats,
      teamMap,
      withIndividualStats,
      teamParticipantId,
      opponentParticipantId,
    });
    // both sides start as empty arrays, which are truthy: a matchUp is relevant when either side was assigned an id
    if (!sideParticipantIds.some((ids) => ids.length)) continue;

    const competitiveness =
      withCompetitiveProfiles &&
      winningSide &&
      getMatchUpCompetitiveProfile({ tournamentRecord, matchUp })?.competitiveness;

    relevantMatchUps.push(matchUp);

    const setsTally = countSets({
      matchUpStatus,
      matchUpFormat,
      tallyPolicy,
      winningSide,
      score,
    });
    const gamesTally = countGames({
      matchUpStatus,
      matchUpFormat,
      tallyPolicy,
      winningSide,
      score,
    });
    const { pointsTally, tiebreaksTally } = countPoints({
      matchUpFormat,
      score,
    });

    accumulateTallies({
      tallies: { setsTally, gamesTally, pointsTally, tiebreaksTally },
      sideParticipantIds,
      participantDetails,
      competitiveness,
      matchUpStatus,
      winningSide,
      initStats,
    });
  }
  const ratio = computeRatios(participantStats, participating);

  if (!teamParticipantId) {
    computeRanks(participantStats, ratio);
  }

  const result: TeamStatsResults = { relevantMatchUps, ...SUCCESS };
  if (teamParticipantId) {
    result.teamStats = participantStats.get(teamParticipantId);
    if (opponentParticipantId) result.opponentStats = participantStats.get(opponentParticipantId);
  } else {
    // individual statistics also mark players as participating: only teams are counted
    result.participatingTeamsCount = [...participating.keys()].filter((id) => teamMap.has(id)).length;
  }
  result.allParticipantStats = [...participantStats.values()];

  return result;
}

function getCompetitorIds({
  side,
  individualParticipantIds,
}: {
  side: HydratedSide;
  individualParticipantIds?: string[];
}): string[] | NoCompetitors | undefined {
  return (
    (side.participantId &&
      (!individualParticipantIds?.length || individualParticipantIds.includes(side.participantId)) && [
        side.participantId,
      ]) ||
    (side.participant?.individualParticipantIds?.length &&
      (!individualParticipantIds?.length ||
        intersection(individualParticipantIds, side.participant?.individualParticipantIds).length ===
          side.participant?.individualParticipantIds?.length) &&
      side.participant.individualParticipantIds)
  );
}

function getSideParticipantIds({
  sides,
  participantDetails,
  participantStats,
  teamMap,
  withIndividualStats,
  teamParticipantId,
  opponentParticipantId,
}: TeamSides & { participantDetails: ParticipantDetails }) {
  const sideParticipantIds: SideParticipantIds = [[], []];

  for (const side of sides) {
    const participant = side.participant;
    if (participant?.participantName) {
      participantDetails.set(participant.participantId, {
        participantName: participant.participantName,
        ratings: participant.ratings,
      });
      const stats = participantStats.get(participant.participantId);
      if (stats) stats.participantName = participant.participantName;
    }
  }

  if (teamMap.size) {
    populateTeamSides({
      sides,
      sideParticipantIds,
      participantStats,
      teamMap,
      withIndividualStats,
      teamParticipantId,
      opponentParticipantId,
    });
  } else if (withIndividualStats) {
    for (const side of sides) {
      if (!side.participant) continue;
      const competitorIds = getCompetitorIds({ individualParticipantIds: [], side });
      const sideNumber = side.sideNumber;
      if (!sideNumber) continue;
      // an individual side with no side-level participantId is identified by its nested participant
      sideParticipantIds[sideNumber - 1] = competitorIds?.length
        ? competitorIds
        : [side.participant.participantId].filter(Boolean);
    }
  }

  return sideParticipantIds;
}

function populateTeamSides({
  sides,
  sideParticipantIds,
  participantStats,
  teamMap,
  withIndividualStats,
  teamParticipantId,
  opponentParticipantId,
}: TeamSides & { sideParticipantIds: SideParticipantIds }) {
  const processSides = (thisTeamId: string, individualParticipantIds: string[] | undefined) => {
    for (const side of sides) {
      if (!side.participant) continue;
      const competitorIds = getCompetitorIds({ individualParticipantIds, side });
      if (competitorIds?.length) {
        const sideNumber = side.sideNumber;
        if (!sideNumber) continue;
        const ids = [thisTeamId];
        if (withIndividualStats) ids.push(...competitorIds);
        sideParticipantIds[sideNumber - 1] = ids;

        const stats = participantStats.get(thisTeamId);
        for (const id of competitorIds.filter(Boolean)) {
          if (stats && !stats.competitorIds.includes(id)) stats.competitorIds.push(id);
        }
      }
    }
  };

  if (teamParticipantId) {
    const processForTeam =
      !opponentParticipantId ||
      sides.every((side) => {
        return (
          side.participant &&
          (getCompetitorIds({ individualParticipantIds: teamMap.get(teamParticipantId), side }) ||
            getCompetitorIds({ individualParticipantIds: teamMap.get(opponentParticipantId), side }))
        );
      });

    if (processForTeam) {
      processSides(teamParticipantId, teamMap.get(teamParticipantId));
      // the opponent's side is tallied too, or its record stays at 0-0
      if (opponentParticipantId) processSides(opponentParticipantId, teamMap.get(opponentParticipantId));
    }
  } else {
    for (const [thisTeamId, individualParticipantIds] of teamMap) {
      processSides(thisTeamId, individualParticipantIds);
    }
  }
}

const STATS_ATTRIBUTES = ['tiebreaks', 'matchUps', 'points', 'games', 'sets'] as const;
const COMPETITIVENESS_ATTRIBUTES = ['competitive', 'routine', 'decisive'] as const;

function accumulateTallies({
  tallies,
  sideParticipantIds,
  participantDetails,
  competitiveness,
  matchUpStatus,
  winningSide,
  initStats,
}: {
  tallies: StatTallies;
  sideParticipantIds: SideParticipantIds;
  participantDetails: ParticipantDetails;
  competitiveness: Competitiveness;
  matchUpStatus?: HydratedMatchUp['matchUpStatus'];
  winningSide?: number;
  initStats: (participantId: string, participantName?: string) => StatCounters | undefined;
}) {
  sideParticipantIds.forEach((ids, index) => {
    for (const id of ids) {
      const participantName = participantDetails.get(id)?.participantName;
      const stats = initStats(id, participantName);
      if (stats) {
        accumulateStatTallies({ stats, tallies, index });
        accumulateMatchUpWin({ stats, winningSide, index });
        accumulateCompetitiveness({ stats, competitiveness, index });
        accumulateMatchUpStatus({ stats, matchUpStatus });
      }
    }
  });
}

function accumulateStatTallies({
  stats,
  tallies,
  index,
}: {
  stats: StatCounters;
  tallies: StatTallies;
  index: number;
}) {
  const { setsTally, gamesTally, pointsTally, tiebreaksTally } = tallies;
  const teamSumTally = (stat: (typeof STATS_ATTRIBUTES)[number], tally: number[]) =>
    tally.forEach((t, i) => (stats[stat][i] += t));
  teamSumTally('tiebreaks', index ? [...tiebreaksTally].reverse() : tiebreaksTally);
  teamSumTally('points', index ? [...pointsTally].reverse() : pointsTally);
  teamSumTally('games', index ? [...gamesTally].reverse() : gamesTally);
  teamSumTally('sets', index ? [...setsTally].reverse() : setsTally);
}

function accumulateMatchUpWin({
  stats,
  winningSide,
  index,
}: {
  stats: StatCounters;
  winningSide?: number;
  index: number;
}) {
  if (winningSide) {
    const tallyIndex = winningSide - 1 === index ? 0 : 1;
    stats.matchUps[tallyIndex] += 1;
  }
}

function accumulateCompetitiveness({
  stats,
  competitiveness,
  index,
}: {
  stats: StatCounters;
  competitiveness: Competitiveness;
  index: number;
}) {
  if (competitiveness) {
    const attr = competitiveness.toLowerCase();
    if (!stats.competitiveness[attr]) stats.competitiveness[attr] = [0, 0];
    stats.competitiveness[attr][index] += 1;
  }
}

function accumulateMatchUpStatus({
  stats,
  matchUpStatus,
}: {
  stats: StatCounters;
  matchUpStatus?: HydratedMatchUp['matchUpStatus'];
}) {
  if (matchUpStatus) {
    const attr = matchUpStatus.toLowerCase();
    if (!stats.matchUpStatuses[attr]) stats.matchUpStatuses[attr] = 0;
    stats.matchUpStatuses[attr] += 1;
  }
}

function computeRatios(participantStats: Map<string, StatCounters>, participating: Map<string, boolean>) {
  const ratio = new Map<string, number[]>();
  const add = (a: number, b: number) => (a ?? 0) + (b ?? 0);

  for (const [participantId, stats] of participantStats.entries()) {
    for (const attr of STATS_ATTRIBUTES) {
      const total = stats[attr].reduce(add);
      if (total) {
        const value = stats[attr][0] / total;
        const accessor = `${attr}Ratio` as const;
        const fixedValue = parseFloat(value.toFixed(2));
        stats[accessor] = fixedValue;
        participating.set(participantId, true);
        if (!ratio.has(accessor)) ratio.set(accessor, []);
        ratio.get(accessor)?.push(fixedValue);
      }
    }
    for (const attr of COMPETITIVENESS_ATTRIBUTES) {
      const total = stats.competitiveness?.[attr]?.reduce(add);
      if (total) {
        const value = stats.competitiveness[attr][0] / total;
        const accessor = `${attr}Ratio` as const;
        const fixedValue = parseFloat(value.toFixed(2));
        stats[accessor] = fixedValue;
      }
    }
  }

  return ratio;
}

function computeRanks(participantStats: Map<string, StatCounters>, ratio: Map<string, number[]>) {
  const highLowSort = (a: number, b: number) => b - a;
  for (const stats of participantStats.values()) {
    for (const attr of STATS_ATTRIBUTES) {
      const accessor = `${attr}Ratio` as const;
      if (typeof stats[accessor] === 'number') {
        const index = ratio.get(accessor)?.toSorted(highLowSort).indexOf(stats[accessor]);
        if (typeof index === 'number' && index >= 0) {
          const rankAccessor = `${attr}Rank` as const;
          stats[rankAccessor] = index + 1;
        }
      }
    }
  }
}
