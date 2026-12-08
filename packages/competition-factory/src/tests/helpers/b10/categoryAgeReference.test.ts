import { parseCategoryAgeDetails } from '@Helpers/categories/parseCategoryAgeDetails';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_CATEGORY } from '@Constants/errorConditionConstants';

const parse = (category: any, consideredDate: string): any =>
  parseCategoryAgeDetails({ category, consideredDate, today: () => ({ date: consideredDate }) });

describe('age on the considered date (DATE, the default)', () => {
  it('keeps the U18 boundary in the right year on December 31 and January 1', () => {
    expect(parse({ ageCategoryCode: 'U18' }, '2026-12-30').ageMinDate).toEqual('2008-12-31');
    expect(parse({ ageCategoryCode: 'U18' }, '2026-12-31').ageMinDate).toEqual('2009-01-01');
    expect(parse({ ageCategoryCode: 'U18' }, '2027-01-01').ageMinDate).toEqual('2009-01-02');
  });

  it('reads "N and over" as at least N and "over N" as at least N + 1, a birthday that day counting', () => {
    expect(parse({ ageCategoryCode: '14O' }, '2026-06-15')).toMatchObject({ ageMaxDate: '2012-06-15', ageMin: 14 });
    expect(parse({ ageCategoryCode: 'O14' }, '2026-06-15')).toMatchObject({ ageMaxDate: '2011-06-15', ageMin: 15 });
    expect(parse({ ageCategoryCode: '18U' }, '2026-06-15')).toMatchObject({ ageMinDate: '2007-06-16', ageMax: 18 });
    expect(parse({ ageMin: 30 }, '2026-06-15')).toMatchObject({ ageMaxDate: '1996-06-15', ageMin: 30 });
  });

  it('resolves a February 29 the earlier year lacks to the nearest real day on the allowed side', () => {
    // 2028-02-28: the day after is 2028-02-29; under 18 is born after 2010-02-28
    expect(parse({ ageCategoryCode: 'U18' }, '2028-02-28').ageMinDate).toEqual('2010-03-01');
    // 2028-02-29: 18 and over is born on or before 2010-02-28
    expect(parse({ ageCategoryCode: '18O' }, '2028-02-29').ageMaxDate).toEqual('2010-02-28');
  });
});

describe('age by birth year (YEAR, as the ITF junior rules)', () => {
  it('admits a player through the calendar year in which they reach the age, whatever the day', () => {
    for (const date of ['2026-01-01', '2026-07-01', '2026-12-31']) {
      expect(parse({ ageCategoryCode: '18U', ageReference: 'YEAR' }, date).ageMinDate).toEqual('2008-01-01');
      expect(parse({ ageCategoryCode: 'U18', ageReference: 'YEAR' }, date).ageMinDate).toEqual('2009-01-01');
      expect(parse({ ageCategoryCode: '14O', ageReference: 'YEAR' }, date).ageMaxDate).toEqual('2012-12-31');
    }
  });
});

describe('age on the last day of the month (MONTH, as USTA junior divisions)', () => {
  it('measures the limits on the last day of the considered month', () => {
    expect(parse({ ageCategoryCode: '18U', ageReference: 'MONTH' }, '2026-06-03').ageMinDate).toEqual('2007-07-01');
    expect(parse({ ageCategoryCode: '18U', ageReference: 'MONTH' }, '2026-02-10').ageMinDate).toEqual('2007-03-01');
  });
});

it('refuses an unrecognised ageReference', () => {
  expect(parse({ ageCategoryCode: 'U18', ageReference: 'WEEK' }, '2026-06-15').error).toEqual(INVALID_CATEGORY);
});
