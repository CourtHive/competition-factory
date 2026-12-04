import { getMethods, setStateMethods, setStateProvider } from '@Global/state/globalState';
import { asyncEngine as createAsyncEngine } from '@Assemblies/engines/async';
import { getOutcomePipeline, setOutcomePipeline } from '@Global/state/globalState';
import asyncGlobalState from '@Server/providers/factory/engines/asyncGlobalState';
import syncGlobalState from '@Global/state/syncGlobalState';
import { officiatingEngine } from '@Assemblies/engines/officiating';
import { sanctioningEngine } from '@Assemblies/engines/sanctioning';
import { matchUpEngine } from '@Assemblies/engines/matchUp';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import * as governors from '@Assemblies/governors';
import asyncEngine from '@Engines/asyncEngine';
import * as tools from '@Assemblies/tools';
import * as availability from '@Assemblies/engines/availability';
import { createMatchUp } from '@Scoring/v1/createMatchUp';
import { describe, expect, it } from 'vitest';

// constants
import { METHOD_REMOVED } from '@Constants/errorConditionConstants';
import { REMOVED_AVAILABILITY_METHODS } from '@Global/state/methodRemoved';

/**
 * A NAME REMOVED IN 8.0.0 IS TOLD SO. The outcome pipeline selector (one pipeline in 8.0.0) and `setMatchUpState` (a
 * public route that could refuse after writing) stay callable by name, and every call returns an error result,
 * METHOD_REMOVED, naming what was removed and linking the migration guide. None of them throws.
 */
const removal = (method: string, option?: string) => ({
  error: METHOD_REMOVED,
  context: expect.objectContaining({
    method,
    ...(option ? { option } : {}),
    migration: expect.stringContaining('migration-8.0.0'),
  }),
});

function loaded() {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], nonRandom: 1 });
  tournamentEngine.setState(tournamentRecord);
  const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
  const matchUpId = tournamentEngine.allDrawMatchUps({ drawId }).matchUps[0].matchUpId;
  return {
    drawId,
    matchUpId,
    before,
    unchanged: () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord) === before,
  };
}

// the 42 availability routes retired by #6773, and the five positional helpers that followed them off the governor
const retiredAvailabilityMethods = [
  'EvaluatorRegistry',
  'applyAvailabilityToTournamentRecord',
  'buildDayRange',
  'buildEdges',
  'buildSchedulingProfileFromUISelections',
  'calculateCapacityStats',
  'calculateCourtHours',
  'clampDragToCollisions',
  'clampToDayRange',
  'compareCapacityCurves',
  'computePlanItemId',
  'courtDayKey',
  'courtKey',
  'createFollowByEvaluator',
  'deriveRailSegments',
  'diffMinutes',
  'extractDay',
  'filterCapacityCurve',
  'findBlocksContainingTime',
  'formatConflicts',
  'generateCapacityCurve',
  'getHighestSeverity',
  'groupConflictsBySeverity',
  'hhmmToMinutes',
  'intervalsOverlap',
  'iterateDayTicks',
  'mergeAdjacentSegments',
  'mergeOverlappingAvailability',
  'minutesToHhmm',
  'overlappingRange',
  'railsToDateAvailability',
  'rangesOverlap',
  'resolveCourtId',
  'resolveStatus',
  'resolveVenueId',
  'runValidationPipeline',
  'sampleCapacityCurve',
  'snapIsoToGranularity',
  'snapToGranularity',
  'sortBlocksByStart',
  'sortEdges',
  'timeInsideBlock',
  'validateDateAvailability',
  'validateSchedulingProfileFormat',
  'validateSegments',
  'venueDayKey',
  'venueKey',
] as const;

const retiredDrawMethods = [
  'addGoesTo',
  'generateDrawStructuresAndLinks',
  'getDrawCompleteness',
  'getDrawDefinitionTimeItem',
  'getDrawStructures',
  'getDrawTypeCoercion',
  'getPositionsPlayedOff',
  'hasLuckyRounds',
  'predictDrawCompetitiveBands',
  'updateTeamLineUp',
  'validatePlayoffGroups',
] as const;

