/** Compiler assertions for the 8.0.0 record, participant, event and dev-mount types; imported by nothing. */
import type { CreateTournamentRecordResult } from '@Generators/tournamentRecords/createTournamentRecord';
import type { DerivedDrawInfo, DerivedEventInfo } from '@Query/participants/getParticipantEntries';
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';
import type { ErrorType } from '@Constants/errorConditionConstants';
import type { DevContextType } from '@Global/state/globalState';
import type { HydratedMatchUp } from '@Types/hydrated';

type Assert<T extends true> = T;
type IsAny<T> = 0 extends 1 & T ? true : false;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Method<M extends keyof FactoryEngineTyped> = FactoryEngineTyped[M] extends (...args: never[]) => unknown
  ? FactoryEngineTyped[M]
  : never;
type Params<M extends keyof FactoryEngineTyped> = NonNullable<Parameters<Method<M>>[0]>;
type Result<M extends keyof FactoryEngineTyped> = ReturnType<Method<M>>;
/** a key the params type does not declare is refused (an untyped source admitted every key) */
type Closed<M extends keyof FactoryEngineTyped> = string extends keyof Params<M> ? false : true;

// 8.0.0: request parameters that were untyped (`Partial<any>`) are declared
export type RecordRequestParameters = [
  Assert<Closed<'abandonTournamentMatchUps'>>,
  Assert<Closed<'addDynamicRatings'>>,
  Assert<Closed<'addEventTimeItem'>>,
  Assert<Closed<'addTournamentTimeItem'>>,
  Assert<Closed<'addParticipantExtension'>>,
  Assert<Closed<'removeTournamentExtension'>>,
  Assert<Closed<'removeEventExtension'>>,
  Assert<Closed<'removeDrawDefinitionExtension'>>,
  Assert<Closed<'removeParticipantExtension'>>,
  Assert<Closed<'createTournamentRecord'>>,
  Assert<Closed<'deleteEvents'>>,
  Assert<Closed<'destroyPairEntries'>>,
  Assert<Closed<'modifyParticipant'>>,
  Assert<Closed<'modifyPenalty'>>,
  Assert<Closed<'removePenalty'>>,
  Assert<Closed<'setEventEndDate'>>,
  Assert<Closed<'generateEventWithDraw'>>,
  Assert<Closed<'generateParticipants'>>,
  Assert<Closed<'modifyTournamentRecord'>>,
  Assert<Closed<'getCompetitionParticipants'>>,
  Assert<Closed<'getTournamentPublishStatus'>>,
  Assert<Closed<'hydrateTournamentRecord'>>,
  Assert<Equal<Params<'deleteEvents'>['eventIds'], string[] | undefined>>,
];

// 8.0.0: the results these methods declared `any` are typed
export type RecordResults = [
  Assert<Equal<Result<'createTournamentRecord'>, CreateTournamentRecordResult>>,
  Assert<Equal<Extract<CreateTournamentRecordResult, { error: ErrorType }>['tournamentId'], undefined>>,
  Assert<Equal<Result<'getParticipants'>['derivedEventInfo'], DerivedEventInfo | undefined>>,
  Assert<Equal<Result<'getParticipants'>['derivedDrawInfo'], DerivedDrawInfo | undefined>>,
  Assert<Equal<Result<'getCompetitionParticipants'>['derivedDrawInfo'], DerivedDrawInfo | undefined>>,
  Assert<Equal<Result<'getParticipants'>['mappedMatchUps'], { [matchUpId: string]: HydratedMatchUp } | undefined>>,
  Assert<Equal<IsAny<Result<'inspect'>['devContext']>, false>>,
  Assert<Equal<Result<'inspect'>['devContext'], DevContextType>>,
  Assert<Equal<IsAny<Result<'dryRun'>['results'][number]>, false>>,
];
