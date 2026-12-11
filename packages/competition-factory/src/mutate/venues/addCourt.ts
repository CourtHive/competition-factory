import { validDateAvailability } from '@Validators/validateDateAvailability';
import { extractDate, extractTime, formatDate } from '@Tools/dateTime';
import { courtTemplate } from '@Helpers/scheduling/courtTemplate';
import { decorateResult } from '@Functions/global/decorateResult';
import { addNotice } from '@Global/state/globalState';
import { findVenue } from '@Query/venues/findVenue';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { generateRange } from '@Tools/arrays';
import { isNumeric } from '@Tools/math';
import { UUID } from '@Tools/UUID';

// constants and types
import { Availability, Court, Tournament, Venue } from '@Types/tournamentTypes';
import { MODIFY_VENUE } from '@Constants/topicConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  MISSING_VENUE_ID,
  MISSING_COURTS_INFO,
  VENUE_NOT_FOUND,
  COURT_EXISTS,
  INVALID_VALUES,
} from '@Constants/errorConditionConstants';

type AddCourtArgs = {
  tournamentRecord: Tournament;
  disableNotice?: boolean;
  courtId?: string;
  venueId: string;
  /** the court's attributes; its `courtId` may not yet be present */
  court?: Partial<Court>;
};
export function addCourt({ tournamentRecord, disableNotice, venueId, courtId, court }: AddCourtArgs) {
  const { venue } = findVenue({ tournamentRecord, venueId });
  if (!venue) return { error: VENUE_NOT_FOUND };

  venue.courts ??= [];

  const built = buildCourt({ venue, venueId, courtId, court });
  const courtRecord = built.court;
  if (built.error || !courtRecord) return built;

  venue.courts.push(courtRecord);

  if (!disableNotice) {
    addNotice({
      payload: { venue, tournamentId: tournamentRecord.tournamentId },
      topic: MODIFY_VENUE,
      key: venue.venueId,
    });
  }

  return { ...SUCCESS, court: makeDeepCopy(courtRecord), venueId };
}

/**
 * The court a venue would store, without storing it: refused when the venue (or the courts built before it in the same
 * call, `pending`) already holds its id, or its availability is not valid.
 */
type BuildCourtArgs = {
  court?: AddCourtArgs['court'];
  pending?: Court[];
  courtId?: string;
  venueId: string;
  venue: Venue;
};
export function buildCourt({
  venue,
  venueId,
  courtId,
  court,
  pending = [],
}: BuildCourtArgs): ResultType & { court?: Court } {
  // the ID checked for a duplicate is the one stored: the argument or the court's own, which must agree when both are
  // given; it is never replaced by the court's attributes afterwards
  if (courtId && court?.courtId && court.courtId !== courtId)
    return { error: INVALID_VALUES, info: 'courtId differs from court.courtId' };
  const courtRecord: any = { ...courtTemplate(), venueId, courtId: courtId || court?.courtId || UUID() };

  const courtExists = [...(venue.courts ?? []), ...pending].some(
    (candidate) => candidate.courtId === courtRecord.courtId,
  );
  if (courtExists) return { error: COURT_EXISTS };

  // build new dateAvailability object with date/time extraction
  // an entry without a date is the court's default availability: it gets no date, not `date: ''`
  // a booking keeps every attribute it was given (its ID, capacity, notes...); only its times are normalized
  const dateAvailability = (court?.dateAvailability ?? []).map((availabilty) => ({
    ...availabilty,
    ...(availabilty.date && { date: extractDate(availabilty.date) }),
    startTime: extractTime(availabilty.startTime),
    endTime: extractTime(availabilty.endTime),
    bookings: availabilty.bookings?.map((booking) => ({
      ...booking,
      startTime: extractTime(booking.startTime),
      endTime: extractTime(booking.endTime),
    })),
  }));

  const attributes = Object.keys(courtRecord) as (keyof Court)[];
  for (const attribute of attributes) {
    // the ID and venue are settled above
    if (attribute === 'courtId' || attribute === ('venueId' as keyof Court)) continue;
    // an explicit 0 or false (an altitude, a coordinate, floodlit) is a value; only an absent attribute is skipped
    if (court?.[attribute] != null) {
      if (attribute === 'dateAvailability') {
        const result: any = validDateAvailability({ dateAvailability });
        if (!result.valid && result.error) return result;
        courtRecord.dateAvailability = dateAvailability;
      } else {
        // the court's own copy: a nested attribute (onlineResources, courtDimensions) is not the caller's object
        courtRecord[attribute] = makeDeepCopy(court[attribute], false, true);
      }
    }
  }

  return { court: courtRecord };
}

