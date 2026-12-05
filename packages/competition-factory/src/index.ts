export { factoryVersion as version } from './functions/global/factoryVersion';

// GOVERNORS ------------------------------------------------------------
export * as governors from './assemblies/governors';
export * from './assemblies/governors';

// TOOLS ----------------------------------------------------------------
export * as tools from './assemblies/tools';

// GLOBAL STATE ---------------------------------------------------------
export * as globalState from './global/state/globalState';
export { policyRegistry } from './global/policyRegistry';
export { policyComposer } from './global/policyComposer';
export type { PolicyComposer } from './global/policyComposer';

// ERRORS - rich, typed error hierarchy ---------------------------------
// Class-based errors carrying code + cause + suggestions + path + context.
// Backwards-compatible with the legacy `{ error: { code, message } }`
// envelope via `FactoryError.toJSON()`; pairs with the upcoming `unwrap()`
// helper which throws subclasses by `error.code`.
export * as errors from './errors';
export {
  FactoryError,
  EventNotFoundError,
  InvalidDateError,
  InvalidValuesError,
  MatchUpNotFoundError,
  MissingDrawDefinitionError,
  MissingEventError,
  MissingOfficialRecordError,
  MissingSanctioningRecordError,
  MissingTournamentRecordError,
  MissingTournamentRecordsError,
  MissingValueError,
  ParticipantNotFoundError,
  StructureNotFoundError,
  constructFactoryError,
  registerSuggestions,
} from './errors';
export type { FactoryErrorOptions } from './errors';

export { forge, unwrap, unwrapOr, generatePatch, dryRun, explain, registerPreviewMethod } from './forge';
export type {
  Unwrap,
  JsonPatch,
  JsonPatchOp,
  DryRunResult,
  EmittedNotice,
  ExplainResult,
  PrivatePreviewEngine,
  PreviewImplementation,
  PreviewParams,
} from './forge';
export type {
  BuildFacade,
  BuildResult,
  DrawOpts,
  EngineInspection,
  EngineInspectionCounts,
  EntriesOpts,
  EventBus,
  EventHandler,
  EventPredicate,
  EventSeed,
  GenderInput,
  ParticipantBuildResult,
  PersonInput,
  QueryFacade,
  Topic,
  TopicPayloadMap,
  Unsubscribe,
} from './forge';

// ENGINES - For cusomization --------------------------------------------
export { asyncEngine } from './assemblies/engines/async/public';
export { syncEngine } from './assemblies/engines/sync';
export { askEngine } from './assemblies/engines/ask';

export { matchUpEngine } from './assemblies/engines/matchUp';
export { mocksEngine } from './assemblies/engines/mock';

// ENGINES - Standalone class engines -----------------------------------
export { AvailabilityEngine } from './assemblies/engines/availability';
// The engine-side block vocabulary. Consumers can write `Booking.bookingType`
// (see BookingTypeEnum), so they need to be able to see what it resolves to —
// BLOCK_TYPES is the superset that also carries derived and legacy states.
export { BLOCK_TYPES } from './assemblies/governors/availabilityGovernor/types';
export * as availability from './assemblies/engines/availability';

// ENGINES - Scale engine -----------------------------------------------
export { scaleEngine } from './assemblies/engines/scale';

// ENGINES - Sanctioning engine -----------------------------------------
export { sanctioningEngine } from './assemblies/engines/sanctioning';

// ENGINES - Officiating engine -----------------------------------------
export { officiatingEngine } from './assemblies/engines/officiating';

// ENGINES - For backwards compatibility ---------------------------------
// Typed defaults — see `assemblies/engines/sync/assembled.ts` for the rationale.
export { competitionEngine, tournamentEngine } from './assemblies/engines/sync/assembled';
// Async variants — same governor surface as competitionEngine /
// tournamentEngine, but built atop `asyncEngine()` so each consumer
// gets per-request state isolation via Node's async_hooks. Use these
// where a sync singleton would risk cross-request contamination —
// e.g. CFS executionQueue helpers that need findMatchUp on a record
// fetched under a per-tournament lock. The bare `asyncEngine()`
// factory remains exported for callers that want to assemble a
// custom governor set themselves.
export { competitionEngineAsync, tournamentEngineAsync } from './assemblies/engines/async/public';

// FIXTURES --------------------------------------------------------------
export { fixtures } from './fixtures';
// build-time content hashes of the policies the engine falls back to; see `getDefaultsDrift`
export { defaultsHash, defaultsHashes } from './fixtures/policies/defaultsHash';
export type { DisciplineProfile } from './fixtures/disciplines/disciplineProfiles';

