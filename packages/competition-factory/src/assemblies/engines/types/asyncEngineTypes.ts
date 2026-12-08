import type { AsyncEngineDirectMethod } from './asyncEngineDirectMethods';
import type { FactoryEngineMethod, ResultType } from '@Types/factoryTypes';
import type { MethodRemovedResult } from '@Global/state/methodRemoved';
import type { EngineSetup, FactoryEngineTyped, QueueDirectives } from './engineTypes';
import type { ContextualMethodName, MethodSignatures } from './methodSignatures';

/** Always a Promise, even when a source signature currently returns any. */
export type AsyncEngineMethod<F> = F extends (...args: infer Args) => infer Result
  ? (...args: Args) => Promise<AsyncEngineResult<Awaited<Result>>>
  : never;

/** A contextual getter's two call forms (`ContextualEngineMethod`), each returning a Promise. */
export type AsyncContextualEngineMethod<F> = F extends {
  (...args: infer HydratedArgs): infer HydratedResult;
  (...args: infer StoredArgs): infer StoredResult;
}
  ? {
      (...args: HydratedArgs): Promise<AsyncEngineResult<Awaited<HydratedResult>>>;
      (...args: StoredArgs): Promise<AsyncEngineResult<Awaited<StoredResult>>>;
    }
  : never;

// Some source annotations omit shared envelope fields (for example addEvent's
// success flag). Admit those optional fields without promising they are present.
type AsyncEngineResult<Result> = Result extends object ? Result & Pick<ResultType, 'success' | 'error'> : Result;

/** These synchronous facades do not await governor calls and are not async-safe. */
export type AsyncEngineUnsupportedFacade = 'q' | 'build';

type PreviewResult<Method extends 'dryRun' | 'explain'> = ReturnType<FactoryEngineTyped[Method]>;
type MaybeAsync<Result> = Result | Promise<Result>;

