import type { MethodRemovedResult } from '@Global/state/methodRemoved';
import type { availabilityMethodRemoved } from '@Global/state/availabilityMethodRemoved';
import type { FactoryEngineMethod, ReadonlyTournament, ResultType, TournamentRecords } from '@Types/factoryTypes';
import type { LoadedFootprint } from '@Global/state/loadedFootprint';
import type { setClock, setCompetitionClock } from '@Tools/clock';
import type { MethodSignatures } from './methodSignatures';
import type { Tournament } from '@Types/tournamentTypes';
import type { setRandomSource } from '@Tools/prng';
import type * as Forge from '../../../forge';
import type {
  DeepCopyAttributes,
  DevContextType,
  getSchemaWriteMode,
  getStampScope,
  setTournamentId,
} from '@Global/state/globalState';

/**
 * Hint keys consumers pass instead of the fully-resolved entities. The
 * middleware looks these up against state and populates the resolved keys.
 * Universally accepted (and ignored when irrelevant), so the typed surface
 * never blocks a call that names a draw / event / matchUp / structure
 * directly.
 */
type EngineHintKeys = {
  /** Presented to unlock a mutation-locked element; read by the engine's checkMutationLock on every mutation. */
  lockToken?: string;
  tournamentId?: string;
  eventId?: string;
  drawId?: string;
  matchUpId?: string;
  structureId?: string;
};

/**
 * Transform a source function signature into its engine-call-surface
 * signature. Source functions declare params from the perspective of "I
 * receive everything fully resolved" (because the engine guarantees that).
 * Engine consumers call from the OPPOSITE perspective — "I have IDs in
 * state; resolve everything for me."
 *
 * EngineMethod relaxes the param shape so it matches the contract the
 * engine actually offers:
 *   - First param is optional (0-arg calls work for state-only methods)
 *   - All keys in the first param become optional (`Partial<P>`) because
 *     the engine populates auto-resolved entities from state and the
 *     source's own `requireParams()` checks the rest at runtime
 *   - EngineHintKeys (drawId, eventId, matchUpId, structureId, tournamentId)
 *     are admitted universally — they're the lookup keys consumers actually
 *     pass
 *
 * Tradeoff: TS no longer flags missing source-required keys at the type
 * level (e.g. `engine.generateDrawDefinition()` with no drawSize compiles).
 * The source's `requireParams` / nullability checks surface the same issue
 * as a runtime error envelope `{ error: MISSING_X }`. This honest contract
 * matches every documented engine call site in the ecosystem.
 */
export type EngineMethod<F> = F extends (firstParam: infer P, ...rest: infer R) => infer Ret
  ? // `[P] extends [object]` prevents distribution when source declares
    // `(params?: T) => R` — there, `P` infers as `T | undefined`, and the
    // naked-conditional `P extends object` would split the result into a
    // union of two function shapes, which TS then intersects at the call
    // site, putting the un-`Partial`-ed `T` back. The bracketed form keeps
    // `P` whole so the consumer-facing param stays uniformly `Partial<P>`.
    [NonNullable<P>] extends [object]
    ? (params?: Partial<NonNullable<P>> & EngineHintKeys, ...rest: R) => Ret
    : F
  : F;

/** The params that select hydrated matchUps: `inContext`, and `nextMatchUps`, whose additions exist only in context. */
type ContextSelectorKey = 'inContext' | 'nextMatchUps';

/**
 * A contextual overload's first parameter at the engine: as `EngineMethod`'s, with the context selectors kept as
 * declared. Distributed over a union, so each call form of a hydrated overload keeps its own selector.
 */
type ContextualParams<P> =
  NonNullable<P> extends infer Q
    ? Q extends object
      ? Omit<Partial<Q>, ContextSelectorKey> & Pick<Q, Extract<ContextSelectorKey, keyof Q>> & EngineHintKeys
      : never
    : never;

/**
 * A matchUp getter typed by the context it returns. Its source declares two overloads: first the call that returns
 * hydrated matchUps, which `inContext` selects (`inContext: true`, or `true` or omitted for a getter that hydrates by
 * default) and so does `nextMatchUps: true` (it adds attributes only a hydrated matchUp has), then the general call,
 * which returns stored matchUps. `EngineMethod` reads only the last overload, so it would type every call as the
 * general one; this keeps both, each with the engine's relaxed params.
 */
