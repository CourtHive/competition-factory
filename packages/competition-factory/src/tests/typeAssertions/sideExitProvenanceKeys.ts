import type { MatchUp } from '@Types/tournamentTypes';

type ReceiptKey = keyof NonNullable<MatchUp['sideExitProvenance']>;
type Expect<T extends true> = T;

export type SideExitProvenanceKeyAssertions = [
  Expect<1 | 2 extends ReceiptKey ? true : false>,
  Expect<'["winner","draw","feeder"]' extends ReceiptKey ? true : false>,
  Expect<[ReceiptKey] extends [string | number] ? true : false>,
  Expect<[ReceiptKey] extends [number] ? false : true>,
];