const retiredScoreMethods = [
  'analyzeSequence',
  'createMatchUp',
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
  'validateMatchUp',
] as const;

// positional functions that left the score governor at 8.0.0: tools.scoring, and tools.formats for the two aliases
const positionalScoreQueries = [
  'calculateMatchStatistics',
  'getEpisodes',
  'getScore',
  'getScoreboard',
  'getWinner',
  'isComplete',
  'toStatObjects',
  'validateMatchUpScore',
  'validateSetScore',
] as const;
const positionalScoreMutations = ['addPoint', 'calculatePointsTo'] as const;
const positionalScoreHelpers = ['parseMatchUpFormat', 'stringifyMatchUpFormat'] as const;
const positionalScoreMethods = [
  ...positionalScoreQueries,
  ...positionalScoreMutations,
  ...positionalScoreHelpers,
  'pointParser',
] as const;
const toolsHomeOf = (method: string) =>
  ({ parseMatchUpFormat: tools.formats.parse, stringifyMatchUpFormat: tools.formats.stringify })[method] ??
  tools.scoring[method];

// publishing predicates that left publishingGovernor and queryGovernor at 8.0.0: tools.publishing, taking asOf
const positionalPublishingMethods = ['getRoundVisibilityState', 'isEmbargoed'] as const;

// draw-type predicates that left drawsGovernor and queryGovernor at 8.0.0: tools.draws
const positionalDrawMethods = ['isAdHocType', 'isLadder'] as const;

// the rest of the retired matchUpFormat governor: positional functions, on tools.formats alone
const retiredFormatMethods = ['aggregateDeciderSetNumber', 'finalSetGoverns', 'parse', 'stringify'] as const;

const retiredMatchUpMethods = [
  'calculateMatchUpMargin',
  'getMatchUpRatingDelta',
  'getMatchUpType',
  'participantScheduledMatchUps',
  'predictMatchUpCompetitiveBands',
  'validMatchUp',
  'validMatchUps',
] as const;

const retiredParticipantMethods = [
  'getParticipantTimeItem',
  'getPresenceExpectation',
  'getPresenceRules',
  'getScaleValues',
  'validateLineUp',
  'validatePresenceAttribution',
] as const;

const retiredEntryMethods = ['getEntryFeeRange', 'isIndeterminateFee', 'resolveEntryFee'] as const;

const retiredEventMethods = ['getEventCompleteness', 'removeScaleValues', 'validateCategory'] as const;

const retiredEventQueries = ['getEventCompleteness'] as const;
const retiredEventMutations = ['removeScaleValues', 'validateCategory'] as const;
const scopedGovernorMethods = [
  ...positionalScoreMethods,
  ...positionalPublishingMethods,
  ...positionalDrawMethods,
  ...retiredMatchUpMethods,
  ...retiredParticipantMethods,
  ...retiredEntryMethods,
  ...retiredEventMethods,
] as const;

const retiredGovernorMethods = [
  'getLadderMovement',
  'refreshLadderRatings',
  'validateScheduleScenario',
  'removeOrphanedTieFormats',
  'addNotes',
  'getAllowedDrawTypes',
  'getTournamentTimeItem',
  'removeNotes',
  'publicFindVenue',
  'queryOfficialRecord',
  'validateOfficiatingStatusTransition',
  'querySanctioningRecord',
  'validateStatusTransition',
  ...scopedGovernorMethods,
  'isAggregateFormat',
  'isValid',
  'validateMatchUpFormat',
  ...retiredFormatMethods,
  ...retiredDrawMethods,
  ...retiredAvailabilityMethods,
  ...retiredScoreMethods,
  'addFinishingRounds',
  'applyDerivedRankings',
  'getAwardPoints',
  'isTournamentPublished',
  'isTournamentVisible',
  'isVisiblyPublished',
  'getParticipantPoints',
  'getQualityWinPoints',
  'validateTieFormat',
  'mintCollectionIds',
  'remapDrawDefinitionMatchUpIds',
  'validateCollectionDefinition',
] as const;