/** Direct engineStart mounts: synchronous setup/readback, plus the existing event bus. */
export interface AsyncEngineSetup
  extends EngineSetup<AsyncFactoryEngine>, Pick<FactoryEngineTyped, 'on' | 'once' | 'off' | 'waitFor' | 'inspect'> {
  /** Await the result when a registered directive may return a Promise. */
  dryRun<Custom extends string = never>(directives: QueueDirectives<Custom>): MaybeAsync<PreviewResult<'dryRun'>>;
  explain(method: string, params?: Record<string, any>): MaybeAsync<PreviewResult<'explain'>>;
  version(): string;
  /** @deprecated removed in 8.0.0: returns `METHOD_REMOVED`; see https://courthive.github.io/competition-factory/docs/migration-8.0.0#the-outcome-pipeline-selector-is-removed */
  outcomePipeline(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated removed in 8.0.0: returns `METHOD_REMOVED`; see https://courthive.github.io/competition-factory/docs/migration-8.0.0#the-outcome-pipeline-selector-is-removed */
  getOutcomePipeline(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated removed in 8.0.0: returns `METHOD_REMOVED`; use `setMatchUpStatus` (https://courthive.github.io/competition-factory/docs/migration-8.0.0#engine-and-governor-routes) */
  setMatchUpState(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.officiating.queryOfficialRecord`. Returns `METHOD_REMOVED`. */
  queryOfficialRecord(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.officiating.validateOfficiatingStatusTransition`. Returns `METHOD_REMOVED`. */
  validateOfficiatingStatusTransition(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.sanctioning.querySanctioningRecord`. Returns `METHOD_REMOVED`. */
  querySanctioningRecord(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.sanctioning.validateStatusTransition`. Returns `METHOD_REMOVED`. */
  validateStatusTransition(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getLadderMovement(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  refreshLadderRatings(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  validateScheduleScenario(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  removeOrphanedTieFormats(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  addNotes(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getAllowedDrawTypes(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getTournamentTimeItem(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  removeNotes(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  publicFindVenue(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Import `addFinishingRounds` from `competition-factory/finishing-rounds`. Returns `METHOD_REMOVED`. */
  addFinishingRounds(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.analyzeSequence`. Returns `METHOD_REMOVED`. */
  analyzeSequence(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  createMatchUp(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.deduceMatchUpFormat`. Returns `METHOD_REMOVED`. */
  deduceMatchUpFormat(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.enrichPointHistory`. Returns `METHOD_REMOVED`. */
  enrichPointHistory(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.exportMatchUpJSON`. Returns `METHOD_REMOVED`. */
  exportMatchUpJSON(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.getQuickStats`. Returns `METHOD_REMOVED`. */
  getQuickStats(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.getSetScoreString`. Returns `METHOD_REMOVED`. */
  getSetScoreString(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.groupByMatch`. Returns `METHOD_REMOVED`. */
  groupByMatch(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.inferServeSide`. Returns `METHOD_REMOVED`. */
  inferServeSide(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.mcpValidator`. Returns `METHOD_REMOVED`. */
  mcpValidator(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.parseCSV`. Returns `METHOD_REMOVED`. */
  parseCSV(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.parseMCPPoint`. Returns `METHOD_REMOVED`. */
  parseMCPPoint(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.pbpValidator`. Returns `METHOD_REMOVED`. */
  pbpValidator(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.resolvePointValue`. Returns `METHOD_REMOVED`. */
  resolvePointValue(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.shotParser`. Returns `METHOD_REMOVED`. */
  shotParser(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.shotSplitter`. Returns `METHOD_REMOVED`. */
  shotSplitter(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.validateMCPMatch`. Returns `METHOD_REMOVED`. */
  validateMCPMatch(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  validateMatchUp(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.isAggregateFormat`. Returns `METHOD_REMOVED`. */
  isAggregateFormat(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.isValidMatchUpFormat`. Returns `METHOD_REMOVED`. */
  isValid(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.validateMatchUpFormat`. Returns `METHOD_REMOVED`. */
  validateMatchUpFormat(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.aggregateDeciderSetNumber`. Returns `METHOD_REMOVED`. */
  aggregateDeciderSetNumber(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.finalSetGoverns`. Returns `METHOD_REMOVED`. */
  finalSetGoverns(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.parse`. Returns `METHOD_REMOVED`. */
  parse(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.stringify`. Returns `METHOD_REMOVED`. */
  stringify(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated See the progression-edge migration guide. Returns `METHOD_REMOVED`. */
  addGoesTo(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  generateDrawStructuresAndLinks(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getDrawCompleteness(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getDrawDefinitionTimeItem(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getDrawStructures(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.draws.getDrawTypeCoercion`. Returns `METHOD_REMOVED`. */
  getDrawTypeCoercion(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getPositionsPlayedOff(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  hasLuckyRounds(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  predictDrawCompetitiveBands(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  updateTeamLineUp(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.draws.validatePlayoffGroups`. Returns `METHOD_REMOVED`. */
  validatePlayoffGroups(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.matchUps.calculateMatchUpMargin`. Returns `METHOD_REMOVED`. */
  calculateMatchUpMargin(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getMatchUpRatingDelta(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.matchUps.getMatchUpType`. Returns `METHOD_REMOVED`. */
  getMatchUpType(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.matchUps.participantScheduledMatchUps`. Returns `METHOD_REMOVED`. */
  participantScheduledMatchUps(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  predictMatchUpCompetitiveBands(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.matchUps.validMatchUp`. Returns `METHOD_REMOVED`. */
  validMatchUp(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.matchUps.validMatchUps`. Returns `METHOD_REMOVED`. */
  validMatchUps(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getParticipantTimeItem(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getPresenceExpectation(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getPresenceRules(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.rankings.getScaleValues`. Returns `METHOD_REMOVED`. */
  getScaleValues(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  validateLineUp(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  validatePresenceAttribution(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.entries.getEntryFeeRange`. Returns `METHOD_REMOVED`. */
  getEntryFeeRange(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.entries.isIndeterminateFee`. Returns `METHOD_REMOVED`. */
  isIndeterminateFee(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.entries.resolveEntryFee`. Returns `METHOD_REMOVED`. */
  resolveEntryFee(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  getEventCompleteness(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  removeScaleValues(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  validateCategory(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.rankings.deriveRankingList`. Returns `METHOD_REMOVED`. */
  applyDerivedRankings(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.rankings.getAwardPoints`. Returns `METHOD_REMOVED`. */
  getAwardPoints(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `getPublishState`. Returns `METHOD_REMOVED`. */
  isTournamentPublished(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Returns `METHOD_REMOVED`. */
  isTournamentVisible(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.publishing.isVisiblyPublished`. Returns `METHOD_REMOVED`. */
  isVisiblyPublished(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.rankings.getParticipantPoints`. Returns `METHOD_REMOVED`. */
  getParticipantPoints(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.rankings.getQualityWinPoints`. Returns `METHOD_REMOVED`. */
  getQualityWinPoints(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.validateTieFormat`. Returns `METHOD_REMOVED`. */
  validateTieFormat(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Removed in 8.0.0. Returns `METHOD_REMOVED`. */
  mintCollectionIds(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Removed in 8.0.0. Returns `METHOD_REMOVED`. */
  remapDrawDefinitionMatchUpIds(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Removed in 8.0.0. Returns `METHOD_REMOVED`. */
  validateCollectionDefinition(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.addPoint`. Returns `METHOD_REMOVED`. */
  addPoint(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.calculateMatchStatistics`. Returns `METHOD_REMOVED`. */
  calculateMatchStatistics(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.calculatePointsTo`. Returns `METHOD_REMOVED`. */
  calculatePointsTo(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.getEpisodes`. Returns `METHOD_REMOVED`. */
  getEpisodes(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.getScore`. Returns `METHOD_REMOVED`. */
  getScore(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.getScoreboard`. Returns `METHOD_REMOVED`. */
  getScoreboard(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.getWinner`. Returns `METHOD_REMOVED`. */
  getWinner(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.isComplete`. Returns `METHOD_REMOVED`. */
  isComplete(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.parse`. Returns `METHOD_REMOVED`. */
  parseMatchUpFormat(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.pointParser`. Returns `METHOD_REMOVED`. */
  pointParser(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.formats.stringify`. Returns `METHOD_REMOVED`. */
  stringifyMatchUpFormat(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.toStatObjects`. Returns `METHOD_REMOVED`. */
  toStatObjects(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.validateMatchUpScore`. Returns `METHOD_REMOVED`. */
  validateMatchUpScore(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.scoring.validateSetScore`. Returns `METHOD_REMOVED`. */
  validateSetScore(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.publishing.getRoundVisibilityState`. Returns `METHOD_REMOVED`. */
  getRoundVisibilityState(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.publishing.isEmbargoed`. Returns `METHOD_REMOVED`. */
  isEmbargoed(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.draws.isAdHocType`. Returns `METHOD_REMOVED`. */
  isAdHocType(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `tools.draws.isLadder`. Returns `METHOD_REMOVED`. */
  isLadder(...removed: unknown[]): MethodRemovedResult;
}

type GovernorNames = Exclude<FactoryEngineMethod, AsyncEngineDirectMethod | 'execute' | 'executionQueue'>;
type TypedGovernorNames = Extract<GovernorNames, keyof MethodSignatures>;

/**
 * Public async surface. Governor methods and dispatch return Promises; direct
 * setup methods retain their actual synchronous contract. No string index or
 * bare-any fallback can hide a missing await. Unresolved results are unknown.
 */
export type AsyncFactoryEngine = AsyncEngineSetup & {
  [Name in TypedGovernorNames]: Name extends ContextualMethodName
    ? AsyncContextualEngineMethod<MethodSignatures[Name]>
    : AsyncEngineMethod<MethodSignatures[Name]>;
} & {
  [Name in Exclude<GovernorNames, keyof MethodSignatures>]: (...args: unknown[]) => Promise<unknown>;
} & {
  executionQueue<Custom extends string = never>(
    directives: QueueDirectives<Custom>,
    rollbackOnError?: boolean,
  ): Promise<ResultType & { results?: unknown[]; rolledBack?: boolean }>;
  execute(args: Record<string, unknown>): Promise<unknown>;
};

/** The constructor can refuse when the state provider cannot create an instance. */
export type AsyncEngineInitializationError = { error: unknown };

export interface AsyncEngineFactory {
  (test: true): AsyncFactoryEngine;
  (test?: boolean): AsyncFactoryEngine | AsyncEngineInitializationError;
}
