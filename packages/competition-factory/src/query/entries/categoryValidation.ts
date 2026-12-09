import { getParticipantScaleItem } from '@Query/participant/getParticipantScaleItem';
import { resolveScaleValueNumber } from '@Query/scales/resolveScaleValue';
import { getCategoryAgeDetails } from '@Query/event/getCategoryAgeDetails';
import { extractDate, isValidDateString } from '@Tools/dateTime';

// constants and types
import { INVALID_DATE, MISSING_DATE_RANGE, ErrorType } from '@Constants/errorConditionConstants';
import { Category, Event, Participant, Tournament } from '@Types/tournamentTypes';

export interface CategoryRejection {
  participantId: string;
  participantName?: string;
  rejectionReasons: RejectionReason[];
}

export interface RejectionReason {
  type: 'age' | 'rating';
  reason: string;
  details: AgeRejectionDetails | RatingRejectionDetails;
  /**
   * The data needed to decide was ABSENT — this is not a finding that the participant breaches a
   * rule. A missing birthDate and an age outside the category range are both "not valid" to
   * `addEventEntries`, which rejects either way, but they are opposite answers to a person asking
   * whether they may enter: one is "no", the other is "nobody can tell yet".
   *
   * Consumed by {@link getParticipantEligibility}, which reports `indeterminate` rather than
   * `eligible: false` when every reason carries this flag. Entry behaviour is deliberately
   * unchanged — see that function.
   */
  indeterminate?: boolean;
}

export interface AgeRejectionDetails {
  birthDate?: string;
  birthYear?: number;
  ageAtStart?: number;
  ageAtEnd?: number;
  requiredMin?: number;
  requiredMax?: number;
}

export interface RatingRejectionDetails {
  ratingType?: string;
  ratingValue?: number;
  requiredMin?: number;
  requiredMax?: number;
}

interface DateRange {
  startDate: string;
  endDate: string;
}

/**
 * Get the event date range, falling back to tournament dates
 */
export function getEventDateRange(event: Event, tournamentRecord?: Tournament): DateRange | { error: ErrorType } {
  const startDate = event.startDate || tournamentRecord?.startDate;
  const endDate = event.endDate || tournamentRecord?.endDate;

  if (!startDate || !endDate) {
    return { error: MISSING_DATE_RANGE };
  }

  if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
    return { error: INVALID_DATE };
  }

  return { startDate, endDate };
}

/**
 * Calendar-year age for a year-precision DOB: the age a player reaches during
 * `atDate`'s calendar year (year − birthYear). This is the standard junior
 * eligibility convention used when only the birth year is known.
 */
export function calendarYearAge(birthYear: number, atDate: string): number {
  return Number(extractDate(atDate).split('-')[0]) - birthYear;
}

/**
 * Calculate age at a specific date
 */
export function calculateAge(birthDate: string, atDate: string): number {
  const birth = new Date(extractDate(birthDate));
  const at = new Date(extractDate(atDate));

  let age = at.getFullYear() - birth.getFullYear();
  const monthDiff = at.getMonth() - birth.getMonth();

  // Adjust if birthday hasn't occurred yet this year
  if (monthDiff < 0 || (monthDiff === 0 && at.getDate() < birth.getDate())) {
    age--;
  }

  return age;
}

/**
 * Check if age falls within required range
 */
export function checkAgeInRange(age: number, ageMin?: number, ageMax?: number): boolean {
  if (ageMin !== undefined && age < ageMin) return false;
  if (ageMax !== undefined && age > ageMax) return false;
  return true;
}

/**
 * Check if category is a combined age category (for pairs/teams)
 * Combined categories like C50-70 should not validate individual participants
 */
function isCombinedAgeCategory(category: Category): boolean {
  // Check for combined age category code format (C##-##)
  const combinedPattern = /^C\d{1,2}-\d{1,2}$/;
  return combinedPattern.test(category.ageCategoryCode || '');
}

/**
 * Whether the category bounds the SUM of a pair's ratings rather than an individual's.
 *
 * The rating counterpart to {@link isCombinedAgeCategory}. Combined age announces itself through an
 * `ageCategoryCode` (`C50-70`); combined rating has no code convention, so it is stated explicitly
 * with `combinedRatingMin`/`combinedRatingMax`.
 */
function isCombinedRatingCategory(category: Category): boolean {
  return category.combinedRatingMin !== undefined || category.combinedRatingMax !== undefined;
}