export type ContextualEngineMethod<F> = F extends {
  (...args: infer HydratedArgs): infer HydratedResult;
  (...args: infer StoredArgs): infer StoredResult;
}
  ? HydratedArgs extends [{ inContext: true } | { nextMatchUps: true }, ...unknown[]]
    ? {
        (params: ContextualParams<HydratedArgs[0]>): HydratedResult;
        (params?: ContextualParams<StoredArgs[0]>): StoredResult;
      }
    : {
        (params?: ContextualParams<HydratedArgs[0]>): HydratedResult;
        (params?: ContextualParams<StoredArgs[0]>): StoredResult;
      }
  : EngineMethod<F>;

/**
 * Names of methods provided by the developer-JOY facades (`engine.q`,
 * `engine.on/once/off/waitFor`, `engine.inspect`, `engine.build`). These
 * names also appear in `FactoryEngineMethod` because `gen:engine-methods`
 * walks the runtime engine, so we have to exclude them from the
 * `(...args: any[]) => any` fallback or the open shape competes with the
 * facades' precise generics in the intersection and TS picks `any`.
 */
type FacadeMethodNames = 'q' | 'on' | 'once' | 'off' | 'waitFor' | 'inspect' | 'build' | 'dryRun' | 'explain';

type CopyArgs = [deepCopyOption?: boolean, deepCopyAttributes?: DeepCopyAttributes];
type ReadOptions = { convertExtensions?: boolean; removeExtensions?: boolean };
/**
 * `readOnly: true` returns the engine's live records instead of a copy, typed deeply read-only so a write into them is
 * a compile error (and, with the `readOnlyGuard` dev context, a runtime one). Only a literal `true` selects it.
 */
type ReadOnlyRead = ReadOptions & { readOnly: true };
type CopyingRead = ReadOptions & { readOnly?: false };

/**
 * The setup and state methods `engineStart` mounts on every engine, typed once for both engines. `Engine` is what the
 * chaining ones return: the engine itself, with `error` and `success` set from the call (`processResult`).
 * `outcomePipeline` / `getOutcomePipeline` are typed by each engine on its own.
 */
