/** Compiler assertions: getEntriesAndSeedsCount (a public governor method) takes `stage` as optional, as it reads it; imported by nothing. */
import type { getEntriesAndSeedsCount } from '@Query/entries/getEntriesAndSeedsCount';

type Assert<T extends true> = T;
type Params = Parameters<typeof getEntriesAndSeedsCount>[0];
type StageIsOptional = object extends Pick<Params, 'stage'> ? true : false;

export type EntriesAndSeedsCountStage = [Assert<StageIsOptional>];
