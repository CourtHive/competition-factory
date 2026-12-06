import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getContainedStructures } from '@Query/drawDefinition/getContainedStructures';
import { allCompetitionMatchUps } from '@Query/matchUps/getAllCompetitionMatchUps';
import { findMatchUpFormatTiming } from '@Acquire/findMatchUpFormatTiming';
import { timingCategoryType } from '@Query/event/timingCategoryType';
import { timingCategoryName } from '@Query/event/timingCategoryName';
import { isConvertableInteger, isPowerOf2 } from '@Tools/math';
import { matchUpSort } from '@Functions/sorters/matchUpSort';
import { getMatchUpId } from '@Functions/global/extractors';
import { filterMatchUps } from '@Query/filterMatchUps';
import { findEvent } from '@Acquire/findEvent';

// constants and types
import { ErrorType, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { BYE, completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { ScheduleProfileRound, Tournament } from '@Types/tournamentTypes';
import { ANY_OF, ARRAY, OF_TYPE } from '@Constants/attributeConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { HydratedMatchUp } from '@Types/hydrated';

type GetScheduledRoundsDetailsArgs = {
  tournamentRecords?: { [key: string]: Tournament };
  scheduleCompletedMatchUps?: boolean;
  containedStructureIds?: string[]; // optional to support calling method outside of scheduleProfileRounds
  matchUps?: HydratedMatchUp[]; // optional to support calling method outside of scheduleProfileRounds
  tournamentRecord?: Tournament;
  periodLength?: number;
  /** refused when not an array */
  rounds?: ScheduleProfileRound[];
};

/** the timing of a profiled round's matchUps: one detail per round, `undefined` for a round with no timed format */
export type ScheduledRoundsDetail = {
  roundPeriodLength: number;
  recoveryMinutes: number;
  averageMinutes?: number;
  matchUpIds: string[];
  /** `${averageMinutes}|${roundPeriodLength}`: rounds sharing it share a scheduling cadence */
  hash: string;
};

/** a matchUp's minutes, by matchUpId */
export type ScheduledMatchUpMinutes = {
  typeChangeRecoveryMinutes: number;
  recoveryMinutes: number;
  averageMinutes?: number;
};
type RoundError = { error: ErrorType; round: ScheduleProfileRound };
/**
 * A profiled round as the details read it: by the tournament, event, draw, structure and round it names. A round that
 * omits one is read the same way and matches no matchUps.
 */
type ProfiledRound = ScheduleProfileRound & {
  tournamentId: string;
  structureId: string;
  roundNumber: number;
  eventId: string;
  drawId: string;
};
type RoundsDetailsResult = {
  greatestAverageMinutes?: number;
  scheduledRoundsDetails?: (ScheduledRoundsDetail | undefined)[];
  orderedMatchUpIds?: string[];
  /** per matchUpFormat, the first matchUp of that format (currently unused) */
  matchUpFormatCohorts?: { [matchUpFormat: string]: HydratedMatchUp[] };
  roundErrors?: RoundError[];
  recoveryMinutesMap?: { [matchUpId: string]: number };
  averageMinutesMap?: { [matchUpId: string]: number | undefined };
  error?: ErrorType;
  success?: boolean;
  minutesMap?: { [matchUpId: string]: ScheduledMatchUpMinutes };
  info?: unknown;
};
export function getScheduledRoundsDetails(params: GetScheduledRoundsDetailsArgs): RoundsDetailsResult {
  const paramsCheck = checkRequiredParameters(params, [
    { [ANY_OF]: { tournamentRecords: false, tournamentRecord: false } },
    { rounds: true, [OF_TYPE]: ARRAY },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const { scheduleCompletedMatchUps, periodLength = 30 } = params;

  const tournamentRecords =
    params.tournamentRecords ??
    (params.tournamentRecord && {
      [params.tournamentRecord.tournamentId]: params.tournamentRecord,
    }) ??
    {};
  if (typeof tournamentRecords !== 'object') return { error: MISSING_TOURNAMENT_RECORDS };

  const matchUpFormatCohorts: Record<string, HydratedMatchUp[]> = {};
  const hashes: string[] = [];
  const orderedMatchUpIds: string[] = [];
  const roundErrors: RoundError[] = [];
  // checkRequiredParameters refused rounds that are not an array
  const rounds = params.rounds!.toSorted((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)) as ProfiledRound[];

  // ---------------------------------------------------------
  // populate required variables if not provided by parameters
  const containedStructureIds =
    params.containedStructureIds ??
    Object.assign(
      {},
      ...Object.values(tournamentRecords).map(
        (tournamentRecord) => getContainedStructures({ tournamentRecord }).containedStructures,
      ),
    );

  const matchUps = params.matchUps ?? allCompetitionMatchUps({ nextMatchUps: true, tournamentRecords }).matchUps;
  // ---------------------------------------------------------

  let greatestAverageMinutes = 0;
  const recoveryMinutesMap: Record<string, number> = {};
  const averageMinutesMap: Record<string, number | undefined> = {};
  const minutesMap: Record<string, ScheduledMatchUpMinutes> = {};

  const scheduledRoundsDetails = rounds.flatMap((round) => {
    const roundPeriodLength = round.periodLength || periodLength;
    const structureIds: string[] = [];
    if (containedStructureIds?.[round.structureId]) {
      structureIds.push(...containedStructureIds[round.structureId]);
    } else {
      structureIds.push(round.structureId);
    }
    let roundMatchUps = matchUps
      ? filterMatchUps({
          tournamentIds: [round.tournamentId],
          roundNumbers: [round.roundNumber],
          matchUpIds: round.matchUpIds,
          eventIds: [round.eventId],
          drawIds: [round.drawId],
          processContext: true,
          structureIds,
          matchUps,
        }).sort(matchUpSort)
      : [];

    // filter by roundSegment
    // both are absent on an unsegmented round; the integer checks below stop it there
    const { segmentNumber, segmentsCount } = (round.roundSegment ?? {}) as NonNullable<
      ScheduleProfileRound['roundSegment']
    >;

    if (
      isConvertableInteger(segmentNumber) &&
      isPowerOf2(roundMatchUps?.length) &&
      isPowerOf2(segmentsCount) &&
      segmentNumber > 0 &&
      segmentNumber <= segmentsCount &&
      segmentsCount < roundMatchUps?.length &&
      !round.matchUpIds?.length
    ) {
      const segmentSize = roundMatchUps.length / segmentsCount;
      const firstSegmentIndex = segmentSize * (segmentNumber - 1);
      roundMatchUps = roundMatchUps.slice(firstSegmentIndex, firstSegmentIndex + segmentSize);
    }

    const tournamentRecord = tournamentRecords[round.tournamentId];
    const event = findEvent({
      drawId: round.drawId,
      tournamentRecord,
    }).event;

    const matchUpFormatOrder: string[] = [];
    for (const matchUp of roundMatchUps) {
      const matchUpFormat = matchUp.matchUpFormat;
      if (matchUpFormat) {
        if (!matchUpFormatCohorts[matchUpFormat]) {
          matchUpFormatCohorts[matchUpFormat] = [];
          matchUpFormatCohorts[matchUpFormat].push(matchUp);
        }
        matchUpFormatOrder.push(matchUpFormat);
      }
    }

    for (const matchUpFormat of matchUpFormatOrder) {
      const { category } = event ?? {};
      const { typeChangeRecoveryMinutes, recoveryMinutes, averageMinutes, error } = findMatchUpFormatTiming({
        categoryName: timingCategoryName(event),
        categoryType: timingCategoryType(category),
        tournamentId: round.tournamentId,
        eventId: round.eventId,
        drawId: round.drawId,
        tournamentRecords,
        matchUpFormat,
        // a line is timed by its own type, never by its TEAM event's
        eventType: matchUpFormatCohorts[matchUpFormat]?.[0]?.matchUpType ?? event?.eventType,
      });
      if (error) {
        // a round whose timing cannot be found is reported as an error, not as a scheduled round
        roundErrors.push({ error, round });
        return undefined;
      }

      const matchUpIds = roundMatchUps
        .filter(
          (rm: any) =>
            // don't attempt to scheduled completed matchUpstatuses unless explicit override
            (scheduleCompletedMatchUps || !completedMatchUpStatuses.includes(rm.matchUpStatus)) &&
            rm.matchUpStatus !== BYE,
        )
        .map(getMatchUpId);

      matchUpIds.forEach((matchUpId) => {
        minutesMap[matchUpId] = {
          typeChangeRecoveryMinutes,
          recoveryMinutes,
          averageMinutes,
        };
        recoveryMinutesMap[matchUpId] = recoveryMinutes;
        averageMinutesMap[matchUpId] = averageMinutes;
      });
      orderedMatchUpIds.push(...matchUpIds);

      greatestAverageMinutes = Math.max(averageMinutes || 0, greatestAverageMinutes);
      const hash = `${averageMinutes}|${roundPeriodLength}`;
      if (!hashes.includes(hash)) hashes.push(hash);

      return {
        roundPeriodLength,
        recoveryMinutes,
        averageMinutes,
        matchUpIds,
        hash,
      };
    }
    return undefined;
  });

  return {
    scheduledRoundsDetails,
    greatestAverageMinutes,
    matchUpFormatCohorts,
    recoveryMinutesMap,
    averageMinutesMap,
    orderedMatchUpIds,
    minutesMap,
    ...(roundErrors.length ? { roundErrors } : {}),
    ...SUCCESS,
  };
}
