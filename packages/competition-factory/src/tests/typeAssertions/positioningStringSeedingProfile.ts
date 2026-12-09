/** Compiler assertions: a seeding profile is accepted as a bare positioning string wherever one is positioned from; imported by nothing. */
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';

type Assert<T extends true> = T;
type Method<M extends keyof FactoryEngineTyped> = FactoryEngineTyped[M] extends (...args: never[]) => unknown
  ? FactoryEngineTyped[M]
  : never;
type Params<M extends keyof FactoryEngineTyped> = NonNullable<Parameters<Method<M>>[0]>;
type AcceptsString<M extends keyof FactoryEngineTyped> = 'WATERFALL' extends Params<M>['seedingProfile' &
  keyof Params<M>]
  ? true
  : false;

export type PositioningStringSeedingProfile = [
  Assert<AcceptsString<'automatedPositioning'>>,
  Assert<AcceptsString<'automatedPlayoffPositioning'>>,
  Assert<AcceptsString<'assignSeedPositions'>>,
  Assert<AcceptsString<'addAdditionalSeed'>>,
];
