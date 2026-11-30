import type { AsyncEngineDirectMethod } from './asyncEngineDirectMethods';
import type { FactoryEngineMethod, ResultType } from '@Types/factoryTypes';
import type { MethodRemovedResult } from '@Global/state/methodRemoved';
import type { EngineSetup, FactoryEngineTyped, QueueDirectives } from './engineTypes';
import type { MethodSignatures } from './methodSignatures';

/** Always a Promise, even when a source signature currently returns any. */
export type AsyncEngineMethod<F> = F extends (...args: infer Args) => infer Result
  ? (...args: Args) => Promise<AsyncEngineResult<Awaited<Result>>>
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
  /** @deprecated Import `addFinishingRounds` from `tods-competition-factory/finishing-rounds`. Returns `METHOD_REMOVED`. */
  addFinishingRounds(...removed: unknown[]): MethodRemovedResult;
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
  remapDrawDefinitionMatchUpIds(...removed: unknown[]): MethodRemovedResult;
  /** @deprecated Removed in 8.0.0. Returns `METHOD_REMOVED`. */
  validateCollectionDefinition(...removed: unknown[]): MethodRemovedResult;
}

type GovernorNames = Exclude<FactoryEngineMethod, AsyncEngineDirectMethod | 'execute' | 'executionQueue'>;
type TypedGovernorNames = Extract<GovernorNames, keyof MethodSignatures>;

/**
 * Public async surface. Governor methods and dispatch return Promises; direct
 * setup methods retain their actual synchronous contract. No string index or
 * bare-any fallback can hide a missing await. Unresolved results are unknown.
 */
export type AsyncFactoryEngine = AsyncEngineSetup & {
  [Name in TypedGovernorNames]: AsyncEngineMethod<MethodSignatures[Name]>;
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
