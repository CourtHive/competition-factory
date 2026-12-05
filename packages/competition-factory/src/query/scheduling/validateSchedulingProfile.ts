import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import { isConvertableInteger, isPowerOf2 } from '@Tools/math';
import { getDrawStructures } from '@Acquire/findStructure';
import { isValidDateString } from '@Tools/dateTime';

// constants and types
import { INVALID_VALUES, VENUE_NOT_FOUND, ErrorType } from '@Constants/errorConditionConstants';
import type { TournamentRecords } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';

/** The round numbers of each structure, keyed tournamentId → eventId → drawId → structureId. */
type SchedulingRoundsMap = {
  [tournamentId: string]: { [eventId: string]: { [drawId: string]: { [structureId: string]: number[] | undefined } } };
};

type SchedulingIds = {
  tournamentIds: string[];
  structureIds: string[];
  venueIds: string[];
  eventIds: string[];
  drawIds: string[];
};

type ValidateProfileArgs = {
  tournamentRecords?: TournamentRecords;
  schedulingProfile?: unknown;
};
export function validateSchedulingProfile({ tournamentRecords, schedulingProfile }: ValidateProfileArgs): {
  error?: ErrorType;
  valid: boolean;
  info?: string;
} {
  if (!schedulingProfile) return { valid: true };

  if (!Array.isArray(schedulingProfile)) return { valid: false, error: INVALID_VALUES };

  const { venueIds, tournamentsMap } = getAllRelevantSchedulingIds({
    tournamentRecords,
  });

  let error, info;
  const isValid = schedulingProfile.every((dateSchedule) => {
    const { scheduleDate, venues } = dateSchedule;
    if (!isValidDateString(scheduleDate)) {
      return false;
    }
    if (!Array.isArray(venues)) {
      info = 'venues should be an array';
      return false;
    }
    return venues.every((venueProfile) => {
      const { venueId, rounds } = venueProfile;
      if (typeof venueId !== 'string') {
        info = 'venueId should be a string';
        return false;
      }
      if (!Array.isArray(rounds)) {
        info = 'rounds should be an array';
        return false;
      }
      if (!venueIds.includes(venueId)) {
        error = VENUE_NOT_FOUND;
        return false;
      }
      const validRounds = rounds.every((round) => {
        if (!round) {
          info = 'empty round';
          return false;
        }
        const { roundSegment, tournamentId, structureId, roundNumber, eventId, drawId } = round;

        const rounds = tournamentsMap?.[tournamentId]?.[eventId]?.[drawId]?.[structureId];

        const validRound = rounds?.includes(roundNumber);
        if (!validRound) info = 'Invalid rounds';

        const { segmentNumber, segmentsCount } = roundSegment ?? {};
        // TODO(B10): Segment 0 and negative segments validate in a two-segment round.
        const validSegment =
          !roundSegment ||
          (isConvertableInteger(segmentNumber) && isPowerOf2(segmentsCount) && segmentNumber <= segmentsCount);

        if (!validSegment) info = 'Invalid segment';
        return validRound && validSegment;
      });

      return !!validRounds;
    });
  });

  if (!isValid && !error) {
    error = INVALID_VALUES;
  }

  return { valid: !!isValid, error, info };
}

export function tournamentRelevantSchedulingIds(params: {
  tournamentRecord?: Partial<Tournament>;
  tournamentMap?: SchedulingRoundsMap;
  requireCourts?: boolean;
}) {
  const { tournamentRecord = {}, tournamentMap = {}, requireCourts } = params;
  const tournamentIds: string[] = [];
  const structureIds: string[] = [];
  const eventIds: string[] = [];
  const drawIds: string[] = [];
  const venueIds: string[] = (tournamentRecord?.venues ?? [])
    .filter(({ courts }) => !requireCourts || courts?.length)
    .map(({ venueId }) => venueId);
  const tournamentId = tournamentRecord?.tournamentId;

  if (tournamentId) {
    tournamentIds.push(tournamentId);
    tournamentMap[tournamentId] = {};
    const events = tournamentRecord?.events ?? [];
    for (const event of events) {
      const eventId = event.eventId;
      eventIds.push(eventId);
      tournamentMap[tournamentId][eventId] = {};
      const mapParsedInt = (roundNumber: string) => parseInt(roundNumber);
      for (const drawDefinition of event.drawDefinitions ?? []) {
        const drawId = drawDefinition.drawId;
        drawIds.push(drawId);
        tournamentMap[tournamentId][eventId][drawId] = {};
        const { structures } = getDrawStructures({ drawDefinition });
        for (const structure of structures ?? []) {
          const structureId = structure.structureId;
          const { matchUps } = getAllStructureMatchUps({ structure });
          const { roundMatchUps } = getRoundMatchUps({ matchUps });
          const rounds = roundMatchUps && Object.keys(roundMatchUps).map(mapParsedInt);
          tournamentMap[tournamentId][eventId][drawId][structureId] = rounds;
          structureIds.push(structureId);
          const itemStructures = structuresOf(structure);
          if (itemStructures?.length) {
            for (const itemStructure of itemStructures) {
              structureIds.push(itemStructure.structureId);
              // TODO(B10): Each group gets the parent rounds, including rounds played only by another group.
              tournamentMap[tournamentId][eventId][drawId][itemStructure.structureId] = rounds;
            }
          }
        }
      }
    }
  }

  return {
    tournamentMap,
    tournamentIds,
    structureIds,
    venueIds,
    eventIds,
    drawIds,
  };
}

export function getAllRelevantSchedulingIds(params?: { tournamentRecords?: TournamentRecords }) {
  const records = (params?.tournamentRecords && Object.values(params?.tournamentRecords)) ?? [];
  const tournamentsMap: SchedulingRoundsMap = {};
  const { venueIds, eventIds, drawIds, structureIds, tournamentIds } = records.reduce<SchedulingIds>(
    (aggregator, tournamentRecord) => {
      const { tournamentIds, tournamentMap, structureIds, venueIds, eventIds, drawIds } =
        tournamentRelevantSchedulingIds({
          tournamentRecord,
        });
      venueIds.forEach((venueId) => {
        if (!aggregator.venueIds.includes(venueId)) aggregator.venueIds.push(venueId);
      });
      aggregator.tournamentIds.push(...tournamentIds);
      aggregator.structureIds.push(...structureIds);
      aggregator.eventIds.push(...eventIds);
      aggregator.drawIds.push(...drawIds);
      Object.assign(tournamentsMap, tournamentMap);
      return aggregator;
    },
    {
      tournamentIds: [],
      structureIds: [],
      venueIds: [],
      eventIds: [],
      drawIds: [],
    },
  );

  return {
    tournamentsMap,
    tournamentIds,
    structureIds,
    venueIds,
    eventIds,
    drawIds,
  };
}
