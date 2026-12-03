import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw, replayFailure as replay } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { BYE, DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A CONVERGED LOSER SEAT IS THE SAME IN EVERY ORDER (census policy-off MONOTONIC_DECISION, COMPASS 32/31 under
 * `doubleExitPropagateBye: false`, seed 20551581, failing since run 15; shrunk from 30 steps to 15, the mechanism to 5).
 *
 * A carried exit waits PENDING in the matchUp it lands in (no winningSide) until the participant opposite arrives; the
 * arrival takes it and the carrier goes on over the loser link. So the West carriers here reach South only once
 * `East|1|10`, `East|1|12` and `East|1|14` are played, and the mechanism's schedule includes those arrivals.
 *
 * `South|1|3` converges two carriers (`East|1|9`'s default and `East|1|11`'s walkover) and sends its produced walkover
 * into `Southeast|1|2` side 1. `East|1|15` and `East|1|16` default into `West|1|8`, a double default whose produced
 * default comes down its loser link into `South|1|4` dp 8, where it meets `East|1|13`'s carrier: `South|1|4` is a double
 * walkover. Under the policy off a double exit's loser seat shows the exit it produced, never a BYE, so dp 4 of
 * `Southeast|1|2` holds the produced walkover and `Southeast|1|2` is a double walkover whichever of `East|1|13` and
 * `East|1|16` comes first. (Before the ruling the seat that already held a BYE was settled, and this file pinned
 * `Southeast|1|2` as a BYE in both orders.)
 *
 * The census schedule's probes also take `West|1|2` and `East|2|2` from a pending single exit to a convergence and back.
 * Clearing the probe must give the seat back the BYE the pending exit owes it, claimed by the double exit that produced it,
 * as forward play leaves it (`restoreProducedExitLoserBye`).
 */
type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 31, drawSize: 32, seed: 20551581 };
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

const DEFAULTED_1 = { matchUpStatus: DEFAULTED, winningSide: 1 };
const WALKOVER_1 = { matchUpStatus: WALKOVER, winningSide: 1 };
const WALKOVER_2 = { matchUpStatus: WALKOVER, winningSide: 2 };

const CENSUS_SCHEDULE = [
  at('East|1|12', { matchUpStatus: DOUBLE_WALKOVER }),
  at('East|1|10', DEFAULTED_1),
  at('East|1|9', DEFAULTED_1),
  at('East|1|11', WALKOVER_1),
  at('East|1|15', DEFAULTED_1),
  at('East|1|7', { winningSide: 2 }),
  at('East|1|12', { winningSide: 1 }),
  at('East|1|13', WALKOVER_1),
  at('East|1|3', { matchUpStatus: DOUBLE_WALKOVER }),
  at('East|1|5', WALKOVER_2),
  at('East|1|16', DEFAULTED_1),
  at('East|1|11', { winningSide: 1 }),
  at('East|1|2', { winningSide: 2 }),
  at('East|1|5', { winningSide: 1 }),
  at('East|1|8', { winningSide: 1 }),
];

// each carried exit waits, pending, in its West matchUp until the participant opposite arrives; the played wins
// (`East|1|10`, `East|1|12`, `East|1|14`) are those arrivals, which send the carriers on into South
const WON_1 = { winningSide: 1 };
const SOUTH_1_3_PRODUCED = [
  at('East|1|9', DEFAULTED_1),
  at('East|1|10', WON_1),
  at('East|1|11', WALKOVER_1),
  at('East|1|12', WON_1),
  at('East|1|15', DEFAULTED_1),
];
const CARRIER_PENDING = [...SOUTH_1_3_PRODUCED, at('East|1|13', WALKOVER_1)];
const CARRIER = [at('East|1|13', WALKOVER_1), at('East|1|14', WON_1)];
const CONVERGE_THEN_BYE = [...SOUTH_1_3_PRODUCED, ...CARRIER, at('East|1|16', DEFAULTED_1)];
const BYE_THEN_CARRIER = [...SOUTH_1_3_PRODUCED, at('East|1|16', DEFAULTED_1), ...CARRIER];

