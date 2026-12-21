import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw, replayFailure as replay } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { OLYMPIC } from '@Constants/drawDefinitionConstants';

/**
 * A PENDING EXIT AWAITING AN ARRIVAL CAN STILL DELIVER (census S8 policy-off, MONOTONIC_DECISION, OLYMPIC 32/30:
 * 20609643).
 *
 * `South|2|1` holds the walkover carried past `South|1|1`'s BYE. Its other feeder, `South|1|2`, holds the walkover
 * produced by `West|1|3`, and its other seat waits for `West|1|4`'s loser. That loser is the carrier of `East|1|7`'s
 * default, and `West|1|4` is itself pending until `East|1|8`'s loser arrives. So every exit in South waits: each has
 * its status but no winningSide, nobody advances from any of them, and `South|3|1` stays TO_BE_PLAYED. The walkover
 * in `East|1|6` changes none of that, whichever order it is entered in.
 *
 * The arrival resolves the chain. `East|1|8`'s loser reaches `West|1|4` and wins it, and the carrier goes on over the
 * loser link carrying its default into `South|1|2`, where it meets the produced walkover and converges into a double
 * exit. That exit is carried on into `South|2|1`, which converges too, and `South|3|1` receives a pending walkover.
 * The draw it reaches is the same whichever order the `East|1|6` walkover comes in. Passed before 5acc7ac91e.
 */

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

const config = { drawType: OLYMPIC, propagateExitStatus: true, participantsCount: 30, drawSize: 32, seed: 20609643 };
const schedule = [
  at('East|1|11', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East|1|5', { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East|1|12', { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East|1|2', { winningSide: 2 }),
  at('East|1|9', { matchUpStatus: DOUBLE_WALKOVER }),
  at('East|1|7', { matchUpStatus: DEFAULTED, winningSide: 1 }),
];
const later = [at('East|1|3', { matchUpStatus: DOUBLE_WALKOVER }), at('East|1|4', { matchUpStatus: DOUBLE_DEFAULT })];
const walkover = at('East|1|6', { matchUpStatus: WALKOVER, winningSide: 1 });
const arrival = at('East|1|8', { winningSide: 1 });

function drawAfter(steps: Step[], drawId: string) {
  setSubscriptions({});
  prepareDraw(config, drawId, POLICY_OFF);
  for (const step of steps) {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(step));
    const result: any = observeMutation({
      propagateExitStatus: config.propagateExitStatus,
      matchUpId: target.matchUpId,
      outcome: step.outcome,
      drawId,
    });
    expect(result.error).toBeUndefined();
    expect(result.thrown).toBeUndefined();
  }
  return Object.fromEntries(
    getDrawMatchUps(drawId).map((matchUp: any) => [
      coordinate(matchUp),
      {
        matchUpStatus: matchUp.matchUpStatus,
        winningSide: matchUp.winningSide,
        occupants: (matchUp.sides ?? []).map((side: any) => side?.participantId ?? (side?.bye ? 'BYE' : undefined)),
      },
    ]),
  );
}

it('20609643: the schedule and its relational probes leave a consistent, monotonic draw', () => {
  setSubscriptions({});
  expect(replay(config, schedule, 'pending-delivers', POLICY_OFF)).toBeNull();
  expect(replay(config, [...schedule, ...later, walkover, arrival], 'pending-delivers-arrival', POLICY_OFF)).toBeNull();
});

it('20609643: the walkover entered last does not undecide the matchUp past the BYE', () => {
  // pending: both of South|3|1's feeders hold exits that wait, so it is undecided before and after the walkover
  const before = drawAfter([...schedule, ...later], 'pending-delivers-before');
  const after = drawAfter([...schedule, ...later, walkover], 'pending-delivers-after');
  expect(before['South|3|1'].matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(after['South|3|1']).toEqual(before['South|3|1']);

  // resolved: with the arrival in, the walkover is what re-converges West|1|3 and so produces South|1|2's walkover;
  // entered last, after the arrival, it reaches the same decided South|3|1 as entered before it
  const arrivedFirst = drawAfter([...schedule, ...later, walkover, arrival], 'pending-delivers-arrived');
  const walkoverLast = drawAfter([...schedule, ...later, arrival, walkover], 'pending-delivers-walkover-last');
  expect(arrivedFirst['South|3|1'].matchUpStatus).toEqual(WALKOVER);
  expect(walkoverLast['South|3|1']).toEqual(arrivedFirst['South|3|1']);
});

it('20609643: the held exit goes on pending, whichever order the walkover comes in', () => {
  const last = drawAfter([...schedule, ...later, walkover], 'pending-delivers-last');
  const first = drawAfter([walkover, ...schedule, ...later], 'pending-delivers-first');
  const between = drawAfter([...schedule, walkover, ...later], 'pending-delivers-between');
  expect(first).toEqual(last);
  expect(between).toEqual(last);
  // pending: the carrier waits in West|1|4, so South|1|2's produced walkover and the walkover carried past South|1|1's
  // BYE each wait in turn, and South|3|1 has nothing yet
  expect(last['West|1|4'].winningSide).toBeUndefined();
  expect(last['South|1|2']).toEqual({
    matchUpStatus: WALKOVER,
    winningSide: undefined,
    occupants: [undefined, undefined],
  });
  // West receives a walkover and a default. Only two defaults would
  // give a double default. Both branches inherit the collapsed result.
  expect(last['West|1|2'].matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(last['South|2|1']).toEqual({
    matchUpStatus: WALKOVER,
    winningSide: undefined,
    occupants: [undefined, undefined],
  });
  expect(last['South|3|1'].matchUpStatus).toEqual(TO_BE_PLAYED);

  // resolved: East|1|8's loser arrives in West|1|4 and wins it; the carrier goes on to South|1|2 with its default,
  // where it converges with the produced walkover, and the double exit carried on converges South|2|1 too
  const resolvedLast = drawAfter([...schedule, ...later, walkover, arrival], 'pending-delivers-resolved-last');
  const resolvedFirst = drawAfter([walkover, ...schedule, ...later, arrival], 'pending-delivers-resolved-first');
  const resolvedBetween = drawAfter([...schedule, walkover, ...later, arrival], 'pending-delivers-resolved-between');
  expect(resolvedFirst).toEqual(resolvedLast);
  expect(resolvedBetween).toEqual(resolvedLast);
  const carrierId = resolvedLast['West|1|4'].occupants[0];
  expect(resolvedLast['West|1|4'].winningSide).toEqual(2);
  expect(resolvedLast['West|2|2'].occupants[1]).toEqual(resolvedLast['West|1|4'].occupants[1]);
  expect(resolvedLast['South|1|2']).toEqual({
    matchUpStatus: DOUBLE_WALKOVER,
    winningSide: undefined,
    occupants: [undefined, carrierId],
  });
  expect(resolvedLast['South|2|1']).toEqual({
    matchUpStatus: DOUBLE_WALKOVER,
    winningSide: undefined,
    occupants: [undefined, undefined],
  });
  expect(resolvedLast['South|3|1']).toEqual({
    matchUpStatus: WALKOVER,
    winningSide: undefined,
    occupants: [undefined, undefined],
  });
});
