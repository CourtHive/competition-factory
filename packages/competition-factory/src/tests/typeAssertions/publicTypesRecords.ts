/** Compiler assertions for the 8.0.0 record, participant, event and dev-mount types; imported by nothing. */
import type { CreateTournamentRecordResult } from '@Generators/tournamentRecords/createTournamentRecord';
import type { ReportCell, ReportContext, ReportParameters, ReportResult } from '@Types/reportTypes';
import type { DerivedDrawInfo, DerivedEventInfo } from '@Query/participants/getParticipantEntries';
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';
import type { Participant, TimeItem, Tournament } from '@Types/tournamentTypes';
import type { ComplianceItem, ProposalChange } from '@Types/sanctioningTypes';
import type { ConflictEvaluationInputs } from '@Types/officiatingTypes';
import type { ErrorType } from '@Constants/errorConditionConstants';
import type { ScaleType } from '@Query/participant/getScaleValues';
import type { DevContextType } from '@Global/state/globalState';
import type { RankingListAward } from '@Types/rankingTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type {
  BuildFromSourcesResult,
  buildTournamentRecord,
} from '@Assemblies/generators/ingestion/buildFromSources/buildFromSources';
import type {
  AddressProps,
  MappedParticipant,
  ParticipantsProfile,
  PersonData,
  PolicyDefinitions,
  ScaledEntry,
  LineUp,
  ScaleItem,
} from '@Types/factoryTypes';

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

// 8.0.0: the record model types that reached `any` are typed
export type RecordModelTypes = [
  Assert<Equal<IsAny<NonNullable<PersonData['sex']>>, false>>,
  Assert<Equal<NonNullable<ParticipantsProfile['personData']>, PersonData[]>>,
  Assert<Equal<AddressProps['cities'], string[] | undefined>>,
  Assert<Equal<MappedParticipant['pairIdMap'], { [participantId: string]: string }>>,
  Assert<Equal<IsAny<Extract<MappedParticipant['draws'], unknown[]>[number]>, false>>,
  Assert<Equal<ComplianceItem['value'], unknown>>,
  Assert<Equal<ProposalChange['proposedValue'], unknown>>,
  Assert<Equal<ConflictEvaluationInputs['policyDefinitions'], PolicyDefinitions | undefined>>,
  Assert<Equal<ReportContext['tournamentRecord'], Tournament>>,
  Assert<Equal<ReportResult['rows'][number][string], ReportCell>>,
  Assert<Equal<ReportResult['parameters'], ReportParameters | undefined>>,
  Assert<Equal<IsAny<RankingListAward['points']>, false>>,
  Assert<Equal<RankingListAward[string], unknown>>,
  Assert<Equal<IsAny<ScaleType['scaleValue']>, false>>,
];

// 8.0.0: results whose keys were `any`
export type RecordResultKeys = [
  Assert<Equal<IsAny<NonNullable<Result<'addEvent'>['info']>>, false>>,
  Assert<Equal<IsAny<NonNullable<Result<'createGroupParticipant'>['info']>>, false>>,
  Assert<Equal<NonNullable<Result<'getTimeItem'>['previousItems']>, TimeItem[]>>,
  Assert<Equal<NonNullable<Result<'copyTournamentRecord'>['tournamentRecord']>, Tournament>>,
  Assert<
    Equal<
      NonNullable<
        Extract<Result<'createTeamsFromParticipantAttributes'>, { newParticipants: unknown }>['newParticipants']
      >,
      Participant[]
    >
  >,
  Assert<Equal<IsAny<NonNullable<Result<'findPolicy'>['policy']>>, false>>,
  Assert<Equal<IsAny<Result<'findParticipant'>['stack']>, false>>,
];

// 8.0.0: more results, and the ingestion builders, that reached `any`
export type RecordResultKeysMore = [
  Assert<Equal<NonNullable<Result<'getPairedParticipant'>['duplicatedPairParticipants']>, Participant[]>>,
  Assert<Equal<IsAny<Result<'getTournamentCalendarEntry'>['tournament']>, false>>,
  Assert<Equal<NonNullable<Result<'getScaledEntries'>['scaledEntries']>, ScaledEntry[]>>,
  Assert<Equal<NonNullable<Params<'attachGeneratedLineUps'>['lineUps']>, Record<string, LineUp>>>,
  Assert<Equal<NonNullable<Result<'generateDrawMaticRound'>['ratingChanges']>, Record<string, ScaleItem>>>,
  Assert<
    Equal<
      NonNullable<NonNullable<Result<'drawMatic'>['roundResults']>[number]['ratingChanges']>,
      Record<string, ScaleItem>
    >
  >,
  Assert<Equal<IsAny<NonNullable<Result<'generateLineUps'>['participantsToAdd']>[number]>, false>>,
  Assert<Equal<IsAny<NonNullable<Result<'getTournamentCompleteness'>['completeness']>['byEvent'][number]>, false>>,
  Assert<
    Equal<
      IsAny<Extract<Result<'getEventProperties'>, { hasSeededParticipants: unknown }>['hasSeededParticipants']>,
      false
    >
  >,
  Assert<Equal<IsAny<Extract<Result<'generateStatCrew'>, { games: unknown }>['games'][number]['json']>, false>>,
  Assert<Equal<NonNullable<Params<'getEvent'>['context']>, Record<string, unknown>>>,
  Assert<Equal<ReturnType<typeof buildTournamentRecord>, Partial<Tournament>>>,
  Assert<Equal<BuildFromSourcesResult['record'], Partial<Tournament>>>,
];
