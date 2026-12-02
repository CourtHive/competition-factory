/** Compiler assertions for the last 8.0.0 engine requests that were open; imported by nothing. */
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type IsAny<T> = 0 extends 1 & T ? true : false;
type Params<M extends keyof FactoryEngineTyped> = NonNullable<
  FactoryEngineTyped[M] extends (params?: infer P, ...rest: never[]) => unknown ? P : never
>;

export type PublicTypesRequests = [
  // generateOutcomeFromScoreString no longer takes Partial<any>: its keys are declared
  Assert<Equal<Params<'generateOutcomeFromScoreString'>['matchUpStatus'], MatchUpStatusUnion | undefined>>,
  Assert<Equal<Params<'generateOutcomeFromScoreString'>['scoreString'], string | undefined>>,
  // the event display settings hold unknown values beside the declared draws
  Assert<Equal<IsAny<Params<'setEventDisplay'>['displaySettings']>, false>>,
];

/** Uncalled: an undeclared key is refused. */
export function publicTypesRequestsCompileChecks(engine: FactoryEngineTyped) {
  // @ts-expect-error `score` is not a key generateOutcomeFromScoreString reads
  engine.generateOutcomeFromScoreString({ scoreString: '6-1', score: undefined });
}
