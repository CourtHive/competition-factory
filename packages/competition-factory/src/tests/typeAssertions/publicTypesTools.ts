/** Compiler assertions for the 8.0.0 `tools` helpers and policy types that were `any` or open; imported by nothing. */
import type { AuditPolicy, ProfileBands, ScoringStagePolicies, DrawsPolicy } from '@Types/policyShapes';
import type { PolicySeedingProfile, RoundNamingPolicy, StructureSortConfig } from '@Types/factoryTypes';
import type { ComplianceItem, ProposalChange } from '@Types/sanctioningTypes';
import type { DrawTypeUnion, StageTypeUnion } from '@Types/tournamentTypes';
import type { FilteredAttributes } from '@Tools/attributeFilter';
import { attributeFilter } from '@Tools/attributeFilter';
import type { UndefinedToNull } from '@Tools/objects';
import { undefinedToNull } from '@Tools/objects';
import { flattenJSON } from '@Tools/json';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type IsAny<T> = 0 extends 1 & T ? true : false;

type Source = { a: string; b?: number; c: { d: string }[] };

export type PublicTypesTools = [
  // a template may remove any attribute, at any depth
  Assert<Equal<ReturnType<typeof attributeFilter<Source>>, FilteredAttributes<Source>>>,
  Assert<Equal<FilteredAttributes<Source>, { a?: string; b?: number; c?: { d?: string }[] }>>,
  Assert<Equal<ReturnType<typeof flattenJSON>, Record<string, unknown> | false>>,
  Assert<Equal<UndefinedToNull<{ a: string | undefined }>, { a: string | null }>>,
  Assert<Equal<ReturnType<typeof undefinedToNull<undefined>>, null>>,
  // the policy maps keyed by a closed vocabulary declare it
  Assert<Equal<keyof NonNullable<PolicySeedingProfile['drawTypes']>, DrawTypeUnion>>,
  Assert<Equal<keyof Exclude<NonNullable<DrawsPolicy['drawTypeCoercion']>, boolean>, DrawTypeUnion>>,
  Assert<Equal<keyof ScoringStagePolicies, StageTypeUnion>>,
  Assert<Equal<keyof NonNullable<RoundNamingPolicy['stageConstants']>, StageTypeUnion>>,
  Assert<Equal<keyof AuditPolicy, 'drawDeletions' | 'positionActions' | 'tieFormatModification' | 'policyName'>>,
  Assert<Equal<keyof ProfileBands, 'DECISIVE' | 'ROUTINE'>>,
  Assert<Equal<StructureSortConfig['mode'], 'finishingPositions' | 'aggregateEventStructures' | undefined>>,
  // opaque values are unknown, not any
  Assert<Equal<IsAny<ComplianceItem['value']>, false>>,
  Assert<Equal<ProposalChange['proposedValue'], unknown>>,
];
