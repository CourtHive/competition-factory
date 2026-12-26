import { validateSeason } from '@Validators/validateSeason';
import { expect, it } from 'vitest';

// constants and types
import { ADVANCE_BERTHS_BY_SIZE, ADVANCE_TOP_N } from '@Constants/seasonConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

const tier = (tierId: string, numericRank: number, parentTierId?: string) => ({
  tier: { system: 'LEAGUE', value: tierId, numericRank },
  parentTierId,
  tierId,
});
const period = (periodId: string, periodNumber: number) => ({
  competitions: [{ tournamentId: 'T1', tierId: 'TOP' }],
  includeInStandings: true,
  periodNumber,
  periodId,
});
const advancement = (changes = {}) => ({
  to: { periodId: 'P2', tierId: 'TOP' },
  rule: { type: ADVANCE_TOP_N, n: 2 },
  fromPeriodId: 'P1',
  fromTierId: 'TOP',
  advancementId: 'A1',
  ...changes,
});
const season = (changes = {}): any => ({
  tiers: [tier('TOP', 1), tier('LOW', 2)],
  periods: [period('P1', 1), period('P2', 2)],
  startDate: '2027-01-01',
  seriesId: 'SERIES',
  seasonId: 'SEASON',
  status: 'ACTIVE',
  name: 'Season',
  ...changes,
});
const errorsOf = (changes: any) => {
  const result: any = validateSeason({ season: season(changes) });
  expect(result.error).toEqual(INVALID_VALUES);
  return (result.context ?? result).errors;
};

it('accepts tiers, periods, placements, advancements and movement rules that agree', () => {
  const placements = [{ tierId: 'TOP', subjects: [{ subjectType: 'TEAM', subjectId: 'team' }] }];
  const berths = { type: ADVANCE_BERTHS_BY_SIZE, berths: [{ minSubjects: 0, n: 1 }] };
  const complete = season({
    advancements: [advancement(), advancement({ advancementId: 'A2', rule: berths })],
    movementRules: [
      { promote: 1, relegate: 0 },
      { tierId: 'LOW', promote: 2 },
    ],
    periods: [{ ...period('P1', 1), placements }, period('P2', 2)],
    endDate: '2027-06-01',
  });
  expect(validateSeason({ season: complete })).toEqual({ valid: true });
});

it('needs a season', () => {
  const result: any = validateSeason({ season: undefined });
  expect(result.error).toEqual(INVALID_VALUES);
});

it('reports every problem, not only the first', () => {
  expect(errorsOf({ name: '', status: 'PAUSED', endDate: '2026-01-01', tiers: [], periods: [] })).toEqual([
    'name is required',
    expect.stringContaining('status must be one of'),
    'endDate 2026-01-01 precedes startDate 2027-01-01',
    'tiers must be a non-empty array',
    'periods must be a non-empty array',
  ]);
});

