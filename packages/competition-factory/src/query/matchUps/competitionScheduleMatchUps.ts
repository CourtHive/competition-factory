import { getTournamentPublishStatus } from '@Query/tournaments/getTournamentPublishStatus';
import { getCompetitionPublishedDrawDetails } from './getCompetitionPublishedDrawDetails';
import { scheduledSortedMatchUps } from '@Functions/sorters/scheduledSortedMatchUps';
import { matchUpWillNeverBePlayed } from '@Helpers/scheduling/schedulePredicates';
import { isEmbargoed, isVisiblyPublished } from '@Query/publishing/isEmbargoed';
import { getSchedulingProfile } from '@Query/scheduling/getSchedulingProfile';
import { isStructureVisible } from '@Query/publishing/isStructureVisible';
import { getVenuesAndCourts } from '@Query/venues/venuesAndCourtsGetter';
import { courtGridRows } from '@Helpers/scheduling/courtGridRows';
import { canUseCallerMatchUps, groupCallerMatchUps } from './scheduleFromCallerMatchUps';
import { getCompetitionMatchUps } from './getCompetitionMatchUps';
import { getTournamentId } from '@Global/state/globalState';
import { withContextExclusion } from './contextExclusion';
import { isConvertableInteger } from '@Tools/math';
import { extractDate } from '@Tools/dateTime';
import { competitionNow } from '@Tools/clock';