export interface EngineSetup<Engine> {
  /** @deprecated Use `availability.EvaluatorRegistry`. Returns `METHOD_REMOVED`. */
  EvaluatorRegistry(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.applyAvailabilityToTournamentRecord`. Returns `METHOD_REMOVED`. */
  applyAvailabilityToTournamentRecord(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.buildDayRange`. Returns `METHOD_REMOVED`. */
  buildDayRange(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.buildEdges`. Returns `METHOD_REMOVED`. */
  buildEdges(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.buildSchedulingProfileFromUISelections`. Returns `METHOD_REMOVED`. */
  buildSchedulingProfileFromUISelections(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.calculateCourtHours`. Returns `METHOD_REMOVED`. */
  calculateCourtHours(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.clampDragToCollisions`. Returns `METHOD_REMOVED`. */
  clampDragToCollisions(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.clampToDayRange`. Returns `METHOD_REMOVED`. */
  clampToDayRange(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.compareCapacityCurves`. Returns `METHOD_REMOVED`. */
  compareCapacityCurves(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.computePlanItemId`. Returns `METHOD_REMOVED`. */
  computePlanItemId(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.courtDayKey`. Returns `METHOD_REMOVED`. */
  courtDayKey(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.createFollowByEvaluator`. Returns `METHOD_REMOVED`. */
  createFollowByEvaluator(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.deriveRailSegments`. Returns `METHOD_REMOVED`. */
  deriveRailSegments(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.diffMinutes`. Returns `METHOD_REMOVED`. */
  diffMinutes(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.extractDay`. Returns `METHOD_REMOVED`. */
  extractDay(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.filterCapacityCurve`. Returns `METHOD_REMOVED`. */
  filterCapacityCurve(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.findBlocksContainingTime`. Returns `METHOD_REMOVED`. */
  findBlocksContainingTime(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.generateCapacityCurve`. Returns `METHOD_REMOVED`. */
  generateCapacityCurve(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.groupConflictsBySeverity`. Returns `METHOD_REMOVED`. */
  groupConflictsBySeverity(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.hhmmToMinutes`. Returns `METHOD_REMOVED`. */
  hhmmToMinutes(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.intervalsOverlap`. Returns `METHOD_REMOVED`. */
  intervalsOverlap(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.iterateDayTicks`. Returns `METHOD_REMOVED`. */
  iterateDayTicks(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.mergeAdjacentSegments`. Returns `METHOD_REMOVED`. */
  mergeAdjacentSegments(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.mergeOverlappingAvailability`. Returns `METHOD_REMOVED`. */
  mergeOverlappingAvailability(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.minutesToHhmm`. Returns `METHOD_REMOVED`. */
  minutesToHhmm(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.overlappingRange`. Returns `METHOD_REMOVED`. */
  overlappingRange(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.railsToDateAvailability`. Returns `METHOD_REMOVED`. */
  railsToDateAvailability(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.rangesOverlap`. Returns `METHOD_REMOVED`. */
  rangesOverlap(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.resolveCourtId`. Returns `METHOD_REMOVED`. */
  resolveCourtId(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.resolveVenueId`. Returns `METHOD_REMOVED`. */
  resolveVenueId(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.runValidationPipeline`. Returns `METHOD_REMOVED`. */
  runValidationPipeline(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.sampleCapacityCurve`. Returns `METHOD_REMOVED`. */
  sampleCapacityCurve(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.snapIsoToGranularity`. Returns `METHOD_REMOVED`. */
  snapIsoToGranularity(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.snapToGranularity`. Returns `METHOD_REMOVED`. */
  snapToGranularity(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.sortBlocksByStart`. Returns `METHOD_REMOVED`. */
  sortBlocksByStart(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.sortEdges`. Returns `METHOD_REMOVED`. */
  sortEdges(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.timeInsideBlock`. Returns `METHOD_REMOVED`. */
  timeInsideBlock(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.validateDateAvailability`. Returns `METHOD_REMOVED`. */
  validateDateAvailability(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.validateSchedulingProfileFormat`. Returns `METHOD_REMOVED`. */
  validateSchedulingProfileFormat(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.validateSegments`. Returns `METHOD_REMOVED`. */
  validateSegments(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.venueDayKey`. Returns `METHOD_REMOVED`. */
  venueDayKey(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.venueKey`. Returns `METHOD_REMOVED`. */
  venueKey(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.calculateCapacityStats`. Returns `METHOD_REMOVED`. */
  calculateCapacityStats(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.courtKey`. Returns `METHOD_REMOVED`. */
  courtKey(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.formatConflicts`. Returns `METHOD_REMOVED`. */
  formatConflicts(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.getHighestSeverity`. Returns `METHOD_REMOVED`. */
  getHighestSeverity(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Use `availability.resolveStatus`. Returns `METHOD_REMOVED`. */
  resolveStatus(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Removed in 8.0.0. There is no replacement. */
  todsAvailabilityToBlocks(params?: unknown): ReturnType<typeof availabilityMethodRemoved>;
  /** @deprecated Removed in 8.0.0. There is no replacement. */
  dateAvailabilityToBlocks(params?: unknown): ReturnType<typeof availabilityMethodRemoved>;
  error?: unknown;
  success?: boolean;
  importMethods(
    methods: Record<string, unknown>,
    collections?: boolean | string[],
    depth?: number,
    global?: boolean,
  ): ResultType;
  getState(params: ReadOnlyRead): {
    tournamentId: string | undefined;
    tournamentRecords: { readonly [tournamentId: string]: ReadonlyTournament };
  };
  getState(params?: CopyingRead): { tournamentId: string | undefined; tournamentRecords: TournamentRecords };
  getTournament(params: ReadOnlyRead & { tournamentId?: string }): { tournamentRecord?: ReadonlyTournament };
  getTournament(params?: CopyingRead & { tournamentId?: string }): { tournamentRecord?: Tournament };
  getTournamentId(): string | undefined;
  setTournamentId: typeof setTournamentId;
  reset(): Engine;
  setState(records?: Tournament | Tournament[] | TournamentRecords, ...copy: CopyArgs): Engine;
  setTournamentRecord(record?: Tournament, ...copy: CopyArgs): Engine;
  removeTournamentRecord(tournamentId: string): Engine;
  removeUnlinkedTournamentRecords(): Engine;
  newTournamentRecord(params?: Partial<Tournament>): ResultType & { tournamentId?: string };
  devContext(criteria?: DevContextType): Engine;
  getDevContext(criteria?: DevContextType): DevContextType;
  /** @deprecated Writes use native attributes. Returns METHOD_REMOVED. */
  schemaWriteMode(mode?: unknown): ReturnType<typeof getSchemaWriteMode>;
  getSchemaWriteMode: typeof getSchemaWriteMode;
  stampScope(scope?: ReturnType<typeof getStampScope>): Engine;
  getStampScope: typeof getStampScope;
  loadedFootprint(footprint?: LoadedFootprint, tournamentId?: string): Engine;
  getLoadedFootprint(tournamentId?: string): LoadedFootprint | undefined;
  saveDrawDeletions(flag?: boolean): Engine;
  getSaveDrawDeletions(): boolean;
  auditAuthorityServer(flag?: boolean): Engine;
  getAuditAuthorityServer(): boolean;
  setRandomSource(source?: Parameters<typeof setRandomSource>[0]): Engine;
  setClock(clock?: Parameters<typeof setClock>[0]): Engine;
  setCompetitionClock(provider?: Parameters<typeof setCompetitionClock>[0]): Engine;
}

/** The keys of the previous directive's result that a directive copies into its own params. */
export type DirectivePipe = { [key: string]: boolean };

/** A queued method's params: its first parameter when that is a plain object, else an open object. */
type DirectiveParams<F> = F extends (...args: infer A) => unknown
  ? [NonNullable<A[0]>] extends [readonly unknown[]]
    ? Record<string, unknown>
    : [NonNullable<A[0]>] extends [object]
      ? A[0]
      : Record<string, unknown>
  : Record<string, unknown>;

/** A directive for a method without a typed signature: `params` is an open object. */
type OpenDirective<Name extends string> = { method: Name; params?: Record<string, unknown>; pipe?: DirectivePipe };

/** Registered methods without a typed signature: the availability helpers and the outcome pipeline selectors. */
type OpenMethodName = Exclude<FactoryEngineMethod, keyof MethodSignatures | FacadeMethodNames | SyncEngineSetupName>;

/**
 * One `executionQueue` / `dryRun` directive. For a method with a typed signature, `params` is that method's
 * parameter object, as a direct call takes it. A registered method without one takes an open `params` object, and so
 * does a method the caller registered with `importMethods`, named by `Custom`.
 */
export type Directive<Custom extends string = never> =
  | {
      [M in keyof MethodSignatures]: { method: M; params?: DirectiveParams<MethodSignatures[M]>; pipe?: DirectivePipe };
    }[keyof MethodSignatures]
  | OpenDirective<OpenMethodName | Custom>;

export type Directives<Custom extends string = never> = Directive<Custom>[];

/**
 * What a queue accepts. `Custom` is inferred from the method names the caller passes; a name with a typed signature is
 * removed from it, so that directive's `params` is checked against the signature.
 */
export type QueueDirectives<Custom extends string> = Directives<Exclude<Custom, keyof MethodSignatures>>;

/** The synchronous engines' setup methods, returning the typed engine. */
export type SyncEngineSetup = EngineSetup<FactoryEngineTyped> & {
  /** Run the directives in order as one call; with `rollbackOnError`, a refusal restores the records it started from. */
  executionQueue<Custom extends string = never>(
    directives: QueueDirectives<Custom>,
    rollbackOnError?: boolean,
  ): ResultType & { results?: unknown[]; rolledBack?: boolean };
  /** Run one registered method by name: `{ method, params }`. */
  execute(args: Record<string, unknown>): unknown;
};

/** Named apart from `SyncEngineSetup` so `FactoryEngineTyped` can exclude them without reading its own members. */
type SyncEngineSetupName = keyof EngineSetup<unknown> | 'executionQueue' | 'execute';

/**
 * Closed engine surface for consumers — every method name comes from
 * `factoryEngineMethods.ts`, which is regenerated from the live engine via
 * `pnpm gen:engine-methods`. Has no index signature, so calls like
 * `engine.findEvent(...)` (where `findEvent` is not a registered method)
 * fail at compile time.
 *
 * Methods listed in `MethodSignatures` carry real param + return types lifted
 * from the source declaration via `typeof`, and the setup methods `engineStart`
 * mounts are typed by `SyncEngineSetup`. A method in neither falls through to
 * the `(...args: any[]) => any` fallback: only the availability helpers that
 * leave the engine at 8.0.0 and the outcome pipeline selectors.
 *
 * Opt in at the consumer boundary:
 *
 *   import { tournamentEngine, FactoryEngineTyped } from 'competition-factory';
 *   const engine = tournamentEngine as FactoryEngineTyped;
 */
/** engine methods removed in 8.0.0 that stay on the engine to say so: each returns METHOD_REMOVED */
type RemovedEngineMethodNames =
  | 'outcomePipeline'
  | 'getOutcomePipeline'
  | 'queryOfficialRecord'
  | 'validateOfficiatingStatusTransition'
  | 'querySanctioningRecord'
  | 'validateStatusTransition'
  | 'getLadderMovement'
  | 'refreshLadderRatings'
  | 'validateScheduleScenario'
  | 'removeOrphanedTieFormats'
  | 'addNotes'
  | 'getAllowedDrawTypes'
  | 'getTournamentTimeItem'
  | 'removeNotes'
  | 'publicFindVenue'
  | 'addFinishingRounds'
  | 'analyzeSequence'
  | 'createMatchUp'
  | 'deduceMatchUpFormat'
  | 'enrichPointHistory'
  | 'exportMatchUpJSON'
  | 'getQuickStats'
  | 'getSetScoreString'
  | 'groupByMatch'
  | 'inferServeSide'
  | 'mcpValidator'
  | 'parseCSV'
  | 'parseMCPPoint'
  | 'pbpValidator'
  | 'resolvePointValue'
  | 'shotParser'
  | 'shotSplitter'
  | 'validateMCPMatch'
  | 'validateMatchUp'
  | 'isAggregateFormat'
  | 'isValid'
  | 'validateMatchUpFormat'
  | 'aggregateDeciderSetNumber'
  | 'finalSetGoverns'
  | 'parse'
  | 'stringify'
  | 'addGoesTo'
  | 'generateDrawStructuresAndLinks'
  | 'getDrawCompleteness'
  | 'getDrawDefinitionTimeItem'
  | 'getDrawStructures'
  | 'getDrawTypeCoercion'
  | 'getPositionsPlayedOff'
  | 'hasLuckyRounds'
  | 'predictDrawCompetitiveBands'
  | 'updateTeamLineUp'
  | 'validatePlayoffGroups'
  | 'calculateMatchUpMargin'
  | 'getMatchUpRatingDelta'
  | 'getMatchUpType'
  | 'participantScheduledMatchUps'
  | 'predictMatchUpCompetitiveBands'
  | 'validMatchUp'
  | 'validMatchUps'
  | 'getParticipantTimeItem'
  | 'getPresenceExpectation'
  | 'getPresenceRules'
  | 'getScaleValues'
  | 'validateLineUp'
  | 'validatePresenceAttribution'
  | 'getEntryFeeRange'
  | 'isIndeterminateFee'
  | 'resolveEntryFee'
  | 'getEventCompleteness'
  | 'removeScaleValues'
  | 'validateCategory'
  | 'applyDerivedRankings'
  | 'getAwardPoints'
  | 'isTournamentPublished'
  | 'isTournamentVisible'
  | 'isVisiblyPublished'
  | 'getParticipantPoints'
  | 'getQualityWinPoints'
  | 'validateTieFormat'
  | 'mintCollectionIds'
  | 'remapDrawDefinitionMatchUpIds'
  | 'setMatchUpState'
  | 'validateCollectionDefinition'
  | 'addPoint'
  | 'calculateMatchStatistics'
  | 'calculatePointsTo'
  | 'getEpisodes'
  | 'getScore'
  | 'getScoreboard'
  | 'getWinner'
  | 'isComplete'
  | 'parseMatchUpFormat'
  | 'pointParser'
  | 'stringifyMatchUpFormat'
  | 'toStatObjects'
  | 'validateMatchUpScore'
  | 'validateSetScore'
  | 'getRoundVisibilityState'
  | 'isEmbargoed'
  | 'isAdHocType'
  | 'isLadder';

export type FactoryEngineTyped = MethodSignatures &
  SyncEngineSetup &
  Record<
    Exclude<
      FactoryEngineMethod,
      keyof MethodSignatures | FacadeMethodNames | SyncEngineSetupName | RemovedEngineMethodNames
    >,
    (...args: any[]) => any
  > & {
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

    /**
     * Developer-JOY unwrap query facade — see `src/forge/q.ts`.
     *
     * Returns the unwrapped primary payload of common queries directly:
     *
     *   const events = engine.q.events();          // Event[]
     *   const event  = engine.q.event({ eventId }); // Event | undefined
     *
     * Replaces the `tournamentEngine.getEvents()?.events ?? []` boilerplate.
     * Per-method arg shapes are still `any`; typed signatures are a follow-up.
     */
    q: Forge.QueryFacade;

    /**
     * Developer-JOY typed event bus — see `src/forge/bus.ts`.
     *
     * Multi-subscriber ergonomic surface over the legacy `setSubscriptions`
     * single-callback system. Handlers receive one payload per call (the bus
     * iterates the underlying notice array); ~12 topics are precisely typed
     * via `TopicPayloadMap`, the rest fall through to `unknown`.
     *
     *   const off = engine.on('addMatchUps', e => relay.publish(e.matchUps));
     *   const m   = await engine.waitFor('modifyMatchUp', p => p.matchUp.matchUpId === id);
     */
    // Inline the bus generics directly (rather than `EventBus['on']` lookups)
    // so contextual inference flows through in consumer code under strict.
    // The handler param picks up its TopicPayloadMap[T] type from the topic
    // literal without an explicit annotation.
    on<T extends Forge.Topic>(topic: T, handler: (payload: Forge.TopicPayloadMap[T]) => void): Forge.Unsubscribe;
    once<T extends Forge.Topic>(topic: T, handler: (payload: Forge.TopicPayloadMap[T]) => void): Forge.Unsubscribe;
    off<T extends Forge.Topic>(topic: T, handler?: (payload: Forge.TopicPayloadMap[T]) => void): void;
    waitFor<T extends Forge.Topic>(
      topic: T,
      predicate?: (payload: Forge.TopicPayloadMap[T]) => boolean,
    ): Promise<Forge.TopicPayloadMap[T]>;

    /**
     * Developer-JOY state-inspection snapshot — see `src/forge/inspect.ts`.
     *
     * Returns a typed snapshot of "what's loaded right now": engine version,
     * write-mode flags, loaded tournament IDs + counts, subscribed topics,
     * devContext. Side-effect-free and cheap; safe to call from hot paths.
     */
    inspect(): Forge.EngineInspection;

    /**
     * Developer-JOY fluent builders — see `src/forge/builders/`.
     *
     * Chainable composition of addEvent → addEventEntries →
     * generateDrawDefinition → addDrawDefinition (and addParticipant) into a
     * single executionQueue dispatch; entries always precede the draw, whatever
     * order `.entries()` and `.draw()` are chained in. Pre-assigns `eventId`/`drawId`/`participantId`
     * so callers can reference them before terminal verbs resolve.
     *
     *   const { eventId, drawIds } = engine.build.event({ eventName: 'U16 Singles' })
     *     .singles().gender('MALE').draw(32, { seedsCount: 8 }).entries(ids).create();
     *
     *   const request = engine.build.event(...).singles().draw(8).toRequest();
     *   socket.send('executionQueue', request);
     */
    build: Forge.BuildFacade;

    /**
     * Developer-JOY mutation preview — see `src/forge/dryRun.ts` (#3).
     *
     * Run the directives in a child provider scope on private copies of the loaded records.
     * Return the RFC 6902 patch, per-method results and notice payloads.
     * Subscribers are never notified. See `src/forge/dryRun.ts`.
     *
     *   const { wouldSucceed, patch, willEmitNotices } = engine.dryRun([
     *     { method: 'deleteDrawDefinitions', params: { drawIds: [drawId] } },
     *   ]);
     */
    dryRun<Custom extends string = never>(directives: QueueDirectives<Custom>): Forge.DryRunResult;

    /**
     * Developer-JOY pre-flight readiness check — see `src/forge/explain.ts` (#12).
     *
     * Project `dryRun` down to the four signals UI gating wants:
     *   `{ wouldSucceed, reason?, willEmitTopics, touchesPaths }`.
     * Plus `detail` carrying the full dryRun result for callers that
     * need the patch.
     *
     *   const { wouldSucceed, reason } = engine.explain('deleteDrawDefinitions', { drawIds: [drawId] });
     */
    explain(method: string, params?: Record<string, unknown>): Forge.ExplainResult;
  };
