import { dateStringDaysChange, isValidDateString, zeroPad } from '@Tools/dateTime';
import { definedAttributes } from '@Tools/definedAttributes';
import { isNumeric } from '@Tools/math';

// constants and types
import { INVALID_CATEGORY, INVALID_DATE } from '@Constants/errorConditionConstants';
import { ErrorType } from '@Constants/errorConditionConstants';
import { Category } from '@Types/tournamentTypes';

const typeMatch = (arr: readonly unknown[], type: string) => arr.filter(Boolean).every((i) => typeof i === type);
const allNumeric = (arr: readonly (number | undefined)[]) => arr.filter(Boolean).every(isNumeric);

type ParseCategoryAgeDetailsArgs = {
  consideredDate?: string;
  category?: Category;
  /** "today", read only when no `consideredDate` is given: the caller decides whose calendar day it is */
  today: () => { date?: string; error?: ErrorType };
};
const AGE_REFERENCES = new Set(['DATE', 'YEAR', 'MONTH']);
const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/**
 * The same calendar day `years` earlier. A February 29 the earlier year lacks is the nearest real day on the side the
 * boundary allows: March 1 for an earliest birthdate (`after`), February 28 for a latest one (`before`).
 */
function yearsEarlier(date: string, years: number, side: 'after' | 'before') {
  const [y, m, d] = date
    .split('-')
    .slice(0, 3)
    .map((n) => Number.parseInt(n));
  const year = y - years;
  if (m === 2 && d === 29 && !isLeapYear(year)) return side === 'after' ? `${year}-03-01` : `${year}-02-28`;
  return `${year}-${zeroPad(m)}-${zeroPad(d)}`;
}