it.each<[string, object, string]>([
  ['a tier without an id', { tiers: [tier('TOP', 1), tier('', 2)] }, 'every tier needs a tierId'],
  ['a tier named twice', { tiers: [tier('TOP', 1), tier('TOP', 2)] }, 'duplicate tierId: TOP'],
  ['an unclassified tier', { tiers: [tier('TOP', 1), { tierId: 'LOW' }] }, 'tier LOW needs a TierClassification'],
  ['an unknown parent', { tiers: [tier('TOP', 1, 'GONE')] }, 'names an unknown parentTierId: GONE'],
  ['tiers in a circle', { tiers: [tier('TOP', 1, 'LOW'), tier('LOW', 2, 'TOP')] }, 'tier TOP is its own ancestor'],
  ['a period without an id', { periods: [period('', 1)] }, 'every period needs a periodId'],
  ['a period named twice', { periods: [period('P1', 1), period('P1', 2)] }, 'duplicate periodId: P1'],
  ['a period numbered twice', { periods: [period('P1', 1), period('P2', 1)] }, 'duplicate periodNumber: 1'],
  ['a period without a whole number', { periods: [period('P1', 1.5)] }, 'needs an integer periodNumber'],
  ['a silent period', { periods: [{ ...period('P1', 1), includeInStandings: undefined }] }, 'includeInStandings'],
  ['a period without competitions', { periods: [{ ...period('P1', 1), competitions: 1 }] }, 'competitions array'],
  ['movement rules that are not a list', { movementRules: {} }, 'movementRules must be an array'],
  ['two default movement rules', { movementRules: [{}, {}] }, 'more than one movement rule for (default)'],
  ['a movement rule for no tier', { movementRules: [{ tierId: 'GONE' }] }, 'names an unknown tierId: GONE'],
  ['a negative promotion', { movementRules: [{ promote: -1 }] }, 'promote and relegate must be whole numbers'],
  [
    'movement between equal ranks',
    { tiers: [tier('TOP', 1), tier('LOW', 1)], movementRules: [{}] },
    'shares numericRank 1',
  ],
  ['advancements that are not a list', { advancements: {} }, 'advancements must be an array'],
  ['an advancement without an id', { advancements: [advancement({ advancementId: '' })] }, 'needs an advancementId'],
  ['an advancement named twice', { advancements: [advancement(), advancement()] }, 'duplicate advancementId: A1'],
  ['an advancement from nowhere', { advancements: [advancement({ fromPeriodId: 'P9' })] }, 'fromPeriodId: P9'],
  ['an advancement from no tier', { advancements: [advancement({ fromTierId: 'GONE' })] }, 'unknown fromTierId'],
  ['an advancement of nobody', { advancements: [advancement({ rule: { type: ADVANCE_TOP_N, n: 0 } })] }, 'needs rule'],
])('refuses %s', (_name, changes, message) => {
  expect(errorsOf(changes)).toContainEqual(expect.stringContaining(message));
});

it('an advancement leads into a later period and a known tier', () => {
  const back = advancement({ fromPeriodId: 'P2', to: { periodId: 'P1', tierId: 'GONE' } });
  expect(errorsOf({ advancements: [back] })).toEqual([
    'advancement A1 must advance into a later period',
    'advancement A1 names an unknown to.tierId',
  ]);
  expect(errorsOf({ advancements: [advancement({ to: undefined })] })).toHaveLength(2);
});

it('a competition names its tournament, its tier, and the event of a draw', () => {
  const competitions = [{ tierId: 'GONE', drawId: 'D1' }];
  expect(errorsOf({ periods: [{ ...period('P1', 1), competitions }] })).toEqual([
    'period P1: a competition needs a tournamentId',
    'period P1: competition names an unknown tierId: GONE',
    'period P1: a drawId reference must also name its eventId',
  ]);
});

it('a subject is placed in one known tier', () => {
  const subjects = [{ subjectType: 'TEAM', subjectId: 'team' }, { subjectType: 'CLUB' }];
  const placements = ['TOP', 'LOW', 'GONE'].map((tierId, index) => ({ tierId, subjects: index < 2 ? subjects : [] }));
  const invalid = 'period P1: invalid subject {"subjectType":"CLUB"}';
  expect(errorsOf({ periods: [{ ...period('P1', 1), placements }] })).toEqual([
    invalid,
    'period P1: TEAM:team is placed in two tiers (TOP, LOW)',
    invalid,
    'period P1: placement names an unknown tierId: GONE',
  ]);
  expect(errorsOf({ periods: [{ ...period('P1', 1), placements: {} }] })).toEqual([
    'period P1: placements must be an array',
  ]);
});

it('checks tally policies only when asked to', () => {
  const invalid = season({ tallyPolicy: { groupOrderKey: 'nothing' } });
  expect(validateSeason({ season: invalid }).error).toEqual(INVALID_VALUES);
  expect(validateSeason({ season: invalid, checkPolicies: false }).valid).toBe(true);
});