/**
 * Validate participant age against category constraints
 * Participant must be valid throughout the entire event period
 *
 * Note: Combined age categories (e.g., C50-70) are skipped as they apply to pairs/teams, not individuals
 */
export function validateParticipantAge(
  participant: Participant,
  category: Category,
  startDate: string,
  endDate: string,
): { valid: boolean; indeterminate?: boolean; reason?: string; details?: any } {
  // Skip validation for combined age categories (these are for pairs/teams, not individuals)
  if (isCombinedAgeCategory(category)) {
    return { valid: true };
  }

  // If there's an ageCategoryCode but no ageMin/ageMax, extract them using getCategoryAgeDetails
  let effectiveAgeMin = category.ageMin;
  let effectiveAgeMax = category.ageMax;

  if (category.ageCategoryCode && !effectiveAgeMin && !effectiveAgeMax) {
    const categoryDetails = getCategoryAgeDetails({
      consideredDate: startDate,
      category,
    });

    if (!categoryDetails.error) {
      effectiveAgeMin = categoryDetails.ageMin;
      effectiveAgeMax = categoryDetails.ageMax;
    }
  }

  // No age restrictions
  if (!effectiveAgeMin && !effectiveAgeMax) {
    return { valid: true };
  }

  const birthDate = participant.person?.birthDate;
  const birthYear = participant.person?.birthYear;
  if (!birthDate && birthYear === undefined) {
    return {
      valid: false,
      indeterminate: true,
      reason: 'Missing birthDate or birthYear',
      details: {
        requiredMin: effectiveAgeMin,
        requiredMax: effectiveAgeMax,
      },
    };
  }

  // DOB detail echoed in rejections; birthDate is authoritative when present.
  const dobDetails: { birthDate?: string; birthYear?: number } = birthDate ? { birthDate } : { birthYear };

  // Check age at event start and end. birthDate gives exact age; a year-precision
  // birthYear falls back to the calendar-year convention (age = year − birthYear).
  const ageAtStart = birthDate ? calculateAge(birthDate, startDate) : calendarYearAge(birthYear as number, startDate);
  const ageAtEnd = birthDate ? calculateAge(birthDate, endDate) : calendarYearAge(birthYear as number, endDate);

  // Check if valid throughout event period
  const validAtStart = checkAgeInRange(ageAtStart, effectiveAgeMin, effectiveAgeMax);
  const validAtEnd = checkAgeInRange(ageAtEnd, effectiveAgeMin, effectiveAgeMax);

  if (!validAtStart) {
    const rangeStr = [
      effectiveAgeMin === undefined ? null : `min: ${effectiveAgeMin}`,
      effectiveAgeMax === undefined ? null : `max: ${effectiveAgeMax}`,
    ]
      .filter(Boolean)
      .join(', ');

    return {
      valid: false,
      reason: `Age ${ageAtStart} at event start (${startDate}) outside range [${rangeStr}]`,
      details: {
        ...dobDetails,
        ageAtStart,
        ageAtEnd,
        requiredMin: effectiveAgeMin,
        requiredMax: effectiveAgeMax,
      },
    };
  }

  if (!validAtEnd) {
    const rangeStr = [
      effectiveAgeMin === undefined ? null : `min: ${effectiveAgeMin}`,
      effectiveAgeMax === undefined ? null : `max: ${effectiveAgeMax}`,
    ]
      .filter(Boolean)
      .join(', ');

    return {
      valid: false,
      reason: `Age ${ageAtEnd} at event end (${endDate}) outside range [${rangeStr}]`,
      details: {
        ...dobDetails,
        ageAtStart,
        ageAtEnd,
        requiredMin: effectiveAgeMin,
        requiredMax: effectiveAgeMax,
      },
    };
  }

  return { valid: true };
}

/**
 * Validate participant rating against category constraints
 */