function lastDayOfMonth(date: string) {
  const [y, m] = date
    .split('-')
    .slice(0, 2)
    .map((n) => Number.parseInt(n));
  return `${y}-${zeroPad(m)}-${zeroPad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

/**
 * A category's age range as dates on `consideredDate`. Validates the category first, then resolves "today" through the
 * caller's `today` only when no date is given (`getCategoryAgeDetails` reads it in the tournament's time zone).
 */
/** A category's age range resolved to dates on the considered date. */
export type CategoryAgeDetails = {
  consideredDate?: string;
  combinedAge?: boolean;
  ageMaxDate?: string;
  ageMinDate?: string;
  ageMax?: number;
  ageMin?: number;
};

export function parseCategoryAgeDetails(params: ParseCategoryAgeDetailsArgs) {
  const category = params.category;
  if (typeof category !== 'object' || !category) return { error: INVALID_CATEGORY };

  let { ageCategoryCode, ageMaxDate, ageMinDate, ageMax, ageMin } = category;
  const categoryName = category.categoryName;
  let combinedAge;

  // how age is reckoned: on the considered date (DATE, the default), by birth year (YEAR: the age reached during the
  // considered date's calendar year, as the ITF junior rules), or on the last day of its month (MONTH, as USTA juniors)
  const ageReference = category.ageReference ?? 'DATE';
  const isValidCategory =
    AGE_REFERENCES.has(ageReference) &&
    typeMatch([ageCategoryCode, ageMaxDate, ageMinDate, categoryName], 'string') &&
    allNumeric([ageMax, ageMin]) &&
    [ageMaxDate, ageMinDate].filter(Boolean).every(isValidDateString);

  if (!isValidCategory) return { error: INVALID_CATEGORY };

  const today = params.consideredDate ? undefined : params.today();
  if (today?.error) return { error: today.error };
  const consideredDate = params.consideredDate ?? today?.date;
  if (!consideredDate || !isValidDateString(consideredDate)) return { error: INVALID_DATE };

  const [consideredYear] = consideredDate
    .split('-')
    .slice(0, 1)
    .map((n) => Number.parseInt(n));
  const referenceDate = ageReference === 'MONTH' ? lastDayOfMonth(consideredDate) : consideredDate;
  const dayAfter = dateStringDaysChange(referenceDate, 1);
  if (!dayAfter) return { error: INVALID_DATE };

  // The earliest birthdate of someone younger than `years`, and the latest birthdate of someone at least `years` old,
  // on the reference date (a birthday on that date counts) or, by birth year, during its calendar year. Each boundary
  // takes its year from the day it is measured from, so one on December 31 or January 1 lands in the right year.
  const minBirthDate = (years: number) =>
    ageReference === 'YEAR' ? `${consideredYear - years + 1}-01-01` : yearsEarlier(dayAfter, years, 'after');
  const maxBirthDate = (years: number) =>
    ageReference === 'YEAR' ? `${consideredYear - years}-12-31` : yearsEarlier(referenceDate, years, 'before');

  let calculatedAgeMaxDate = ageMin && dateStringDaysChange(consideredDate, -1 * 365 * ageMin);
  let calculatedAgeMinDate = ageMax && dateStringDaysChange(consideredDate, -1 * 365 * ageMax);

  const errors: string[] = [];
  const addError = (errorString: string) => !errors.includes(errorString) && errors.push(errorString);

  ageCategoryCode = ageCategoryCode ?? categoryName;

  const prePost = /^([UO]?)(\d{1,2})([UO]?)$/;
  const extractCombined = /^C(\d{1,2})-(\d{1,2})$/;

  const isBetween = ageCategoryCode?.includes('-');
  const isCombined = isBetween && ageCategoryCode?.match(extractCombined);
  const isCoded = ageCategoryCode?.match(prePost);

  // Helper functions extracted for clarity and reduced complexity

  function handleUPre(ageInt: number) {
    const newMinDate = minBirthDate(ageInt);

    if (category!.ageMinDate && category!.ageMinDate !== newMinDate)
      addError(`Invalid submitted ageMinDate: ${ageMinDate}`);

    ageMinDate = newMinDate;

    if (ageCategoryCode) {
      if (category!.ageMax && category!.ageMax !== ageInt - 1) {
        addError(`Invalid submitted ageMax: ${ageMax}`);
        calculatedAgeMinDate = undefined;
      }
      ageMax = ageInt - 1;
    }
  }

  function handleUPost(ageInt: number) {
    const newMinDate = minBirthDate(ageInt + 1);

    if (category!.ageMin && category!.ageMin > ageInt) {
      addError(`Invalid submitted ageMin: ${ageMin}`);
    }

    if (category!.ageMax && category!.ageMax > ageInt) {
      addError(`Invalid submitted ageMax: ${ageMax}`);
    }

    if (category!.ageMinDate && category!.ageMinDate !== newMinDate)
      addError(`Invalid submitted ageMinDate: ${ageMinDate}`);

    ageMinDate = newMinDate;

    if (ageCategoryCode) {
      if (category!.ageMax && category!.ageMax !== ageInt) {
        addError(`Invalid submitted ageMax: ${ageMax}`);
        calculatedAgeMaxDate = undefined;
      }
      ageMax = ageInt;
    }
  }

  function handleOPre(ageInt: number) {
    // over N: at least N + 1
    const newMaxDate = maxBirthDate(ageInt + 1);

    if (category!.ageMaxDate && category!.ageMaxDate !== newMaxDate)
      addError(`Invalid submitted ageMaxDate: ${ageMaxDate}`);

    ageMaxDate = newMaxDate;

    if (ageCategoryCode) {
      if (category!.ageMin && category!.ageMin !== ageInt + 1) {
        addError(`Invalid submitted ageMin: ${ageMin}`);
        calculatedAgeMaxDate = undefined;
      }
      ageMin = ageInt + 1;
    }
  }

  function handleOPost(ageInt: number) {
    // N and over: at least N
    const newMaxDate = maxBirthDate(ageInt);

    if (category!.ageMaxDate && category!.ageMaxDate !== newMaxDate)
      addError(`Invalid submitted ageMaxDate: ${ageMaxDate}`);

    ageMaxDate = newMaxDate;

    if (ageCategoryCode) {
      if (category!.ageMin && category!.ageMin !== ageInt) {
        addError(`Invalid submitted ageMin: ${ageMin}`);
        calculatedAgeMaxDate = undefined;
      }
      ageMin = ageInt;
    }
  }

  function processCode(code: string) {
    const matchResult = prePost.exec(code) ?? [];
    const [pre, age, post] = matchResult.slice(1);
    const ageInt = Number.parseInt(age);
    if (pre === 'U') {
      if (category!.ageMaxDate && category!.ageMaxDate !== ageMaxDate) {
        addError(`Invalid submitted ageMaxDate: ${category!.ageMaxDate}`);
      }
      handleUPre(ageInt);
    } else if (pre === 'O') {
      handleOPre(ageInt);
    }

    if (post === 'U') {
      if (category!.ageMaxDate && category!.ageMaxDate !== ageMaxDate) {
        addError(`Invalid submitted ageMaxDate: ${category!.ageMaxDate}`);
      }
      handleUPost(ageInt);
    } else if (post === 'O') {
      handleOPost(ageInt);
    }

    ageMaxDate = (ageMaxDate ?? calculatedAgeMaxDate) || undefined;
    ageMinDate = (ageMinDate ?? calculatedAgeMinDate) || undefined;
  }

  function handleCombined() {
    ageMaxDate = undefined;
    ageMinDate = undefined;
    ageMax = undefined;
    ageMin = undefined;

    if (category!.ageMin) ageMaxDate = maxBirthDate(category!.ageMin);
    if (category!.ageMax) ageMinDate = minBirthDate(category!.ageMax + 1);

    const [lowAge, highAge] = (ageCategoryCode?.match(extractCombined) ?? []).slice(1).map((n) => Number.parseInt(n));
    if (lowAge <= highAge) {
      ageMin = lowAge;
      ageMax = highAge;
      combinedAge = true;
    } else {
      addError(`Invalid combined age range ${ageCategoryCode}`);
    }
  }

  function handleDefault() {
    // a stated ageMin is "at least ageMin": N and over
    if (ageMin) handleOPost(ageMin);
    if (ageMax) handleUPost(ageMax);
  }

  // Main logic
  function processCategoryCode() {
    if (isCombined) {
      handleCombined();
    } else if (isBetween) {
      ageCategoryCode?.split('-').forEach(processCode);
    } else if (isCoded && ageCategoryCode) {
      processCode(ageCategoryCode);
    } else {
      handleDefault();
    }
  }

  processCategoryCode();

  if (ageMax && category?.ageMin && category?.ageMin > ageMax) {
    addError(`Invalid submitted ageMin: ${category?.ageMin}`);
    ageMin = undefined;
  }

  const result = definedAttributes({
    consideredDate,
    combinedAge,
    ageMaxDate,
    ageMinDate,
    ageMax,
    ageMin,
  });

  if (errors.length) result.errors = errors;

  return result;
}