describe('the sync engine', () => {
  it.each([
    ['outcomePipeline', ['v1']],
    ['outcomePipeline', []],
    ['getOutcomePipeline', []],
  ])('%s(%j) returns METHOD_REMOVED', (method, args) => {
    const { unchanged } = loaded();
    let result: any;
    expect(() => (result = (tournamentEngine as any)[method](...args))).not.toThrow();
    expect(result).toMatchObject(removal(method));
    expect(unchanged()).toBe(true);
  });

  it.each(retiredGovernorMethods)('%s returns a removal result and preserves the record', (method) => {
    tournamentEngine.reset();
    expect(tournamentEngine[method]({})).toMatchObject(removal(method));
    const { drawId, unchanged } = loaded();
    const result = tournamentEngine[method]({ drawId });
    expect(result).toMatchObject(removal(method));
    expect(result.context.migration).toContain('#engine-and-governor-routes');
    expect(unchanged()).toBe(true);
  });

  it.each(retiredScoreMethods)('returns a removal result from the standalone matchUp engine for %s', (method) => {
    expect(matchUpEngine[method]({})).toMatchObject(removal(method));
  });

  it.each(positionalScoreMethods)('refuses the positional %s on both engines; it works from tools', (method) => {
    const { unchanged } = loaded();
    expect(tournamentEngine[method]([], 'SET3-S:6/TB7')).toMatchObject(removal(method));
    expect(matchUpEngine[method]({})).toMatchObject(removal(method));
    expect(unchanged()).toBe(true);
    expect(typeof toolsHomeOf(method)).toBe('function');
    for (const receiver of [
      governors.scoreGovernor,
      governors.scoreGovernor.query,
      governors.scoreGovernor.mutate,
      governors.scoreGovernor.helpers,
    ]) {
      expect(receiver).not.toHaveProperty(method);
    }
  });

  it('answers the moved score functions from tools with their positional arguments', () => {
    const { scoring, formats } = tools;
    const format = 'SET3-S:6/TB7';
    expect(scoring.validateMatchUpScore([{ setNumber: 1, side1Score: 7, side2Score: 2 }], format).isValid).toBe(false);
    expect(scoring.validateSetScore({ setNumber: 1, side1Score: 6, side2Score: 3 }, format).isValid).toBe(true);
    expect(formats.stringify(formats.parse(format))).toBe(format);
    let matchUp: any = createMatchUp({ matchUpFormat: format });
    for (let point = 0; point < 4; point += 1) matchUp = scoring.addPoint(matchUp, { winner: 0 });
    expect(scoring.getScore(matchUp).games).toEqual([1, 0]);
    expect(scoring.isComplete(matchUp)).toBe(false);
    expect(scoring.getWinner(matchUp)).toBeUndefined();
    expect(typeof scoring.getScoreboard(matchUp)).toBe('string');
    expect(Array.isArray(scoring.getEpisodes(matchUp))).toBe(true);
    const statistics = scoring.calculateMatchStatistics(matchUp, matchUp.history.points);
    expect(Array.isArray(scoring.toStatObjects(statistics))).toBe(true);
  });

  it.each(positionalPublishingMethods)('refuses the publishing predicate %s; tools.publishing answers it', (method) => {
    const { unchanged } = loaded();
    const detail = { published: true, embargo: '2026-11-07T12:00:00.000Z' };
    expect(tournamentEngine[method](detail, '2026-11-07T11:00:00.000Z')).toMatchObject(removal(method));
    expect(unchanged()).toBe(true);
    for (const receiver of [
      governors.publishingGovernor,
      governors.publishingGovernor.query,
      governors.queryGovernor,
    ]) {
      expect(receiver).not.toHaveProperty(method);
    }
    expect(tools.publishing.isEmbargoed(detail, '2026-11-07T11:00:00.000Z')).toBe(true);
    expect(tools.publishing.isEmbargoed(detail, '2026-11-07T13:00:00.000Z')).toBe(false);
    const structureDetail = { scheduledRounds: { 2: { embargo: detail.embargo } } };
    const matchUps = [{ roundNumber: 1 }, { roundNumber: 2 }];
    expect(tools.publishing.getRoundVisibilityState(structureDetail, matchUps, '2026-11-07T11:00:00.000Z')).toEqual({
      2: { embargoed: true },
    });
  });

  it.each(positionalDrawMethods)('refuses the draw-type predicate %s; tools.draws answers it', (method) => {
    const { unchanged } = loaded();
    expect(tournamentEngine[method]({ drawType: 'LADDER' })).toMatchObject(removal(method));
    expect(unchanged()).toBe(true);
    for (const receiver of [governors.drawsGovernor, governors.drawsGovernor.query, governors.queryGovernor]) {
      expect(receiver).not.toHaveProperty(method);
    }
    expect(tools.draws[method]({ drawType: 'LADDER' })).toBe(true);
    expect(tools.draws[method]('ROUND_ROBIN')).toBe(false);
  });

  it.each(retiredScoreMethods)('omits %s from the score governor', (method) => {
    for (const receiver of [governors.scoreGovernor, governors.scoreGovernor.mutate, governors.scoreGovernor.query]) {
      expect(receiver).not.toHaveProperty(method);
    }
  });

  it.each([
    { area: 'matchUpGovernor', methods: retiredMatchUpMethods },
    { area: 'participantGovernor', methods: retiredParticipantMethods },
    { area: 'entriesGovernor', methods: retiredEntryMethods },
    { area: 'eventGovernor', methods: retiredEventMethods },
  ] as const)('omits retired methods from $area and its aliases', ({ area, methods }) => {
    const owner = governors[area];
    for (const method of methods) {
      for (const receiver of [owner, owner.query, owner.mutate, governors.queryGovernor]) {
        expect(receiver).not.toHaveProperty(method);
      }
    }
  });

  it('retires the format governor and keeps the shared engine validator', () => {
    expect(governors).not.toHaveProperty('matchUpFormatGovernor');
    for (const receiver of [governors.scoreGovernor, governors.scoreGovernor.query]) {
      expect(receiver).not.toHaveProperty('isValidMatchUpFormat');
    }
    for (const method of ['isAggregateFormat', 'validateMatchUpFormat', ...retiredFormatMethods]) {
      expect(typeof tools.formats[method]).toBe('function');
    }
    expect(tools.formats).not.toHaveProperty('isValid');
    for (const receiver of [governors.matchUpGovernor, governors.queryGovernor, tools.formats]) {
      expect(receiver.isValidMatchUpFormat).toBe(tools.formats.isValidMatchUpFormat);
    }
    expect(tournamentEngine.isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' })).toBe(true);
    expect(tournamentEngine.isValidMatchUpFormat({ matchUpFormat: 'SET2-S:6/TB7' })).toBe(false);
    expect(matchUpEngine.isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' })).toBe(true);
    expect(matchUpEngine.isValidMatchUpFormat({ matchUpFormat: 'SET2-S:6/TB7' })).toBe(false);
  });

  it.each(retiredFormatMethods)('refuses the positional %s, which stays callable on tools.formats', (method) => {
    const { unchanged } = loaded();
    expect(tournamentEngine[method]('SET3-S:6/TB7')).toMatchObject(removal(method));
    expect(unchanged()).toBe(true);
    expect(tools.formats.stringify(tools.formats.parse('SET3-S:6/TB7'))).toBe('SET3-S:6/TB7');
  });

  it.each(retiredAvailabilityMethods)(
    'keeps %s on standalone availability and refuses it on an unloaded engine',
    (method) => {
      expect(typeof availability[method]).toBe('function');
      tournamentEngine.reset();
      expect(tournamentEngine[method]({})).toMatchObject(removal(method));
    },
  );

  it('retires the availability governor: no governor carries its names, and every engine still refuses them', async () => {
    expect(governors).not.toHaveProperty('availabilityGovernor');
    expect([...REMOVED_AVAILABILITY_METHODS].sort()).toEqual([...retiredAvailabilityMethods].sort());
    const holders = Object.entries(governors)
      .filter(([, governor]) => !!governor && typeof governor === 'object')
      .filter(([, governor]) => retiredAvailabilityMethods.some((method) => method in governor))
      .map(([governorName]) => governorName);
    expect(holders).toEqual([]);
    // a bare engine, which imports no governor, refuses each name directly, by name and in a queue
    const bare = createAsyncEngine(true);
    const governed = createAsyncEngine(true);
    governed.importMethods(governors, true, 1);
    for (const engine of [bare, governed]) {
      for (const method of retiredAvailabilityMethods) {
        expect(await engine[method]({})).toMatchObject(removal(method));
        expect(await engine.execute({ method, params: {} })).toMatchObject(removal(method));
        expect(await engine.executionQueue([{ method, params: {} }])).toMatchObject(removal(method));
      }
    }
  });

  it.each(retiredDrawMethods)('omits %s from the retired draw governor placements', (method) => {
    for (const receiver of [
      governors.drawsGovernor,
      governors.drawsGovernor.query,
      governors.drawsGovernor.mutate,
      governors.queryGovernor,
      governors.generationGovernor,
    ]) {
      expect(receiver).not.toHaveProperty(method);
    }
  });

  it('removes the officiating governor placements and leaves the specialist engine surface intact', () => {
    for (const method of ['queryOfficialRecord', 'validateOfficiatingStatusTransition']) {
      expect(governors.officiatingGovernor).not.toHaveProperty(method);
      expect(officiatingEngine).not.toHaveProperty(method);
    }
  });

  it('removes the sanctioning governor placements and leaves the specialist engine surface intact', () => {
    for (const method of ['querySanctioningRecord', 'validateStatusTransition']) {
      expect(governors.sanctioningGovernor).not.toHaveProperty(method);
      expect(sanctioningEngine).not.toHaveProperty(method);
    }
  });

  it('omits the retired administration placements', () => {
    expect(governors.ladderGovernor).not.toHaveProperty('getLadderMovement');
    expect(governors.ladderGovernor).not.toHaveProperty('refreshLadderRatings');
    expect(governors.scheduleGovernor).not.toHaveProperty('validateScheduleScenario');
    expect(governors.tieFormatGovernor).not.toHaveProperty('removeOrphanedTieFormats');
    expect(governors.tournamentGovernor).not.toHaveProperty('addNotes');
    expect(governors.tournamentGovernor).not.toHaveProperty('getAllowedDrawTypes');
    expect(governors.tournamentGovernor).not.toHaveProperty('getTournamentTimeItem');
    expect(governors.tournamentGovernor).not.toHaveProperty('removeNotes');
    expect(governors.queryGovernor).not.toHaveProperty('getAllowedDrawTypes');
    expect(governors.queryGovernor).not.toHaveProperty('getTournamentTimeItem');
    expect(governors.queryGovernor).not.toHaveProperty('publicFindVenue');
    expect(governors.venueGovernor).not.toHaveProperty('publicFindVenue');
  });

  it('omits the retired governor exports', () => {
    expect(governors.drawsGovernor).not.toHaveProperty('addFinishingRounds');
    expect(governors.rankingGovernor).not.toHaveProperty('applyDerivedRankings');
    expect(governors.rankingGovernor.query).not.toHaveProperty('applyDerivedRankings');
    expect(governors.rankingGovernor).not.toHaveProperty('getAwardPoints');
    expect(governors.rankingGovernor.query).not.toHaveProperty('getAwardPoints');
    expect(governors.publishingGovernor).not.toHaveProperty('isTournamentPublished');
    expect(governors.publishingGovernor.query).not.toHaveProperty('isTournamentPublished');
    expect(governors.queryGovernor).not.toHaveProperty('isTournamentPublished');
    expect(governors.publishingGovernor).not.toHaveProperty('isTournamentVisible');
    expect(governors.publishingGovernor.query).not.toHaveProperty('isTournamentVisible');
    expect(governors.queryGovernor).not.toHaveProperty('isTournamentVisible');
    expect(governors.publishingGovernor).not.toHaveProperty('isVisiblyPublished');
    expect(governors.publishingGovernor.query).not.toHaveProperty('isVisiblyPublished');
    expect(governors.queryGovernor).not.toHaveProperty('isVisiblyPublished');
    expect(governors.rankingGovernor).not.toHaveProperty('getParticipantPoints');
    expect(governors.rankingGovernor.query).not.toHaveProperty('getParticipantPoints');
    expect(governors.rankingGovernor).not.toHaveProperty('getQualityWinPoints');
    expect(governors.rankingGovernor.query).not.toHaveProperty('getQualityWinPoints');
    expect(governors.scoreGovernor).not.toHaveProperty('validateTieFormat');
    expect(governors.scoreGovernor.query).not.toHaveProperty('validateTieFormat');
    expect(governors.drawsGovernor).not.toHaveProperty('remapDrawDefinitionMatchUpIds');
    expect(governors.drawsGovernor.mutate).not.toHaveProperty('remapDrawDefinitionMatchUpIds');
    expect(governors.tieFormatGovernor).not.toHaveProperty('validateCollectionDefinition');
    expect(governors.tieFormatGovernor.query).not.toHaveProperty('validateCollectionDefinition');
    expect(governors.queryGovernor).not.toHaveProperty('validateCollectionDefinition');
    expect(governors.tieFormatGovernor).not.toHaveProperty('mintCollectionIds');
    expect(governors.tieFormatGovernor.mutate).not.toHaveProperty('mintCollectionIds');
  });

  it('setMatchUpState returns METHOD_REMOVED and writes nothing', () => {
    const { drawId, matchUpId, unchanged } = loaded();
    const result: any = (tournamentEngine as any).setMatchUpState({ drawId, matchUpId, winningSide: 1 });
    expect(result).toMatchObject(removal('setMatchUpState'));
    expect(result.context.migration).toContain('#engine-and-governor-routes');
    expect(unchanged()).toBe(true);
    expect((governors.matchUpGovernor as any).setMatchUpState).toBeUndefined();
  });

  it.each(['outcomePipeline', 'getOutcomePipeline', 'setMatchUpState', ...retiredGovernorMethods])(
    'a %s directive returns METHOD_REMOVED',
    (method) => {
      const { drawId, matchUpId, unchanged } = loaded();
      const queued: any = tournamentEngine.executionQueue([{ method, params: { drawId, matchUpId, winningSide: 1 } }]);
      expect(queued).toMatchObject(removal(method));
      const invoked: any = tournamentEngine.execute({ method, params: { drawId, matchUpId } });
      expect(invoked).toMatchObject(removal(method));
      expect(unchanged()).toBe(true);
    },
  );
});

describe('a manually assembled engine', () => {
  it('returns the named refusal from both public views of a registered method', () => {
    const result = setStateMethods(governors.matchUpGovernor, false, 0, false);
    const registered: Record<string, (params: unknown) => unknown> = result.methods ?? {};
    expect(registered.getMatchUpType({ matchUp: { matchUpType: 'SINGLES' } })).toMatchObject(removal('getMatchUpType'));
    expect(getMethods().getMatchUpType({ matchUp: { matchUpType: 'SINGLES' } })).toMatchObject(
      removal('getMatchUpType'),
    );
  });

  it.each([
    { label: 'bare', namespace: {}, methods: [] },
    { label: 'score', namespace: governors.scoreGovernor, methods: positionalScoreMethods },
    { label: 'score query', namespace: governors.scoreGovernor.query, methods: positionalScoreQueries },
    { label: 'score mutate', namespace: governors.scoreGovernor.mutate, methods: positionalScoreMutations },
    { label: 'score helpers', namespace: governors.scoreGovernor.helpers, methods: positionalScoreHelpers },
    { label: 'publishing', namespace: governors.publishingGovernor, methods: positionalPublishingMethods },
    { label: 'publishing query', namespace: governors.publishingGovernor.query, methods: positionalPublishingMethods },
    { label: 'draws', namespace: governors.drawsGovernor, methods: positionalDrawMethods },
    { label: 'draws query', namespace: governors.drawsGovernor.query, methods: positionalDrawMethods },
    { label: 'draws mutate', namespace: governors.drawsGovernor.mutate, methods: [] },
    { label: 'match-up', namespace: governors.matchUpGovernor, methods: retiredMatchUpMethods },
    { label: 'participant query', namespace: governors.participantGovernor.query, methods: retiredParticipantMethods },
    { label: 'entry query', namespace: governors.entriesGovernor.query, methods: retiredEntryMethods },
    { label: 'entry mutate', namespace: governors.entriesGovernor.mutate, methods: [] },
    { label: 'event', namespace: governors.eventGovernor, methods: retiredEventMethods },
    { label: 'event query', namespace: governors.eventGovernor.query, methods: retiredEventQueries },
    { label: 'event mutate', namespace: governors.eventGovernor.mutate, methods: retiredEventMutations },
    {
      label: 'query governor',
      namespace: governors.queryGovernor,
      methods: [
        ...retiredMatchUpMethods,
        ...retiredParticipantMethods,
        ...retiredEntryMethods,
        ...retiredEventQueries,
        ...positionalPublishingMethods,
        ...positionalDrawMethods,
      ],
    },
  ])(
    'keeps the retired names of the selected $label namespace, including object-spread imports',
    ({ namespace, methods }) => {
      for (const selected of [namespace, { ...namespace }]) {
        const engine = createAsyncEngine(true);
        engine.importMethods(selected);
        expect(scopedGovernorMethods.filter((method) => Object.hasOwn(engine, method)).sort()).toEqual(
          [...methods].sort(),
        );
        for (const method of methods) expect(engine[method]({})).toMatchObject(removal(method));
      }
    },
  );
});

describe('the async engine', () => {
  it.each(['outcomePipeline', 'getOutcomePipeline', 'setMatchUpState', ...retiredGovernorMethods])(
    '%s returns METHOD_REMOVED',
    async (method) => {
      setStateProvider(asyncGlobalState);
      try {
        await asyncGlobalState.runWithInstanceState(async () => {
          asyncEngine.importMethods(governors, true, 1);
          const direct: any = await (asyncEngine as any)[method]('v2');
          expect(direct).toMatchObject(removal(method));
          expect(await asyncEngine.execute({ method })).toMatchObject(removal(method));
          const queued: any = await asyncEngine.executionQueue([{ method, params: {} }]);
          expect(queued).toMatchObject(removal(method));
        });
      } finally {
        setStateProvider(syncGlobalState);
      }
    },
  );

  it('keeps isValidMatchUpFormat on the async engine', async () => {
    setStateProvider(asyncGlobalState);
    try {
      await asyncGlobalState.runWithInstanceState(async () => {
        asyncEngine.importMethods(governors, true, 1);
        expect(await asyncEngine.isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' })).toBe(true);
        expect(await asyncEngine.isValidMatchUpFormat({ matchUpFormat: 'SET2-S:6/TB7' })).toBe(false);
      });
    } finally {
      setStateProvider(syncGlobalState);
    }
  });
});

describe('globalState and tools', () => {
  it('setOutcomePipeline and getOutcomePipeline return METHOD_REMOVED', () => {
    expect(setOutcomePipeline()).toMatchObject(removal('setOutcomePipeline'));
    expect((setOutcomePipeline as any)('v1')).toMatchObject(removal('setOutcomePipeline'));
    expect(getOutcomePipeline()).toMatchObject(removal('getOutcomePipeline'));
  });

  it('the footprint refuses its outcomePipeline option, and without it answers for the one pipeline', () => {
    const methods = [{ method: 'setMatchUpStatus', params: { drawId: 'D1', matchUpId: 'M1' } }];
    expect(tools.getMutationFootprint({ methods, outcomePipeline: 'v2' })).toMatchObject(
      removal('getMutationFootprint', 'outcomePipeline'),
    );
    expect(tools.getMutationFootprint({ methods, outcomePipeline: undefined }).shards).toEqual([
      'shell',
      'draw',
      'drawParticipants',
    ]);
    expect(tools.getMutationFootprint({ methods }).shards).toEqual(['shell', 'draw', 'drawParticipants']);
  });
});