export function validateParticipantRating(
  participant: Participant,
  category: Category,
  event: Event,
  tournamentRecord?: Tournament,
): { valid: boolean; indeterminate?: boolean; reason?: string; details?: any } {
  // A combined bound constrains the PAIR, not either half of it, so an individual cannot be
  // measured against it — a combined-7.0 category would otherwise reject the 4.0 half of a legal
  // 3.0 + 4.0 pair. Skipped for the same reason combined AGE categories are skipped above.
  //
  // Only when no individual bound is also stated: a federation may legitimately cap the pair at 7.0
  // AND bar anyone above 5.0 on their own, and that individual bound is still enforceable here.
  if (isCombinedRatingCategory(category) && category.ratingMin === undefined && category.ratingMax === undefined) {
    return { valid: true };
  }

  // No rating restrictions
  if (!category.ratingMin && !category.ratingMax) {
    return { valid: true };
  }

  if (!category.ratingType) {
    return { valid: true }; // No rating type specified
  }

  // Get participant's rating for the specified type
  const scaleAttributes: any = {
    scaleType: 'RATING',
    scaleName: category.ratingType,
    eventType: event.eventType, // SINGLES, DOUBLES, TEAM
  };

  const { scaleItem } = getParticipantScaleItem({
    tournamentRecord,
    participantId: participant.participantId,
    scaleAttributes,
  });

  if (scaleItem?.scaleValue === undefined || scaleItem.scaleValue === null) {
    return {
      valid: false,
      indeterminate: true,
      reason: `Missing ${category.ratingType} rating`,
      details: {
        ratingType: category.ratingType,
        requiredMin: category.ratingMin,
        requiredMax: category.ratingMax,
      },
    };
  }

  // A rating is read as a number: an object scale value through its own accessor, else the rating type's (`wtnRating`
  // for WTN), so `{ wtnRating: 8 }` is judged as `8` is. A rating of 0 is a rating; a value no number can be read from
  // is none, and a bounded category cannot admit it.
  const ratingValue = resolveScaleValueNumber(scaleItem.scaleValue, {
    accessor: (scaleItem.scaleValue as { accessor?: string } | null)?.accessor,
    scaleName: category.ratingType,
  });
  if (ratingValue === undefined) {
    return {
      valid: false,
      indeterminate: true,
      reason: `Cannot extract rating value from ${category.ratingType} scale item`,
      details: {
        ratingType: category.ratingType,
        requiredMin: category.ratingMin,
        requiredMax: category.ratingMax,
      },
    };
  }

  // Check rating range
  if (category.ratingMin !== undefined && ratingValue < category.ratingMin) {
    return {
      valid: false,
      reason: `${category.ratingType} rating ${ratingValue} below minimum ${category.ratingMin}`,
      details: {
        ratingType: category.ratingType,
        ratingValue,
        requiredMin: category.ratingMin,
        requiredMax: category.ratingMax,
      },
    };
  }

  if (category.ratingMax !== undefined && ratingValue > category.ratingMax) {
    return {
      valid: false,
      reason: `${category.ratingType} rating ${ratingValue} above maximum ${category.ratingMax}`,
      details: {
        ratingType: category.ratingType,
        ratingValue,
        requiredMin: category.ratingMin,
        requiredMax: category.ratingMax,
      },
    };
  }

  return { valid: true };
}

/**
 * Get participant display name for error reporting
 */
export function getParticipantName(participant: Participant): string {
  const person = participant.person;
  if (!person) return participant.participantOtherName || participant.participantName || 'Unknown';

  const given = person.standardGivenName || person.passportGivenName;
  const family = person.standardFamilyName || person.passportFamilyName;

  return (
    [given, family].filter(Boolean).join(' ') ||
    participant.participantOtherName ||
    participant.participantName ||
    'Unknown'
  );
}

/**
 * Validate a single participant against category constraints
 * Returns rejection object if invalid, null if valid
 */
export function validateParticipantCategory(
  participant: Participant,
  category: Category,
  event: Event,
  startDate: string,
  endDate: string,
  tournamentRecord?: Tournament,
): CategoryRejection | null {
  const ageValidation = validateParticipantAge(participant, category, startDate, endDate);
  const ratingValidation = validateParticipantRating(participant, category, event, tournamentRecord);

  if (!ageValidation.valid || !ratingValidation.valid) {
    const rejection: CategoryRejection = {
      participantId: participant.participantId,
      participantName: getParticipantName(participant),
      rejectionReasons: [],
    };

    if (!ageValidation.valid) {
      rejection.rejectionReasons.push({
        type: 'age',
        reason: ageValidation.reason!,
        details: ageValidation.details ?? {},
        ...(ageValidation.indeterminate ? { indeterminate: true } : {}),
      });
    }

    if (!ratingValidation.valid) {
      rejection.rejectionReasons.push({
        type: 'rating',
        reason: ratingValidation.reason!,
        details: ratingValidation.details ?? {},
        ...(ratingValidation.indeterminate ? { indeterminate: true } : {}),
      });
    }

    return rejection;
  }

  return null;
}
