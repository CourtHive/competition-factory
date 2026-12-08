import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { applyVenueConstraints } from './applyVenueConstraints';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { isObject } from '@Tools/objects';

// constants
import { DISABLED } from '@Constants/extensionConstants';
import { Availability, Venue, Court } from '@Types/tournamentTypes';

export function getInContextCourt({
  convertExtensions,
  ignoreDisabled,
  venue,
  court,
  dates = [],
}: {
  convertExtensions?: boolean;
  ignoreDisabled?: boolean;
  venue: Venue;
  court: Court;
  dates?: string[];
}) {
  const inContextCourt = {
    ...makeDeepCopy(court, convertExtensions, true),
    venueId: venue.venueId,
  };
  const disabledValue = firstClassOrExtension({ element: court, attribute: 'disabled', name: DISABLED });
  const disabledDates: string[] | undefined =
    isObject(disabledValue) && Array.isArray(disabledValue.dates) ? disabledValue.dates : undefined;
  // `disabled: false` (or an object without dates) leaves the court enabled
  const disabled = ignoreDisabled && (disabledValue === true || !!disabledDates);

  if (!disabled) {
    applyVenueConstraints({ inContextCourt, venue });
    return { inContextCourt };
  }

  // a court disabled outright has no availability, and venue hours do not give it any
  if (disabledValue === true) {
    inContextCourt.dateAvailability = [];
    return { inContextCourt };
  }

  // a court disabled on some dates: venue hours are inherited only by a court with no availability of its own, and
  // are then subject to the same disabled dates; a court whose own availability falls only on disabled dates is left
  // with none rather than given the venue's
  const ownAvailability = inContextCourt.dateAvailability ?? [];
  if (!ownAvailability.length) {
    applyVenueConstraints({ inContextCourt, venue });
    inContextCourt.dateAvailability = withoutDisabledDates(inContextCourt.dateAvailability, dates, disabledDates!);
  } else {
    inContextCourt.dateAvailability = withoutDisabledDates(ownAvailability, dates, disabledDates!);
    if (inContextCourt.dateAvailability.length) applyVenueConstraints({ inContextCourt, venue });
  }

  return { inContextCourt };
}

// Dated entries on disabled dates are dropped, as is the undated entry (no date) which is projected below.
function withoutDisabledDates(availability: Availability[] = [], dates: string[], disabledDates: string[]) {
  return availability
    .filter(({ date }) => date && !disabledDates.includes(date))
    .concat(undatedOnDates({ availability, dates, disabledDates }));
}

// The undated availability holds on every date the court is not disabled. Dropped above, it is kept as a dated entry
// for each date the caller asked about that has no entry of its own, so a court disabled on one date keeps its hours
// on the others.
function undatedOnDates({
  availability,
  disabledDates,
  dates,
}: {
  availability?: Availability[];
  disabledDates?: string[];
  dates: string[];
}): Availability[] {
  const undated = availability?.find(({ date }) => !date);
  if (!undated) return [];
  const dated = new Set((availability ?? []).map(({ date }) => date).filter(Boolean));
  return dates
    .filter((date) => !dated.has(date) && !disabledDates?.includes(date))
    .map((date) => ({ ...undated, date }));
}
