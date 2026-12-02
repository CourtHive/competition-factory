import { processNextMatchUps } from '@Mutate/matchUps/schedule/scheduleMatchUps/processNextMatchUps';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { hasByeSide } from '@Mutate/matchUps/schedule/byeScheduling';

// constants
import { ErrorType } from '@Constants/errorConditionConstants';
import { MATCHUPS } from '@Constants/attributeConstants';
import {
  BYE,
  ABANDONED,
  DEFAULTED,
  RETIRED,
  WALKOVER,
  COMPLETED,
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
} from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

type MatchUpsToScheduleMap = {
  matchUpMap: { [tournamentId: string]: { [drawId: string]: (HydratedMatchUp | undefined)[] } };
};
/** by tournamentId and drawId, the matchUps to schedule */
type MatchUpMap = { [tournamentId: string]: { [drawId: string]: HydratedMatchUp[] } };

type GetMatchUpsToScheduleArgs = {
  matchUpScheduleTimes?: { [key: string]: string };
  /** by matchUpId, the earliest time it may start; updated for the matchUps to schedule */
  matchUpNotBeforeTimes?: { [matchUpId: string]: string };
  dateScheduledMatchUpIds?: string[];
  orderedMatchUpIds?: string[];
  clearDate?: boolean;
  matchUps: HydratedMatchUp[];
};

export function getMatchUpsToSchedule(params: GetMatchUpsToScheduleArgs): {
  matchUpsToSchedule?: HydratedMatchUp[];
  error?: ErrorType;
  /** by tournamentId and drawId, the matchUps to schedule; empty without matchUpNotBeforeTimes */
  matchUpMap?: MatchUpMap;
} {
  const paramsCheck = checkRequiredParameters(params, [{ [MATCHUPS]: true }]);
  if (paramsCheck.error) return paramsCheck;

  const {
    dateScheduledMatchUpIds = [],
    matchUpNotBeforeTimes,
    matchUpScheduleTimes,
    orderedMatchUpIds,
    clearDate,
    matchUps,
  } = params;
  const alreadyScheduledMatchUpIds = matchUpScheduleTimes ? Object.keys(matchUpScheduleTimes) : [];

  // this must be done to preserve the order of matchUpIds
  const matchUpsToSchedule = (orderedMatchUpIds ?? [])
    .map((matchUpId) => matchUps.find((matchUp) => matchUp.matchUpId === matchUpId))
    .filter(Boolean)
    .filter((matchUp) => {
      // only a matchUp already timed is left where it is: one dated on the day without a time is to be timed
      // (scheduling-pipeline.md § 4 step 2)
      const timedOnDate = !!matchUp!.schedule?.scheduledTime && dateScheduledMatchUpIds.includes(matchUp!.matchUpId);
      const alreadyScheduled = !clearDate && (timedOnDate || alreadyScheduledMatchUpIds.includes(matchUp!.matchUpId));

      // prettier-ignore
      const doNotSchedule = ([
        BYE,
        DEFAULTED,
        COMPLETED,
        ABANDONED,
        RETIRED,
        WALKOVER,
        DOUBLE_WALKOVER,
        DOUBLE_DEFAULT,
      ] as (string | undefined)[]).includes(matchUp?.matchUpStatus);

      // a completed matchUp is never scheduled again; nor is a line of a BYE dual, which has a BYE side
      return !alreadyScheduled && !matchUp!.winningSide && !doNotSchedule && !hasByeSide(matchUp);
    });

  // for optimization, build up an object for each tournament and an array for each draw with target matchUps
  // keep track of matchUps counts per participant and don't add matchUps for participants beyond those limits
  const matchUpMap = matchUpNotBeforeTimes
    ? matchUpsToSchedule.reduce(
        (aggregator, matchUp) => {
          const { drawId, tournamentId } = matchUp!;

          if (!aggregator.matchUpMap[tournamentId]) aggregator.matchUpMap[tournamentId] = {};
          if (!aggregator.matchUpMap[tournamentId][drawId]) {
            aggregator.matchUpMap[tournamentId][drawId] = [matchUp];
          } else {
            aggregator.matchUpMap[tournamentId][drawId].push(matchUp);
          }

          // since this matchUp is to be scheduled, update the matchUpNotBeforeTimes
          processNextMatchUps({
            matchUpNotBeforeTimes,
            // a matchUp about to be (re)scheduled raises no not-before time from where it was timed before, which may
            // be another date: its targets wait only for where it is placed now (§ 4 step 2)
            matchUp: { ...matchUp!, schedule: { ...matchUp!.schedule, timeAfterRecovery: undefined } },
          });

          return aggregator;
        },
        { matchUpMap: {} } as MatchUpsToScheduleMap,
      ).matchUpMap
    : {};

  // every matchUp listed is one found in matchUps (filter(Boolean))
  return { matchUpsToSchedule, matchUpMap } as { matchUpsToSchedule: HydratedMatchUp[]; matchUpMap: MatchUpMap };
}