function drawAfter(steps: Step[], drawId: string) {
  setSubscriptions({});
  prepareDraw(CONFIG, drawId, POLICY_OFF);
  for (const step of steps) {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(step));
    const observed = observeMutation({
      propagateExitStatus: true,
      matchUpId: target.matchUpId,
      outcome: step.outcome,
      drawId,
    });
    expect(observed.thrown).toBeUndefined();
  }
  return Object.fromEntries(
    getDrawMatchUps(drawId).map((matchUp: any) => [
      coordinate(matchUp),
      {
        matchUpStatus: matchUp.matchUpStatus,
        winningSide: matchUp.winningSide,
        drawPositions: matchUp.drawPositions,
        occupants: (matchUp.sides ?? []).map((side: any) => side?.participantId ?? (side?.bye ? BYE : undefined)),
      },
    ]),
  );
}

it('the census schedule un-decides nothing', () => {
  setSubscriptions({});
  expect(replay(CONFIG, CENSUS_SCHEDULE, 'bye-held-loser-seat-census', POLICY_OFF)).toBeNull();
});

it('a carried walkover waits in West|1|7 until East|1|14 delivers the participant opposite it', () => {
  const pending = drawAfter(CARRIER_PENDING, 'bye-held-loser-seat-pending');
  expect(pending['West|1|7'].matchUpStatus).toEqual(WALKOVER);
  expect(pending['West|1|7'].winningSide).toBeUndefined();
  const [carrier] = pending['West|1|7'].occupants;
  expect(pending['South|1|4'].occupants).not.toContain(carrier);
  // South|1|3's produced walkover waits in Southeast|1|2, unawarded
  expect(pending['South|1|3'].matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(pending['Southeast|1|2'].matchUpStatus).toEqual(WALKOVER);
  expect(pending['Southeast|1|2'].winningSide).toBeUndefined();

  const arrived = drawAfter([...CARRIER_PENDING, at('East|1|14', WON_1)], 'bye-held-loser-seat-arrived');
  const arrival = arrived['West|1|7'].occupants[1];
  expect(arrival).toBeDefined();
  expect(arrived['West|1|7'].winningSide).toEqual(2);
  expect(arrived['West|2|4'].occupants).toContain(arrival);
  // the carrier goes on over the loser link, and its walkover waits again in South|1|4
  expect(arrived['South|1|4'].occupants).toContain(carrier);
  expect(arrived['South|1|4'].matchUpStatus).toEqual(WALKOVER);
  expect(arrived['South|1|4'].winningSide).toBeUndefined();
});

it('a converged loser seat shows the exit its convergence produced, so the matchUp it feeds converges', () => {
  const draw = drawAfter(CONVERGE_THEN_BYE, 'bye-held-loser-seat-converged');
  expect(draw['South|1|4'].matchUpStatus).toEqual(DOUBLE_WALKOVER);
  // under the policy off `South|1|4`'s loser seat, `Southeast|1|2` dp 4, shows the walkover it produced, never a BYE,
  // so the two produced walkovers meet there
  expect(draw['Southeast|1|2'].occupants).toEqual([undefined, undefined]);
  expect(draw['Southeast|1|2'].matchUpStatus).toEqual(DOUBLE_WALKOVER);
  // and that convergence's produced walkover waits, unawarded, in the next round
  expect(draw['Southeast|2|1'].matchUpStatus).toEqual(WALKOVER);
  expect(draw['Southeast|2|1'].winningSide).toBeUndefined();
});

it('the BYE-held loser seat is the same whichever result is entered first', () => {
  const convergedFirst = drawAfter(CONVERGE_THEN_BYE, 'bye-held-loser-seat-converged-first');
  const byeFirst = drawAfter(BYE_THEN_CARRIER, 'bye-held-loser-seat-bye-first');
  expect(convergedFirst).toEqual(byeFirst);
});

it('a walkover corrected to a played win leaves its winner nowhere in the consolation structures', () => {
  const draw = drawAfter(
    [
      ...SOUTH_1_3_PRODUCED,
      at('East|1|13', WALKOVER_1),
      at('East|1|5', WALKOVER_2),
      at('East|1|16', DEFAULTED_1),
      at('East|1|5', { winningSide: 1 }),
    ],
    'bye-held-loser-seat-corrected',
  );
  const [winner] = draw['East|1|5'].occupants;
  const elsewhere = Object.entries(draw)
    .filter(([key, matchUp]: any) => !key.startsWith('East|') && matchUp.occupants.includes(winner))
    .map(([key]) => key);
  expect(elsewhere).toEqual([]);
  expect(draw['Southeast|1|1'].occupants).toEqual([BYE, undefined]);
});