type ACArgs = AddCourtsArgs & {
  tournamentRecords?: { [key: string]: Tournament };
  tournamentRecord?: Tournament;
  venueId: string;
};
export function addCourts(params: ACArgs) {
  // if tournamentRecord is not linked to other tournamentRecods, only add to tournamentRecord
  const { tournamentRecord, venueId } = params;

  if (typeof venueId !== 'string' || !venueId) return { error: MISSING_VENUE_ID };

  const tournamentRecords =
    params.tournamentRecords ??
    (tournamentRecord && {
      [tournamentRecord.tournamentId]: tournamentRecord,
    }) ??
    {};

  const courtIds: string[] = [];

  // Every record holding the venue is planned before any stores a court: a later record that refused (a courtId it
  // already holds) would otherwise leave the courts stored in the records before it. Each record takes its own copy of
  // the caller's courtIds, so linked records store the same ids and the caller's list is not consumed.
  const commits: (() => ResultType & { courts?: Court[] })[] = [];
  for (const tournamentRecord of Object.values(tournamentRecords)) {
    const { venue } = findVenue({ tournamentRecord, venueId });
    if (!venue) continue;
    const plan = planCourts({ ...params, tournamentRecord, courtIds: params.courtIds && [...params.courtIds] });
    if (!('commit' in plan)) return plan;
    commits.push(plan.commit);
  }

  for (const commit of commits) {
    for (const court of commit().courts ?? []) {
      courtIds.push(court?.courtId);
    }
  }
  const success = commits.length > 0;

  return success ? { ...SUCCESS, courtIds } : { error: VENUE_NOT_FOUND };
}

export type AddCourtsArgs = {
  dateAvailability?: Availability[];
  /** use the venue's venueAbbreviation, numbered, as the court name root */
  venueAbbreviationRoot?: boolean;
  tournamentRecord: Tournament;
  courtNameRoot?: string;
  courtNames?: string[];
  /** per court, by index: the availability attributes (`startTime`, `endTime`, `bookings`, ...) each of `dates` takes */
  courtTimings?: Partial<Availability>[];
  courtsCount?: number;
  courtIds?: string[];
  startTime?: string;
  endTime?: string;
  idPrefix?: string;
  venueId: string;
  dates: string[];
};

export function courtsAdd(params: AddCourtsArgs): ResultType & { courts?: Court[] } {
  const plan = planCourts(params);
  if (!('commit' in plan)) return plan;
  return plan.commit();
}

// the courts a record would store, built and checked without storing them; the commit stores and announces them
function planCourts({
  courtNameRoot = 'Court',
  dateAvailability = [],
  venueAbbreviationRoot,
  tournamentRecord,
  courtNames = [],
  courtTimings,
  courtsCount,
  startTime,
  courtIds,
  endTime,
  idPrefix,
  venueId,
  dates,
}: AddCourtsArgs): ResultType | { commit: () => ResultType & { courts?: Court[] } } {
  if (!venueId) return { error: MISSING_VENUE_ID };
  const result = findVenue({ tournamentRecord, venueId });
  if (result.error) return result;

  const { venue } = result;
  if (!venue) return { error: VENUE_NOT_FOUND };

  // names alone say how many courts there are: the `courtNames.length` fallback was unreachable behind
  // a guard that demanded a numeric courtsCount whatever names were given (M13, 2026-10-17)
  if (!isNumeric(courtsCount) && !courtNames?.length) return { error: MISSING_COURTS_INFO };

  // a numeric string counts as its number: compared as given, every court was written and then refused
  courtsCount = isNumeric(courtsCount) ? Number(courtsCount) : courtNames.length;
  const courts = generateRange(0, courtsCount).map((i) => {
    const courtTiming = courtTimings?.[i];
    const courtAvailability = courtTiming
      ? dates.map((date) => ({
          date: formatDate(date),
          startTime,
          endTime,
          ...courtTiming,
        }))
      : dateAvailability;

    // when courtTiming is provided, also add default availability
    if (courtTiming && startTime && endTime) courtAvailability.push({ startTime, endTime });

    return {
      courtName:
        courtNames[i] ||
        (venueAbbreviationRoot && venue?.venueAbbreviation && `${venue?.venueAbbreviation} ${i + 1}`) ||
        `${courtNameRoot} ${i + 1}`,
      dateAvailability: courtAvailability,
    };
  });

  // every court is built before any is stored: a refusal writes nothing (a court refused after the ones before it
  // were stored left them in the venue)
  const courtRecords: Court[] = [];
  for (const [i, court] of courts.entries()) {
    // shift(), not pop(): courtIds are positional — the caller's first id belongs to the first
    // court. pop() took from the END, so ['c1','c2','c3','c4'] silently produced Court 1 = 'c4'.
    // Harmless while the only such pool was `uuids` (any uuid will do); wrong once callers pass
    // meaningful ids and expect to know which court they named. Consumption (rather than indexing)
    // is kept so a pool shared across venueProfiles still yields unique ids per court.
    const courtId = courtIds?.shift() || (idPrefix && `${idPrefix}-${i + 1}`);
    const built = buildCourt({ venue, venueId, courtId, court, pending: courtRecords });
    if (built.court) courtRecords.push(built.court);
    // an availability refusal names what is wrong with it; it is the same for every court, so it is returned as is
    else if (built.error && built.error !== COURT_EXISTS) return built;
  }

  if (courtRecords.length !== courtsCount) {
    return decorateResult({
      info: 'not all courts could be generated',
      result: { error: INVALID_VALUES },
    });
  }

  const commit = () => {
    venue.courts ??= [];
    venue.courts.push(...courtRecords);
    addNotice({
      payload: { venue, tournamentId: tournamentRecord.tournamentId },
      topic: MODIFY_VENUE,
      key: venue.venueId,
    });
    return { ...SUCCESS, courts: makeDeepCopy(courtRecords) };
  };
  return { commit };
}
