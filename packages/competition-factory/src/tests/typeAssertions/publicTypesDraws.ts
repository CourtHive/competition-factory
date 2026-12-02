/** Compiler assertions for the 8.0.0 draw, matchUp, scoring and tie-format surface that was `any`; imported by nothing. */
import type { PositioningReportEntry } from '@Mutate/drawDefinitions/automatedPositioning';
import type { TieFormatModification } from '@Mutate/tieFormat/modifyCollectionDefinition';
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';
import type { PredictiveAccuracy } from '@Query/matchUps/getPredictiveAccuracy';
import type { GeneratedOutcome } from '@Generators/simulation/generateOutcome';
import type { DraftState, MatchUp, TallyResult } from '@Types/tournamentTypes';
import type { CompetitiveBands } from '@Query/matchUps/getMatchUpsStats';
import type { StructureReport } from '@Query/structure/structureReport';
import type { DrawsAnalysis } from '@Query/tournaments/analyzeDraws';
import type { Inconsistency } from '@Query/integrity/inconsistency';
import type { GroupInfo } from '@Types/factoryTypes';

type IsAny<T> = 0 extends 1 & T ? true : false;
type Assert<T extends true> = T;
type ExpectFalse<T extends false> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Method<M extends keyof FactoryEngineTyped> = FactoryEngineTyped[M] extends (...args: never[]) => unknown
  ? FactoryEngineTyped[M]
  : never;
type Params<M extends keyof FactoryEngineTyped> = NonNullable<Parameters<Method<M>>[0]>;
type Result<M extends keyof FactoryEngineTyped> = ReturnType<Method<M>>;
type Key<M extends keyof FactoryEngineTyped, K extends string> =
  Result<M> extends infer R ? (R extends { [P in K]?: infer V } ? NonNullable<V> : never) : never;

export type PublicTypesDraws = [
  // request parameters that were untyped (`Partial<any>`)
  ExpectFalse<IsAny<Params<'swapDrawPositionAssignments'>['drawPositions']>>,
  ExpectFalse<IsAny<Params<'removeDrawPositionAssignment'>['replaceWithBye']>>,
  ExpectFalse<IsAny<Params<'abandonTournamentMatchUps'>['eventIds']>>,
  ExpectFalse<IsAny<Params<'bulkMatchUpStatusUpdate'>['outcomes']>>,
  ExpectFalse<IsAny<Params<'generateOutcome'>['matchUpStatusProfile']>>,
  ExpectFalse<IsAny<Params<'analyzeMatchUp'>['matchUp']>>,
  ExpectFalse<IsAny<Params<'setDelegatedOutcome'>['outcome']>>,
  Assert<Equal<Params<'allDrawMatchUps'>['context'], Record<string, unknown> | undefined>>,
  // results that were `any`
  Assert<Equal<Key<'allDrawMatchUps', 'groupInfo'>, GroupInfo>>,
  Assert<Equal<Key<'generateOutcome', 'outcome'>, GeneratedOutcome>>,
  Assert<Equal<Key<'addCollectionDefinition', 'addedMatchUps'>, MatchUp[]>>,
  Assert<Equal<Key<'modifyCollectionDefinition', 'modifications'>, TieFormatModification[]>>,
  Assert<Equal<Key<'getDraftState', 'draftState'>, DraftState>>,
  Assert<Equal<Key<'tallyParticipantResults', 'participantResults'>, { [participantId: string]: TallyResult }>>,
  Assert<Equal<Key<'getStructureReports', 'structureReports'>, (StructureReport | undefined)[]>>,
  ExpectFalse<IsAny<Key<'compareTieFormats', 'descendantDifferences'>>>,
  ExpectFalse<IsAny<Key<'matchUpActions', 'validActions'>[number]>>,
  ExpectFalse<IsAny<Key<'reverseScore', 'reversedScore'>>>,
  // the rest of the draws surface
  Assert<Equal<Key<'analyzeDraws', 'drawsAnalysis'>, DrawsAnalysis>>,
  Assert<Equal<Key<'automatedPositioning', 'positioningReport'>, PositioningReportEntry[]>>,
  Assert<Equal<Key<'automatedPlayoffPositioning', 'positioningReports'>, PositioningReportEntry[][]>>,
  Assert<Equal<Key<'getPredictiveAccuracy', 'accuracy'>, PredictiveAccuracy>>,
  Assert<Equal<Key<'getMatchUpsStats', 'competitiveBands'>, CompetitiveBands>>,
  Assert<Equal<Key<'getDrawInconsistencies', 'inconsistencies'>, Inconsistency[]>>,
  ExpectFalse<IsAny<Key<'generateDrawMaticRound', 'deltaCandidate'>>>,
  ExpectFalse<IsAny<Key<'generateAndPopulatePlayoffStructures', 'matchUpModifications'>[number]>>,
  ExpectFalse<IsAny<Key<'generateSeedingScaleItems', 'scaleItemsWithParticipantIds'>[number]['scaleItems'][number]>>,
  ExpectFalse<IsAny<Params<'completeDrawMatchUps'>['completionGoal']>>,
  ExpectFalse<IsAny<Params<'addAdHocMatchUps'>['drawDefinition']>>,
  ExpectFalse<IsAny<Params<'refreshEventDrawOrder'>['event']>>,
  ExpectFalse<IsAny<Inconsistency[string]>>,
];
