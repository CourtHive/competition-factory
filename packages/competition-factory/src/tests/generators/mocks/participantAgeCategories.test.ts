import { getCategoryAgeDetails } from '@Query/event/getCategoryAgeDetails';
import { defined } from '@Tests/helpers/defined';
import { mocksEngine } from '@Assemblies/engines/mock';
import { test, expect } from 'vitest';

// prettier-ignore
const ageCategoryScenarios = [
  { category: { ageCategoryCode: 'U18' }, expectation: { ageMinDate: '2004-01-02', ageMax: 17 }},
  { category: { categoryName: 'U18' }, expectation: { ageMinDate: '2004-01-02', ageMax: 17 }},
  { category: { categoryName: 'No age specification' }, expectation: { }},
  { category: { ageCategoryCode: 'U16' }, expectation: { ageMinDate: '2006-01-02', ageMax: 15 } },
  { category: { ageCategoryCode: '18U' }, expectation: { ageMinDate: '2003-01-02', ageMax: 18 } },
  // on 2022-01-01: 14 and over is born on or before 2008-01-01 (a 14th birthday that day counts)
  { category: { ageCategoryCode: '14O' }, expectation: { ageMaxDate: '2008-01-01', ageMin: 14 } },
  // over 14 is at least 15: born on or before 2007-01-01
  { category: { ageCategoryCode: 'O14' }, expectation: { ageMaxDate: '2007-01-01', ageMin: 15 } },
  { category: { ageCategoryCode: '8O-U14' }, expectation: { ageMinDate: '2008-01-02', ageMin: 8, ageMaxDate: '2014-01-01', ageMax: 13 } },
  { category: { ageCategoryCode: 'C50-70' }, expectation: { ageMin: 50, ageMax: 70, combinedAge: true } },
];

test.each(ageCategoryScenarios)('it can parse ageCategoryCodes', (scenario) => {
  const consideredDate = '2022-01-01';
  const result = getCategoryAgeDetails({
    category: scenario.category,
    consideredDate,
  });

  Object.keys(scenario.expectation).forEach((key) => {
    expect(result[key]).toEqual(scenario.expectation[key]);
  });
});

test.each(ageCategoryScenarios)('can generate partiicpants with category details', (scenario) => {
  const consideredDate = '2022-01-01';

  const participantsProfile = {
    category: scenario.category,
    participantsCount: 1,
    consideredDate,
  };

  const {
    participants: [participant],
  } = mocksEngine.generateParticipants(participantsProfile);

  if (Object.keys(scenario.expectation).length && !scenario.expectation.combinedAge)
    expect(defined(participant.person, 'person').birthDate).not.toBeUndefined();
});
