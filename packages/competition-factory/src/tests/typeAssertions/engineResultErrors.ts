/** Compiler assertions for the 8.0.0 result errors that were `any`; imported by nothing. */
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';
import type { ErrorType } from '@Constants/errorConditionConstants';
import type { DryRunResult } from '@Forge/dryRun';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Result<M extends keyof FactoryEngineTyped> = FactoryEngineTyped[M] extends (...args: never[]) => infer R
  ? R
  : never;
type ErrorOf<M extends keyof FactoryEngineTyped> = NonNullable<Extract<Result<M>, { error?: unknown }>['error']>;

// 8.0.0: the officiating, sanctioning, scenario, presence and report results refuse with an ErrorType
export type EngineResultErrors = [
  Assert<Equal<ErrorOf<'addCertification'>, ErrorType>>,
  Assert<Equal<ErrorOf<'getOfficialEligibility'>, ErrorType>>,
  Assert<Equal<ErrorOf<'createSanctioningRecord'>, ErrorType>>,
  Assert<Equal<ErrorOf<'getScheduleScenarios'>, ErrorType>>,
  Assert<Equal<ErrorOf<'getParticipantPresenceHistory'>, ErrorType>>,
  Assert<Equal<ErrorOf<'getAvailableReports'>, ErrorType>>,
  // the time-based report wrappers still refuse an empty record with a bare string (recorded; runtime unchanged)
  Assert<Equal<ErrorOf<'generateReport'>, ErrorType | string>>,
  Assert<Equal<NonNullable<DryRunResult['error']>, ErrorType>>,
];
