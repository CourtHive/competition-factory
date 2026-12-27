import { resolveTieFormat } from '@courthive/competition-catalogue';
import { INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import * as governors from '@Assemblies/governors';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';
import * as tools from '@Assemblies/tools';

/**
 * Stateless positional functions have a home in `tools`, by domain, rather than in a governor that
 * mounts them on engines which call every method with one params object. `tools.formats` and `tools.scoring` match the
 * planned `formats` and `scoring` packages. In 7.x the governors still export the shared functions; each shared entry is
 * the governor's own function, so the two homes cannot drift before 8.0.0 removes the governor placements.
 *
 * Slice C of the engine API migration added the confirmed stateless governor queries, which take one
 * params object, to their domains (`QUERIES` below): `statelessGovernorTools.json` lists each one's home and
 * `statelessGovernorTools.test.ts` checks it is the governor function. Their engine routes are unchanged in 7.x.
 */

const FORMATS = [
  'aggregateDeciderSetNumber',
  'finalSetGoverns',
  'isAggregateFormat',
  'isValidMatchUpFormat',
  'parse',
  'stringify',
  'validateMatchUpFormat',
];
// the confirmed stateless governor queries each domain also holds (slice C), by the governor that exports them
const QUERIES = {
  formats: {
    tieFormatGovernor: ['compareTieFormats', 'tieFormatGenderValidityCheck'],
    matchUpGovernor: ['calculateWinCriteria'],
  },
  scoring: {
    scoreGovernor: [
      'analyzeScore',
      'analyzeSet',
      'checkScoreHasValue',
      'checkSetIsComplete',
      'getMaxSetScore',
      'getSetComplement',
      'getTiebreakComplement',
      'keyValueScore',
      'repairScore',
      'retainScoreForFormat',
      'validateScore',
    ],
  },
  matchUps: {
    matchUpGovernor: [
      'analyzeMatchUp',
      'filterMatchUps',
      'getCheckedInParticipantIds',
      'getDualIssues',
      'getHomeParticipantId',
      'getMatchUpCheckInState',
      'getMatchUpUpset',
      'getRoundMatchUps',
    ],
    scheduleGovernor: ['courtGridRows', 'matchUpScheduleLocked'],
  },
  draws: {
    drawsGovernor: ['getFeedInQualifyingPositions', 'getSeedingThresholds', 'getTally', 'getValidGroupSizes'],
  },
  entries: {
    entriesGovernor: ['getEntryStatusOrdinals', 'getMaxEntryPosition'],
    eventGovernor: ['categoryCanContain'],
  },
  rankings: {
    rankingGovernor: ['generateRankingList', 'getAwardProfile'],
    participantGovernor: ['participantScaleItem'],
  },
  seasons: {
    seasonGovernor: [
      'getSeasonAdvancement',
      'getSeasonMovement',
      'getSeasonStandings',
      'planNextPeriod',
      'validateSeason',
    ],
    tournamentGovernor: ['getTierMovement'],
  },
};
const queriesOf = (domain: string): string[] => Object.values(QUERIES[domain] ?? {}).flat() as string[];

// the positional scoring functions that left the score governor at 8.0.0
const POSITIONAL_SCORING = [
  'addPoint',
  'calculateMatchStatistics',
  'calculatePointsTo',
  'getEpisodes',
  'getScore',
  'getScoreboard',
  'getWinner',
  'isComplete',
  'pointParser',
  'toStatObjects',
  'validateMatchUpScore',
  'validateSetScore',
];

const RETIRED_SCORING_TOOLS = [
  'analyzeSequence',
  'deduceMatchUpFormat',
  'enrichPointHistory',
  'exportMatchUpJSON',
  'getQuickStats',
  'getSetScoreString',
  'groupByMatch',
  'inferServeSide',
  'mcpValidator',
  'parseCSV',
  'parseMCPPoint',
  'pbpValidator',
  'resolvePointValue',
  'shotParser',
  'shotSplitter',
  'validateMCPMatch',
];

describe('tools.formats', () => {
  it('holds exactly the matchUpFormat functions', () => {
    expect(Object.keys(tools.formats).sort()).toEqual(
      [...FORMATS, 'validateTieFormat', ...queriesOf('formats')].sort(),
    );
  });

  it('validates a tie through the formats tool', () => {
    expect(
      tools.formats.validateTieFormat({ tieFormat: resolveTieFormat('DOMINANT_DUO'), checkCollectionIds: false }),
    ).toMatchObject({
      valid: true,
    });
  });

  it.each(['aggregateDeciderSetNumber', 'finalSetGoverns', 'parse', 'stringify'] as const)(
    '%s is on tools.formats and on no governor',
    (name) => {
      expect(typeof tools.formats[name]).toBe('function');
      const holders = Object.entries(governors)
        .filter(([, governor]) => !!governor && typeof governor === 'object' && name in governor)
        .map(([governorName]) => governorName);
      expect(holders).toEqual([]);
    },
  );

  it('is the single format surface: the matchUpFormat governor is retired', () => {
    expect(governors).not.toHaveProperty('matchUpFormatGovernor');
  });

  it('leaves availability on its own export: the availability governor is retired', () => {
    expect(governors).not.toHaveProperty('availabilityGovernor');
  });

  it('parses and stringifies a format code', () => {
    const code = 'SET3-S:6/TB7-F:TB10';
    expect(tools.formats.stringify(tools.formats.parse(code))).toEqual(code);
    // the score governor's parseMatchUpFormat / stringifyMatchUpFormat aliases left it at 8.0.0
    for (const receiver of [governors.scoreGovernor, governors.scoreGovernor.helpers]) {
      expect(receiver).not.toHaveProperty('parseMatchUpFormat');
      expect(receiver).not.toHaveProperty('stringifyMatchUpFormat');
    }
  });

  it('validates a format code, without the governor isValid alias', () => {
    const { isValidMatchUpFormat, validateMatchUpFormat } = tools.formats;
    expect(governors.scoreGovernor).not.toHaveProperty('isValidMatchUpFormat');
    expect(governors.scoreGovernor.query).not.toHaveProperty('isValidMatchUpFormat');
    expect(isValidMatchUpFormat).toBe(governors.matchUpGovernor.isValidMatchUpFormat);
    expect(isValidMatchUpFormat).toBe(governors.queryGovernor.isValidMatchUpFormat);
    expect(isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' })).toEqual(true);
    expect(isValidMatchUpFormat({ matchUpFormat: 'SET2-S:6/TB7' })).toEqual(false);
    expect(validateMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' })).toEqual({ valid: true });
    const invalid = validateMatchUpFormat({ matchUpFormat: 'SET2-S:6/TB7' });
    expect(invalid.valid).toEqual(false);
    expect(invalid.info).toContain('odd count');
    expect('isValid' in tools.formats).toEqual(false);
  });
});

describe('tools.scoring', () => {
  it('holds exactly the scoring functions', () => {
    expect(Object.keys(tools.scoring).sort()).toEqual(
      [...POSITIONAL_SCORING, ...RETIRED_SCORING_TOOLS, ...queriesOf('scoring'), 'parseScoreString'].sort(),
    );
  });

  it.each(RETIRED_SCORING_TOOLS)('%s stays callable on tools.scoring', (name) => {
    expect(typeof tools.scoring[name]).toBe('function');
  });

  it.each(POSITIONAL_SCORING)('%s is on tools.scoring and no longer on the score governor', (name) => {
    expect(typeof tools.scoring[name]).toBe('function');
    for (const receiver of [governors.scoreGovernor, governors.scoreGovernor.query, governors.scoreGovernor.mutate]) {
      expect(receiver).not.toHaveProperty(name);
    }
  });

  it('validates a score positionally', () => {
    const impossible = [{ setNumber: 1, side1Score: 7, side2Score: 2 }];
    expect(tools.scoring.validateMatchUpScore(impossible, 'SET3-S:6/TB7').isValid).toEqual(false);
  });
});

const DOMAINS = {
  publishing: { governor: 'publishingGovernor', names: [] },
  entries: { governor: 'entriesGovernor', names: [] },
  draws: { governor: 'drawsGovernor', names: [] },
  matchUps: { governor: 'matchUpGovernor', names: [] },
};

const extraTools: Record<string, string[]> = {
  entries: [
    'getEffectiveRegistrationProfile',
    'getEntryFeeRange',
    'getEventEntryFees',
    'isIndeterminateFee',
    'resolveEntryFee',
  ],
  matchUps: [
    'calculateMatchUpMargin',
    'getMatchUpContextIds',
    'getMatchUpsToSchedule',
    'getMatchUpType',
    'participantScheduledMatchUps',
    'validMatchUp',
    'validMatchUps',
  ],
  publishing: ['getRoundVisibilityState', 'isEmbargoed', 'isVisiblyPublished'],
  draws: ['getDrawTypeCoercion', 'isAdHocType', 'isLadder', 'validatePlayoffGroups'],
};

describe.each(Object.entries(DOMAINS))('tools.%s', (domain, { governor, names }) => {
  it('holds exactly its functions', () => {
    expect(Object.keys(tools[domain]).sort()).toEqual(
      [...names, ...(extraTools[domain] ?? []), ...queriesOf(domain)].sort(),
    );
  });

  it.each(names)(`%s is the ${governor} function`, (name) => {
    expect(tools[domain][name]).toBe(governors[governor][name]);
  });
});

it('keeps draw coercion and playoff validation available through tools.draws', () => {
  expect(
    tools.draws.getDrawTypeCoercion({
      drawType: 'ROUND_ROBIN',
      policyDefinitions: { draws: { drawTypeCoercion: { ROUND_ROBIN: false } } },
    }),
  ).toBe(false);
  expect(
    tools.draws.validatePlayoffGroups({
      playoffGroups: [{ finishingPositions: [1] }, { finishingPositions: [2] }],
      groupCount: 2,
      groupSize: 4,
    }),
  ).toMatchObject({ valid: true });
});

describe('tools.publishing takes the instant as an input', () => {
  const { getRoundVisibilityState, isEmbargoed, isVisiblyPublished } = tools.publishing;
  const embargo = '2026-11-07T12:00:00.000Z';
  const before = '2026-11-07T11:00:00.000Z';
  const after = new Date('2026-11-07T13:00:00.000Z');

  it('judges an embargo at asOf, as an ISO instant or a Date', () => {
    expect(isEmbargoed({ embargo }, before)).toEqual(true);
    expect(isEmbargoed({ embargo }, after)).toEqual(false);
    expect(isVisiblyPublished({ published: true, embargo }, before)).toEqual(false);
    expect(isVisiblyPublished({ published: true, embargo }, after)).toEqual(true);
  });

  it('withholds without asOf only where an embargo exists', () => {
    // an embargo counts as still in force, even one whose date has passed
    expect(isEmbargoed({ embargo: '2000-01-01T00:00:00.000Z' }, undefined as any)).toEqual(true);
    expect(isVisiblyPublished({ published: true, embargo: '2000-01-01T00:00:00.000Z' }, undefined as any)).toEqual(
      false,
    );
    // without an embargo there is nothing to withhold
    expect(isEmbargoed({ published: true }, undefined as any)).toEqual(false);
    expect(isVisiblyPublished({ published: true }, undefined as any)).toEqual(true);
  });

  it('applies asOf to every round', () => {
    const structureDetail = { scheduledRounds: { 2: { embargo } } };
    const matchUps = [{ roundNumber: 1 }, { roundNumber: 2 }];
    expect(getRoundVisibilityState(structureDetail, matchUps, before)).toEqual({ 2: { embargoed: true } });
    expect(getRoundVisibilityState(structureDetail, matchUps, after)).toBeUndefined();
  });
});

describe('tools.rankings', () => {
  it('holds the award window, the derived-list function and the points readers', () => {
    expect(Object.keys(tools.rankings).sort()).toEqual(
      [
        'DEFAULT_ROLLING_PERIOD_DAYS',
        'computeAwardWindow',
        'deriveRankingList',
        'getAwardPoints',
        'getParticipantPoints',
        'getQualityWinPoints',
        'isAwardInWindow',
        'rollingPeriodDaysFrom',
        'getScaleValues',
        ...queriesOf('rankings'),
      ].sort(),
    );
  });

  it('selects the matching draw-size award on the standalone tool', () => {
    const result = tools.rankings.getAwardPoints({
      valueObj: [{ drawSize: 32, value: 100 }, { value: 10 }],
      drawSize: 32,
    });
    expect(result.awardPoints).toBe(100);
  });

  it('keeps the point award validation on the standalone tool', () => {
    expect(tools.rankings.getParticipantPoints()).toMatchObject({
      error: MISSING_VALUE,
      info: { param: 'pointAwards' },
    });
    expect(tools.rankings.getParticipantPoints({ pointAwards: 7 as any })).toMatchObject({
      error: INVALID_VALUES,
      info: { param: 'pointAwards' },
    });
  });

  it('computes quality wins on the standalone tool', () => {
    expect(
      tools.rankings.getQualityWinPoints({
        qualityWinProfiles: [],
        wonMatchUpIds: [],
        mappedMatchUps: {},
        participantSideMap: {},
        tournamentParticipants: [],
      }),
    ).toEqual({ qualityWinPoints: 0, qualityWins: [] });
  });

  it('totals one person from point awards', () => {
    const pointAwards: any[] = [
      { personId: 'p1', points: 100 },
      { personId: 'p1', points: 50 },
      { personId: 'p2', points: 70 },
    ];
    expect(tools.rankings.getParticipantPoints({ pointAwards, personId: 'p1' }).totalPoints).toEqual(150);
  });

  it('is the window generateRankingList applies', () => {
    expect(tools.rankings.computeAwardWindow('2025-12-31', 365)).toEqual({ from: '2024-12-31', to: '2025-12-31' });
  });
});

describe.each(Object.entries(QUERIES))('tools.%s: the confirmed stateless queries', (domain, byGovernor) => {
  const entries = Object.entries(byGovernor).flatMap(([governor, names]) => names.map((name) => [name, governor]));

  it.each(entries)(`%s is the %s function`, (name, governor) => {
    expect(typeof tools[domain][name]).toEqual('function');
    expect(tools[domain][name]).toBe(governors[governor][name]);
  });
});

describe('the new domains hold only the confirmed stateless queries', () => {
  it('tools.seasons retains its stateless queries', () => {
    expect(Object.keys(tools.seasons).sort()).toEqual(queriesOf('seasons').sort());
  });
  it('tools.standings holds the tally policy check', () => {
    expect(Object.keys(tools.standings)).toEqual(['validateTallyPolicy']);
    expect(tools.standings.validateTallyPolicy({ tallyPolicy: { groupOrderKey: 'matchUpsWon' } })).toEqual({
      valid: true,
    });
    const refused: any = tools.standings.validateTallyPolicy({ tallyPolicy: { groupOrderKey: 'unknownKey' } as any });
    expect(refused.error).toEqual(INVALID_VALUES);
    expect(refused.context.errors).toEqual(['unknown groupOrderKey: unknownKey']);
  });
  it('tools.projection holds the finish projection, the governor function itself', () => {
    expect(Object.keys(tools.projection)).toEqual(['projectMatchUpsFinish']);
    expect(tools.projection.projectMatchUpsFinish).toBe(governors.queryGovernor.projectMatchUpsFinish);
    expect(tools.projection.projectMatchUpsFinish).toBe(governors.matchUpGovernor.projectMatchUpsFinish);
  });
  it('tools.projection projects matchUps the caller holds, with no engine state', () => {
    const set = (setNumber: number, side1Score: number, side2Score: number, winningSide?: number) => ({
      ...{ setNumber, side1Score, side2Score },
      ...(winningSide && { winningSide }),
    });
    const matchUps: any[] = [
      {
        matchUpId: 'early',
        matchUpFormat: 'SET3-S:6/TB7',
        matchUpStatus: 'IN_PROGRESS',
        score: { sets: [set(1, 1, 1)] },
      },
      {
        matchUpId: 'late',
        matchUpFormat: 'SET3-S:6/TB7',
        matchUpStatus: 'IN_PROGRESS',
        score: { sets: [set(1, 6, 3, 1), set(2, 5, 1)] },
      },
    ];
    const result: any = tools.projection.projectMatchUpsFinish({ matchUps, now: '2026-12-27T15:00:00Z' });
    expect(result.success).toEqual(true);
    expect(result.order).toEqual(['late', 'early']);
    const late = result.projections.find((p) => p.matchUpId === 'late');
    expect(late.winProbability[0]).toBeGreaterThan(0.5);
    expect(Date.parse(late.expectedEnd)).toBeGreaterThan(Date.parse('2026-12-27T15:00:00Z'));
  });
  it('tools.sanctioning retains its two standalone helpers', () => {
    expect(Object.keys(tools.sanctioning).sort()).toEqual(['querySanctioningRecord', 'validateStatusTransition']);
  });
  it('tools.officiating retains its two standalone helpers', () => {
    expect(Object.keys(tools.officiating).sort()).toEqual([
      'queryOfficialRecord',
      'validateOfficiatingStatusTransition',
    ]);
  });

  it('keeps officiating queries and transitions available through tools', () => {
    const officialRecord = defined(
      governors.officiatingGovernor.createOfficialRecord({ officialRecordId: 'o1', personId: 'p1' }).officialRecord,
    );
    expect(tools.officiating.queryOfficialRecord({ officialRecord })).toEqual({ success: true, officialRecord });
    expect(
      tools.officiating.validateOfficiatingStatusTransition({
        entityType: 'certification',
        fromStatus: 'ACTIVE',
        toStatus: 'SUSPENDED',
      }),
    ).toEqual({ success: true, valid: true });
  });

  it('keeps sanctioning queries and transitions available through tools', () => {
    const sanctioningRecord = defined(
      governors.sanctioningGovernor.createSanctioningRecord({
        sanctioningId: 's1',
        governingBodyId: 'governing-body',
        applicant: {
          organisationId: 'club',
          organisationName: 'Club',
          contactName: 'Registrar',
          contactEmail: 'registrar@example.test',
        },
        proposal: {
          tournamentName: 'Open',
          proposedStartDate: '2028-06-01',
          proposedEndDate: '2028-06-07',
          events: [{ eventName: 'Singles', eventType: 'SINGLES', drawSize: 16, drawType: 'SINGLE_ELIMINATION' }],
        },
      }).sanctioningRecord,
    );
    expect(tools.sanctioning.querySanctioningRecord({ sanctioningRecord })).toEqual({
      success: true,
      sanctioningRecord,
    });
    expect(tools.sanctioning.validateStatusTransition({ fromStatus: 'DRAFT', toStatus: 'SUBMITTED' })).toEqual({
      success: true,
      valid: true,
    });
  });
});

describe('a tool called with a params object, as a 7.x engine route is', () => {
  it('reads a score, a format and a matchUp', () => {
    expect(tools.scoring.checkScoreHasValue({ score: { sets: [{ side1Score: 1 }] } })).toEqual(true);
    expect(tools.scoring.getSetComplement({ isSide1: true, lowValue: 3, setTo: 6, tiebreakAt: 6 })).toEqual([3, 6]);
    expect(tools.draws.getValidGroupSizes({ drawSize: 8 }).validGroupSizes).toContain(4);
  });

  it('refuses a missing required input instead of throwing', () => {
    expect(tools.rankings.generateRankingList({} as any)).toMatchObject({ error: { code: 'ERR_MISSING_VALUE' } });
    expect(tools.rankings.deriveRankingList({} as any)).toMatchObject({ error: { code: 'ERR_MISSING_VALUE' } });
  });
});
