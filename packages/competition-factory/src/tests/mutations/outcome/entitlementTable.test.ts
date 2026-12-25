import { resolveReceiver, type Claim, type Resolution } from '@Mutate/matchUps/outcome/plan/placementClaims';
import { expect, it } from 'vitest';

// constants and types
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

// A and B denote the left and right participants. Produced exits have no player
// (a double exit produced them). A BYE forwards an exit without awarding the BYE.
const claims = (participantId: string): Claim[] => [
  { kind: 'open' },
  { kind: 'entrant', participantId },
  { kind: 'bye' },
  { kind: 'qualifier' },
  { kind: 'exit', status: WALKOVER, participantId },
  { kind: 'exit', status: DEFAULTED, participantId },
  { kind: 'exit', status: WALKOVER },
  { kind: 'exit', status: DEFAULTED },
];
const table = [
  // open, player, BYE, qualifier, walkover, default, produced walkover, produced default
  'O O B O W D W D',
  'O O BA O WA DA WA DA',
  'B BB B B BB BB BB BB',
  'O O B O W D W D',
  'W WB BA W WW WW WW WW',
  'D DB BA D WW DD WW DD',
  'W WB BA W WW WW WW WW',
  'D DB BA D WW DD WW DD',
];
const statuses: Record<string, MatchUpStatusUnion> = {
  O: TO_BE_PLAYED,
  B: BYE,
  W: WALKOVER,
  D: DEFAULTED,
  WW: DOUBLE_WALKOVER,
  DD: DOUBLE_DEFAULT,
};
const states: Parameters<typeof resolveReceiver>[2][] = [
  {},
  { matchUpStatus: TO_BE_PLAYED },
  { matchUpStatus: BYE },
  { matchUpStatus: COMPLETED, winningSide: 1 },
  { matchUpStatus: TO_BE_PLAYED, scoreHasValue: true },
  ...([WALKOVER, DEFAULTED] as const).flatMap((matchUpStatus) => [
    { matchUpStatus },
    { matchUpStatus, winningSide: 1 },
    { matchUpStatus, winningSide: 2 },
  ]),
];
type Policy = Parameters<typeof resolveReceiver>[3];
const bye: Claim = { kind: 'bye' };

function expected(code: string, pair: Claim[], policy: Policy): Resolution {
  if (code === 'WW' || code === 'DD') {
    const onward: Claim = { kind: 'exit', status: code === 'DD' ? DEFAULTED : WALKOVER };
    return { status: statuses[code], onward, loser: policy.doubleExitPropagateBye ? bye : onward };
  }
  const status = statuses[code[0]];
  if (code === 'O') return { status };
  const onward = code[1] && pair[code[1] === 'A' ? 0 : 1];
  if (status === BYE) return { status, loser: bye, ...(onward && { onward }) };
  const exit = pair.find((c) => c.kind === 'exit')!;
  if (!onward) return { status, ...(!exit.participantId && { loser: bye }) };
  let loser: Claim = bye;
  if (exit.participantId)
    loser = policy.propagateExitStatus ? exit : { kind: 'entrant', participantId: exit.participantId };
  return { status, winner: code[1] === 'A' ? 1 : 2, onward, loser };
}

function compatible(out: Resolution, pair: Claim[], stored: (typeof states)[number]) {
  if (!stored.matchUpStatus || stored.scoreHasValue) return undefined;
  const award = stored.winningSide;
  if (award && award !== out.winner) {
    if (pair[award - 1].kind === 'qualifier' && pair[2 - award].kind === 'exit' && stored.matchUpStatus === out.status)
      return { status: out.status, winner: award };
    return undefined;
  }
  if (out.status === BYE && out.onward?.kind === 'exit' && stored.matchUpStatus === out.onward.status) return out;
  const merging =
    pair.every((c) => c.kind === 'exit') && pair.some((c) => c.kind === 'exit' && c.status === stored.matchUpStatus);
  if (merging || stored.matchUpStatus === TO_BE_PLAYED || stored.matchUpStatus === out.status) return out;
  return undefined;
}

for (const propagateExitStatus of [true, false])
  for (const doubleExitPropagateBye of [true, false]) {
    const policy = { propagateExitStatus, doubleExitPropagateBye };
    it(`resolves both claims with carries ${propagateExitStatus} and loser BYEs ${doubleExitPropagateBye}`, () => {
      for (const [i, left] of claims('A').entries())
        for (const [j, right] of claims('B').entries()) {
          const pair = [left, right];
          const outcome = expected(table[i].split(' ')[j], pair, policy);
          for (const stored of states) {
            const context = JSON.stringify({ left, right, stored, policy });
            expect(resolveReceiver(left, right, stored, policy), context).toStrictEqual(
              compatible(outcome, pair, stored),
            );
            expect(JSON.stringify({ left, right, stored, policy })).toBe(context);
          }
        }
    });
  }

it('P8 keeps the standing entrant over a BYE and P9 cannot send one entrant twice', () => {
  const entrant: Claim = { kind: 'entrant', participantId: 'standing' };
  const stored = { matchUpStatus: BYE } as const;
  expect(resolveReceiver(entrant, bye, stored, {})?.onward).toBe(entrant);
  expect(resolveReceiver(bye, entrant, stored, {})?.onward).toBe(entrant);
  expect(resolveReceiver(entrant, entrant, { matchUpStatus: TO_BE_PLAYED }, {})).toBeUndefined();
});