// constants and types
import { ContextProfile, MatchUpFilters, PolicyDefinitions, TournamentRecords } from '@Types/factoryTypes';
import type { DrawPublishingDetails } from '@Types/publishingTypes';
import type {
  CompetitionScheduleMatchUpsResult,
  CourtData,
  TournamentPublishState as PublishState,
} from '@Types/viewTypes';
import { MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { BYE, COMPLETED } from '@Constants/matchUpStatusConstants';
import { PUBLIC } from '@Constants/timeItemConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { HeldMatchUp, HydratedMatchUp } from '@Types/hydrated';

type CompetitionScheduleMatchUpsArgs = {
  tournamentRecords: TournamentRecords;
  policyDefinitions?: PolicyDefinitions;
  courtCompletedMatchUps?: boolean;
  courtByeMatchUps?: boolean;
  alwaysReturnCompleted?: boolean;
  contextFilters?: MatchUpFilters;
  matchUpFilters?: MatchUpFilters;
  contextProfile?: ContextProfile;
  hydrateParticipants?: boolean;
  withCourtGridRows?: boolean;
  activeTournamentId?: string;
  sortDateMatchUps?: boolean;
  minCourtGridRows?: number;
  usePublishState?: boolean;
  sortCourtsData?: boolean;
  nextMatchUps?: boolean;
  status?: string;
  /**
   * The matchUps the caller already holds, read `{ inContext: true }` from the same records (a scheduling client's
   * cache). Used instead of hydrating them again for the plain schedule read (no publish state, context filters or
   * profile, participant hydration, `alwaysReturnCompleted` or `nextMatchUps`); ignored otherwise. Without hydration
   * there is no `mappedParticipants` or `groupInfo` in the result.
   */
  matchUps?: HeldMatchUp[];
};

// the schedule is bucketed, filtered and sorted on hydrated matchUps, so `exclude` redacts only what is returned
export function competitionScheduleMatchUps(
  params: CompetitionScheduleMatchUpsArgs,
): CompetitionScheduleMatchUpsResult {
  return withContextExclusion(params, competitionScheduleMatchUpsUnredacted);
}

/** The caller's matchUps grouped as the hydrating read groups them, when the read may use them and they cover the records. */
function groupedFromCaller(params: CompetitionScheduleMatchUpsArgs, tournamentRecords: TournamentRecords) {
  if (!canUseCallerMatchUps(params)) return undefined;
  // the caller's matchUps are whole hydrated matchUps; the parameter names only what places them
  const matchUps = params.matchUps as HydratedMatchUp[];
  const buckets = groupCallerMatchUps({ tournamentRecords, matchUpFilters: params.matchUpFilters, matchUps });
  return buckets && { ...buckets, groupInfo: undefined, mappedParticipants: undefined };
}

function competitionScheduleMatchUpsUnredacted(
  params: CompetitionScheduleMatchUpsArgs,
): CompetitionScheduleMatchUpsResult {
  if (typeof params?.tournamentRecords !== 'object' || !Object.keys(params?.tournamentRecords).length)
    return { error: MISSING_TOURNAMENT_RECORDS };
  const { courts, venues } = getVenuesAndCourts(params);
  const getResult = getSchedulingProfile(params);
  const schedulingProfile = getResult.schedulingProfile;

  const {
    sortDateMatchUps = true,
    courtCompletedMatchUps,
    courtByeMatchUps,
    alwaysReturnCompleted,
    activeTournamentId,
    tournamentRecords,
    withCourtGridRows,
    minCourtGridRows,
    usePublishState,
    status = PUBLIC,
    sortCourtsData,
  } = params;

  // PUBLISH.STATUS is attached at the tournament level by `publishOrderOfPlay`
  const tournamentId = activeTournamentId ?? getTournamentId() ?? Object.keys(tournamentRecords)[0];
  const tournamentPublishStatus = usePublishState
    ? (getTournamentPublishStatus({ tournamentRecord: tournamentRecords[tournamentId], status }) as PublishState)
    : undefined;

  const allCompletedMatchUps = alwaysReturnCompleted
    ? getCompetitionMatchUps({
        ...params,
        matchUpFilters: {
          ...params.matchUpFilters,
          matchUpStatuses: [COMPLETED],
        },
        contextFilters: params.contextFilters,
      }).completedMatchUps
    : [];

  // if { usePublishState: true } return only completed matchUps unless orderOfPLay is published
  if (usePublishState && !isVisiblyPublished(tournamentPublishStatus?.orderOfPlay, competitionNow())) {
    return {
      completedMatchUps: allCompletedMatchUps,
      dateMatchUps: [],
      courtsData: [],
      venues,
    };
  }

  let publishedDrawIds: string[] | undefined, detailsMap: Record<string, DrawPublishingDetails> | undefined;
  if (usePublishState) {
    ({ drawIds: publishedDrawIds, detailsMap } = getCompetitionPublishedDrawDetails({ tournamentRecords, status }));
  }

  if (publishedDrawIds?.length) {
    params.contextFilters ??= {};
    if (params.contextFilters.drawIds) {
      params.contextFilters.drawIds = params.contextFilters.drawIds.filter((drawId) =>
        publishedDrawIds!.includes(drawId),
      );
    } else {
      params.contextFilters.drawIds = publishedDrawIds;
    }
  }

  const publishedOrderOfPlay = tournamentPublishStatus?.orderOfPlay;

  applyPublishedEventIdFilter(params, publishedOrderOfPlay);

  const earlyReturn = applyPublishedScheduledDatesFilter(params, publishedOrderOfPlay, {
    allCompletedMatchUps,
    alwaysReturnCompleted,
    venues,
  });
  if (earlyReturn) return earlyReturn;

  applyCompletedExclusion(params, alwaysReturnCompleted);

  const {
    completedMatchUps,
    upcomingMatchUps,
    pendingMatchUps,
    abandonedMatchUps,
    byeMatchUps,
    groupInfo,
    mappedParticipants,
  } =
    groupedFromCaller(params, tournamentRecords) ??
    getCompetitionMatchUps({
      ...params,
      // draw, structure and round visibility are read under the same status key as the order of play
      status,
      matchUpFilters: params.matchUpFilters,
      contextFilters: params.contextFilters,
    });

  let relevantMatchUps = [...(upcomingMatchUps ?? []), ...(pendingMatchUps ?? [])];

  // BYE matchUps are bucketed out of the schedule by default — there are tens of
  // thousands of them and none are played. But a BYE that HOLDS A COURT is a
  // different animal: assigning a BYE deliberately preserves scheduling (a director
  // may be mid-swap), so the slot really is taken, and hiding it produced exactly the
  // failure this option exists to prevent — an invisible occupant that the operator
  // then double-books, reported as a conflict against a cell that was never drawn.
  //
  // Opt-in, and narrowed to court-holders: a date/time-only BYE occupies no grid cell,
  // and publishing surfaces (`usePublishState`) must not start emitting byes.
  if (courtByeMatchUps) {
    const scheduledDate = params.matchUpFilters?.scheduledDate;
    const onDate = (matchUp: HydratedMatchUp) =>
      matchUp.schedule?.courtId && (!scheduledDate || matchUp.schedule?.scheduledDate === scheduledDate);
    // and the exits the cascade produced that hold a court — decided, never played, the same
    // invisible occupant a BYE is; they sit in the completed bucket by status
    const producedExits = (completedMatchUps ?? []).filter(
      (matchUp) => matchUp.matchUpStatus !== BYE && matchUpWillNeverBePlayed({ matchUp }),
    );
    const already = new Set(relevantMatchUps.map((matchUp) => matchUp.matchUpId));
    relevantMatchUps = relevantMatchUps.concat(
      [...(byeMatchUps ?? []), ...producedExits].filter(
        (matchUp) => onDate(matchUp) && !already.has(matchUp.matchUpId),
      ),
    );
  }

  if (detailsMap && (!publishedDrawIds?.length || Object.keys(detailsMap).length)) {
    relevantMatchUps = relevantMatchUps.filter((matchUp) => filterByPublishState(matchUp, detailsMap!));
  }

  if (detailsMap && usePublishState) {
    relevantMatchUps = relevantMatchUps.filter((matchUp) => filterByRoundVisibility(matchUp, detailsMap!));
  }

  // a date released on its own clock (`publishOrderOfPlay({ dateEmbargoes })`) is withheld until its embargo lifts.
  // Applied to the matchUps rather than folded into `scheduledDates`, because an empty `scheduledDates` means EVERY
  // date, and "every date except the embargoed ones" is a set the date filter cannot express.
  const embargoedDates = usePublishState ? getEmbargoedDates(publishedOrderOfPlay) : undefined;
  if (embargoedDates?.size) {
    relevantMatchUps = relevantMatchUps.filter(
      (matchUp) => !embargoedDates.has(extractDate(matchUp.schedule?.scheduledDate)),
    );
  }

  const dateMatchUps = sortDateMatchUps
    ? scheduledSortedMatchUps({ matchUps: relevantMatchUps, schedulingProfile })
    : relevantMatchUps;

  const courtsData = courts?.map((court): CourtData => {
    const matchUps = getCourtMatchUps(court);
    return {
      surfaceCategory: court?.surfaceCategory ?? '',
      matchUps,
      ...court,
    };
  });

  const result: CompetitionScheduleMatchUpsResult = {
    completedMatchUps: alwaysReturnCompleted ? allCompletedMatchUps : completedMatchUps, // completed matchUps for the filter date
    mappedParticipants: params.hydrateParticipants ? undefined : mappedParticipants,
    dateMatchUps, // all incomplete matchUps for the filter date
    courtsData,
    groupInfo,
    venues,
  };

  if (withCourtGridRows) {
    const scheduledDate = params.matchUpFilters?.scheduledDate;
    // Only dated matchUps NOT yet assigned to a court need a spare landing row
    // in the grid. Court-assigned matchUps already occupy a cell at their
    // courtOrder (and courtGridRows floors rows at the highest courtOrder), so
    // counting them here would pad the grid with empty trailing rows — one per
    // pending matchUp — well beyond the busiest court's order.
    const unplacedMatchUpsCount = dateMatchUps.filter(
      (matchUp) => !matchUp.schedule?.courtId && !matchUp.schedule?.allocatedCourts?.length,
    ).length;
    const { rows, courtPrefix } = courtGridRows({
      minRowsCount: Math.max(minCourtGridRows || 0, unplacedMatchUpsCount),
      scheduledDate,
      courtsData,
    });
    result.courtPrefix = courtPrefix; /* pass through for access to internal defaults by consumer */
    result.rows = rows;
  }

  return { ...result, ...SUCCESS };

  function getCourtMatchUps({ courtId }: Pick<CourtData, 'courtId'>) {
    const matchUpsToConsider = courtCompletedMatchUps
      ? dateMatchUps.concat(completedMatchUps ?? [], abandonedMatchUps ?? [])
      : dateMatchUps;
    const courtMatchUps = matchUpsToConsider.filter(
      (matchUp) =>
        matchUp.schedule?.courtId === courtId ||
        matchUp.schedule?.allocatedCourts?.map(({ courtId }) => courtId).includes(courtId),
    );

    return sortCourtsData
      ? scheduledSortedMatchUps({
          matchUps: courtMatchUps,
          schedulingProfile,
        })
      : courtMatchUps;
  }
}

/** the scheduled dates whose own embargo has not lifted yet */
function getEmbargoedDates(publishedOrderOfPlay: PublishState['orderOfPlay']): Set<string> | undefined {
  const dateEmbargoes = publishedOrderOfPlay?.dateEmbargoes;
  if (!dateEmbargoes) return undefined;
  const dates = Object.entries(dateEmbargoes)
    .filter(([, embargo]) => isEmbargoed({ embargo: embargo as string }, competitionNow()))
    .map(([date]) => date);
  return new Set(dates);
}

function applyPublishedEventIdFilter(
  params: CompetitionScheduleMatchUpsArgs,
  publishedOrderOfPlay: PublishState['orderOfPlay'],
) {
  if (!publishedOrderOfPlay?.eventIds?.length) return;

  params.matchUpFilters ??= {};
  if (params.matchUpFilters?.eventIds) {
    if (params.matchUpFilters.eventIds.length) {
      params.matchUpFilters.eventIds = params.matchUpFilters.eventIds.filter((eventId) =>
        publishedOrderOfPlay.eventIds!.includes(eventId),
      );
    } else {
      params.matchUpFilters.eventIds = publishedOrderOfPlay.eventIds;
    }
  } else {
    params.matchUpFilters.eventIds = publishedOrderOfPlay.eventIds;
  }
}

function applyPublishedScheduledDatesFilter(
  params: CompetitionScheduleMatchUpsArgs,
  publishedOrderOfPlay: PublishState['orderOfPlay'],
  {
    allCompletedMatchUps,
    alwaysReturnCompleted,
    venues,
  }: {
    allCompletedMatchUps?: HydratedMatchUp[];
    alwaysReturnCompleted?: boolean;
    venues: CompetitionScheduleMatchUpsResult['venues'];
  },
) {
  if (!publishedOrderOfPlay?.scheduledDates?.length) return undefined;

  params.matchUpFilters ??= {};

  if (params.matchUpFilters.scheduledDate && !params.matchUpFilters.scheduledDates) {
    params.matchUpFilters.scheduledDates = [params.matchUpFilters.scheduledDate];
  }

  const hadCallerDates = params.matchUpFilters.scheduledDates && params.matchUpFilters.scheduledDates.length > 0;

  if (params.matchUpFilters.scheduledDates) {
    if (params.matchUpFilters.scheduledDates.length) {
      params.matchUpFilters.scheduledDates = params.matchUpFilters.scheduledDates.filter((scheduledDate) =>
        publishedOrderOfPlay.scheduledDates!.includes(scheduledDate),
      );
    } else {
      params.matchUpFilters.scheduledDates = publishedOrderOfPlay.scheduledDates;
    }
  } else {
    params.matchUpFilters.scheduledDates = publishedOrderOfPlay.scheduledDates;
  }

  if (hadCallerDates && !params.matchUpFilters.scheduledDates?.length) {
    return {
      completedMatchUps: alwaysReturnCompleted ? allCompletedMatchUps : [],
      dateMatchUps: [],
      courtsData: [],
      venues,
      ...SUCCESS,
    };
  }

  delete params.matchUpFilters.scheduledDate;
  return undefined;
}

function applyCompletedExclusion(params: CompetitionScheduleMatchUpsArgs, alwaysReturnCompleted: boolean | undefined) {
  if (!alwaysReturnCompleted) return;

  params.matchUpFilters ??= {};
  if (params.matchUpFilters?.excludeMatchUpStatuses?.length) {
    if (!params.matchUpFilters.excludeMatchUpStatuses.includes(COMPLETED)) {
      params.matchUpFilters.excludeMatchUpStatuses.push(COMPLETED);
    }
  } else {
    params.matchUpFilters.excludeMatchUpStatuses = [COMPLETED];
  }
}

function filterByPublishState(matchUp: HydratedMatchUp, detailsMap: Record<string, DrawPublishingDetails>) {
  const { drawId, structureId, stage } = matchUp;
  if (!isVisiblyPublished(detailsMap?.[drawId]?.publishingDetail, competitionNow())) return false;
  return isStructureVisible({ drawDetail: detailsMap[drawId], structureId, stage });
}

function filterByRoundVisibility(matchUp: HydratedMatchUp, detailsMap: Record<string, DrawPublishingDetails>) {
  const { drawId, structureId, roundNumber } = matchUp;
  if (!isConvertableInteger(roundNumber)) return true;

  const structureDetail = detailsMap[drawId]?.structureDetails?.[structureId];
  if (!structureDetail) return true;

  const { scheduledRounds, roundLimit } = structureDetail;

  if (isConvertableInteger(roundLimit) && roundNumber! > roundLimit!) return false;

  if (scheduledRounds) {
    const roundDetail = scheduledRounds[roundNumber!];
    if (!roundDetail) return true;

    if (!roundDetail.published) return false;

    if (isEmbargoed(roundDetail, competitionNow())) {
      matchUp.schedule = undefined;
      return true;
    }
  }

  return true;
}
