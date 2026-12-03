/**
 * Compiler assertions that `ReturnType` of an overloaded public function names its real result; imported by nothing.
 *
 * `ReturnType` resolves against the LAST overload, so an overload for a removed option, or for a degenerate argument,
 * placed last becomes the type every consumer gets when they name the result. Call-site resolution is asserted too,
 * so reordering the overloads cannot quietly change what a call returns.
 */
import * as tools from '@Assemblies/tools';

// constants and types
import type { MutationFootprint } from '@Query/footprint/getMutationFootprint';
import type { RecordFootprint } from '@Query/footprint/collectFootprints';
import type { QueryFootprint } from '@Query/footprint/getQueryFootprint';
import type { MethodRemovedResult } from '@Global/state/methodRemoved';
import type { FilteredAttributes } from '@Tools/attributeFilter';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

type Source = { a: string; b?: number };
const methods = [{ method: 'setMatchUpStatus', params: { drawId: 'D1', matchUpId: 'M1' } }];

export type OverloadReturnTypes = [
  Assert<Equal<ReturnType<typeof tools.getMutationFootprint>, MutationFootprint>>,
  Assert<Equal<ReturnType<typeof tools.getQueryFootprint>, QueryFootprint>>,
  Assert<Equal<MutationFootprint, RecordFootprint>>,
  Assert<Equal<ReturnType<typeof tools.getMutationFootprint>['drawIds'], string[]>>,
  // generic, so the unconstrained source leaves an unknown result, never the `undefined` of an empty call
  Assert<Equal<ReturnType<typeof tools.attributeFilter>, unknown>>,
];

/** Uncalled: tsc checks which overload each call selects. */
export function overloadCallSites(source: Source) {
  const footprint = tools.getMutationFootprint({ methods });
  const footprintAssertion: Assert<Equal<typeof footprint, MutationFootprint>> = true;
  // the runtime reads an undefined option as absent
  const absent = tools.getMutationFootprint({ methods, outcomePipeline: undefined });
  const absentAssertion: Assert<Equal<typeof absent, MutationFootprint>> = true;
  const removed = tools.getMutationFootprint({ methods, outcomePipeline: 'v2' });
  const removedAssertion: Assert<Equal<typeof removed, MethodRemovedResult>> = true;
  const removedNull = tools.getMutationFootprint({ methods, outcomePipeline: null });
  const removedNullAssertion: Assert<Equal<typeof removedNull, MethodRemovedResult>> = true;
  // @ts-expect-error a refusal carries no footprint
  const refusedShards = removed.shards;

  const filtered = tools.attributeFilter({ source, template: { a: true } });
  const filteredAssertion: Assert<Equal<typeof filtered, FilteredAttributes<Source>>> = true;
  const fromNull = tools.attributeFilter(null);
  const fromNullAssertion: Assert<Equal<typeof fromNull, Record<string, never>>> = true;
  const empty = tools.attributeFilter();
  const emptyAssertion: Assert<Equal<typeof empty, undefined>> = true;

  return [
    [footprint, absent, removedNull, filtered, fromNull, empty],
    [footprintAssertion, absentAssertion, removedAssertion, removedNullAssertion],
    [filteredAssertion, fromNullAssertion, emptyAssertion],
    refusedShards,
  ];
}
