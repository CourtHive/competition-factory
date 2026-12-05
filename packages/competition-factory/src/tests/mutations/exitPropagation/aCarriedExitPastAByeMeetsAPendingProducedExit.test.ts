import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { setSubscriptions } from '@Global/state/globalState';

import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A loser carrying an exit past a BYE converges with a PENDING produced exit standing on the side nobody has
 * reached, and the differential reads that exit from the side's provenance by NUMBER.
 *
 * The early-exit census arm (`exitBeforeArrivalCensus`), COMPASS 32/27 seed 9700103, shrunk from 30 steps to 7.
 * `West|2|1` and `West|2|2` both lose by default, but each default is recorded (or carried in) while the opponent's
 * seat is still empty, so each waits pending and its carrier stays put. `ARRIVALS` brings those opponents in
 * (`West|1|2`'s winner and `East|1|6`'s loser past `West|1|3`'s BYE); each wins, and the two carriers go on into
 * `Southwest|1|1`, which converges to a DOUBLE_DEFAULT. The DEFAULTED it produces stands pending on side 1 of
 * `Southwest|2|1` (no winningSide while side 2 is unreached).
 *
 * Then a WALKOVER is recorded at `West|2|4` before its second opponent arrives: the participant there loses it, but
 * the walkover waits pending until `West|1|7`'s winner arrives (`OPPONENT`). That arrival wins it, and the loser
 * carries the WALKOVER into `Southwest|1|2`, passes the BYE (RULE 1) and reaches `Southwest|2|1`. A walkover meeting
 * a default converges to a DOUBLE_WALKOVER (exit-propagation.md, "any other combination, including a default meeting
 * a walkover"), and nobody wins it. v1 writes exactly that.
 *
 * The differential diverged instead (reported by factory-e2, 2026-10-04): it found the side opposite the arrival
 * through the in-context `sides`, and a side nobody has reached hydrates as `{}` with no `sideNumber`, so it saw
 * no standing exit and expected a WALKOVER won by side 1, the empty side. The produced exit holds no drawPosition
 * there; only `sideExitProvenance[1]` says it stands.
 */
const drawId = 'carried-past-bye-meets-pending';
const key = (m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}`;
const find = (k: string) => getDrawMatchUps(drawId).find((m: any) => key(m) === k);

const STEPS: [string, any][] = [
  ['East|1|10', { matchUpStatus: DEFAULTED, winningSide: 2 }],
  ['East|1|9', { matchUpStatus: DEFAULTED, winningSide: 2 }],
  ['East|1|8', { matchUpStatus: DEFAULTED, winningSide: 2 }],
  ['East|1|2', { winningSide: 1 }],
  ['East|1|15', { winningSide: 2 }],
  ['West|2|1', { matchUpStatus: DEFAULTED, winningSide: 2 }],
];
const ARRIVALS: [string, any][] = [
  ['East|1|3', { winningSide: 1 }],
  ['East|1|4', { winningSide: 1 }],
  ['West|1|2', { winningSide: 1 }],
  ['East|1|6', { winningSide: 1 }],
];
const OPPONENT: [string, any][] = [
  ['East|1|13', { winningSide: 1 }],
  ['East|1|14', { winningSide: 1 }],
  ['West|1|7', { winningSide: 1 }],
];

it(': a walkover carried past a BYE converges with a pending produced default on the unreached side', () => {
  setSubscriptions({});
  const config = { participantsCount: 27, propagateExitStatus: true, drawSize: 32, drawType: COMPASS, seed: 9700103 };
  expect(prepareDraw(config as any, drawId)).toEqual(true);

  const play = ([k, outcome]: [string, any]) => {
    const result: any = tournamentEngine.setMatchUpStatus({
      matchUpId: find(k).matchUpId,
      propagateExitStatus: true,
      outcome,
      drawId,
    });
    expect(result.error, k).toBeUndefined();
  };
  STEPS.forEach(play);

  // pending: both West defaults wait for an opponent, so nothing has reached Southwest|1|1
  for (const k of ['West|2|1', 'West|2|2']) {
    expect(find(k).matchUpStatus, k).toEqual(DEFAULTED);
    expect(find(k).winningSide, k).toBeUndefined();
  }
  expect(find('Southwest|1|1').matchUpStatus).toEqual(TO_BE_PLAYED);

  // the opponents arrive and win, and the two carriers converge in Southwest|1|1
  ARRIVALS.forEach(play);
  for (const k of ['West|2|1', 'West|2|2']) expect(find(k).winningSide, k).toBeDefined();

  // CONTROL: the pending produced default stands on side 1, which holds no drawPosition and hydrates empty
  const pending = find('Southwest|2|1');
  expect(find('Southwest|1|1').matchUpStatus).toEqual(DOUBLE_DEFAULT);
  expect(pending.matchUpStatus).toEqual(DEFAULTED);
  expect(pending.winningSide).toBeUndefined();
  expect(pending.sideExitProvenance?.[1]).toMatchObject({
    previousMatchUpStatus: DOUBLE_DEFAULT,
    matchUpStatus: DEFAULTED,
  });
  expect(pending.sides.find((side: any) => side.sideNumber === 1)).toBeUndefined();

  const recorded = find('West|2|4');
  const loser = recorded.sides.find((side: any) => side.participantId);
  expect(loser.sideNumber).toEqual(2);
  const result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    matchUpId: recorded.matchUpId,
    propagateExitStatus: true,
    drawId,
  });
  expect(result.error).toBeUndefined();

  // pending: nobody holds West|2|4's other seat, so the walkover waits and its loser stays there
  expect(find('West|2|4').matchUpStatus).toEqual(WALKOVER);
  expect(find('West|2|4').winningSide).toBeUndefined();
  expect(find('Southwest|1|2').sides.map((side: any) => side.participantId)).not.toContain(loser.participantId);
  expect(find('Southwest|2|1').matchUpStatus).toEqual(DEFAULTED);
  expect(find('Southwest|2|1').winningSide).toBeUndefined();

  // resolved: West|1|7's winner arrives and wins the walkover, and its loser carries it past the BYE
  OPPONENT.forEach(play);
  expect(find('West|2|4').winningSide).toEqual(1);
  expect(find('Southwest|1|2').sides.map((side: any) => side.participantId)).toContain(loser.participantId);
  const onward = find('Southwest|2|1');
  expect(onward.matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(onward.winningSide).toBeUndefined();
  expect(onward.sides.find((side: any) => side.sideNumber === 2)?.participantId).toEqual(loser.participantId);
  expect(onward.sideExitProvenance?.[1]?.matchUpStatus).toEqual(DEFAULTED);
  expect(onward.sideExitProvenance?.[2]?.matchUpStatus).toEqual(WALKOVER);
  expect((tournamentEngine.getDrawInconsistencies({ drawId }) as any).inconsistencies ?? []).toEqual([]);
});