// PURE STATS — usable without an engine instance.
export { rebuildDrawDefinition, type DrawRebuildResult } from './forge/rebuildDrawDefinition';
export { detectLegacyShape, type LegacyShapeCounts } from './query/tournaments/detectLegacyShape';
export { computeRatingDistributionStats } from './query/formatWizard/distributionStats';

// SCALE VALUES — the single implementation of "turn a scaleValue into a number".
// Exported because consumers were each writing their own and disagreeing: real
// records store ratings as strings ('12.48'), carry '' for an unrated player,
// and legitimately carry 0 on scales whose range includes it. Getting any of
// those three wrong is silent and produces a fabricated or missing rating.
export { resolveScaleValueNumber, hasScaleValueNumber } from './query/scales/resolveScaleValue';

// READ MODEL — the TODS→SQL-rows builder toolkit (single source for cast() +
// the CFS incremental producer). See query/readModel/index.ts.
export * as readModel from './query/readModel';

// PURE — availability → personRequests translation (usable without an engine instance).
// Maps a person's declared per-day availability to whole-day DO_NOT_SCHEDULE
// personRequests for a tournament's scheduled dates. See declarations tier.
export { translateAvailabilityToPersonRequests } from './mutate/matchUps/schedule/scheduleMatchUps/personRequests/translateAvailabilityToPersonRequests';

// CONSTANTS -------------------------------------------------------------
export * as factoryConstants from './constants';
export * from './constants';

// TYPES -----------------------------------------------------------------
export type * from './types';
export type * from './assemblies/engines/types/asyncEngineTypes';
export type * from './assemblies/engines/types/engineTypes';
export type { MethodSignatures } from './assemblies/engines/types/methodSignatures';

// Enums are value-exported (runtime) IN ADDITION to the type-only `./types` surface
// above, so consumers can reference members at runtime (e.g. `MatchUpStatusEnum.COMPLETED`),
// not just type against them. These named exports override the type-only star re-export
// for the same names.
//
// GENERATED, not hand-maintained. The hand-maintained version drifted and shipped 16
// enums that were present in the .d.ts as values but `undefined` at runtime — code that
// compiled clean and then threw. See scripts/generateEnumExports.mjs; the drift guard
// `check:enum-exports` runs in prebuild and verify:generated.
export * from './types/enumExports';

// Statistics types (top-level convenience re-exports)
export type { StatObject, MatchStatistics, StatCounters, StatisticsOptions } from './scoring/statistics/types';

// Episode + points-to types (top-level convenience re-exports).
//
// These were reachable only through the `scoreGovernor` namespace, which a consumer cannot use in a
// named type import — so `import type { EpisodeNeeded } from 'competition-factory'` failed while
// `StatObject` (re-exported above) succeeded. scoringVisualizations redeclared the Episode shape
// locally for exactly that reason, and the copy drifted: it has no `pointsToMatch`.
//
// `episode.needed` is what a points-to visualization renders, so the type it renders against has to
// be importable.
export type { Episode, EpisodeGame, EpisodeNeeded, EpisodePoint, EpisodeSet } from './types/scoring/types';
export type { PointsToDecoration } from '@Scoring/v1/pointsToCalculator';
// The payloads of `getMatchUpReadiness` and `getParticipantRest` / `getParticipantsRest`, named so a consumer rendering
// them can type against the factory instead of redeclaring the shapes (TMX carried its own copies).
export type {
  ReadinessFinding,
  ReadinessKind,
  ReadinessResult,
  ReadinessSeverity,
  ReadinessSkipReason,
} from './query/matchUps/scheduling/getMatchUpReadiness';
export type {
  ParticipantsRestRequest,
  RestDailyLoad,
  RestResult,
  RestRow,
  RestSkipReason,
  RestSourceKind,
  RestStatus,
} from './query/matchUps/scheduling/getParticipantRest';
// The results of `tools.getMutationFootprint` and `tools.getQueryFootprint`, named so a storage layer can type the
// load plan it receives; and the refusal a removed method or option answers with.
export type { FootprintCall, RecordFootprint } from './query/footprint/collectFootprints';
export type { MutationFootprint } from './query/footprint/getMutationFootprint';
export type { QueryFootprint } from './query/footprint/getQueryFootprint';
export type { MethodRemovedResult } from './global/state/methodRemoved';
export type { FootprintShard } from './types/footprintTypes';
export { toStatObjects } from './scoring/statistics/toStatObjects';
export { calculateMatchStatistics } from './scoring/statistics/standalone';

export { normalizeTeamPresentation, normalizeTeamPalette } from './validators/teamColors';
