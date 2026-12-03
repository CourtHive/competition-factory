import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw, replayFailure as replay } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { BYE, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A LOSER WHO IS NOBODY HOLDS NO SEAT (census run 17 F3 MONOTONIC_DECISION, COMPASS 32/30 seed 20733408,
 * `doubleExitPropagateBye: false`).
 *
 * `East|1|3`'s double walkover produces a walkover into `West|1|2`, awarded to its empty seat: the matchUp's losing side
 * holds no participant, and the BYE owed to its loser joins the BYE already in `South|1|1`. Two BYEs meeting make one,
 * and it goes on through `South|2|1` to `South|3|1`. `East|1|4`'s walkover then sends its loser into `West|1|2`, which
 * converges, and the loser it had directed is taken back. That loser was nobody, and the undefined id matched every
 * seat of `South` holding no participant: the BYE's advancement into `South|3|1` was released while both BYEs behind it
 * still stood.
 *
 * Under the policy off the convergence no longer leaves a BYE there: `West|1|2`'s loser seat shows the walkover it
 * produced, which `South|1|1`'s draw BYE relays into `South|2|1`, where it waits, pending. The guard stands: the loser
 * taken back is still nobody, and nothing the draw placed in `South` is released for it.
 *
 * `East|1|5`'s and `East|1|8`'s walkovers send their losers into `West|1|3` and `West|1|4`, where each exit waits,
 * pending, for the loser of `East|1|6` or `East|1|7`, and nobody is sent on to `South|1|2`. When those two arrive, each
 * walkover is decided for its arrival and each carrier goes on over the loser link into `South|1|2`, where the two
 * converge; the walkover that double walkover produces meets the one waiting in `South|2|1`, which converges too, and
 * its own produced walkover waits, pending, in `South|3|1`.
 *
 * Replayed through the census's own `replay`: every per-step property, then the forward monotonic check (whose probes,
 * `East|1|3` then `East|1|4`, are the last two steps of the direct read below), and the whole schedule replayed with
 * those two steps, so every step is held to LOSER_SEAT_DERIVED.
 */

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const config = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 30, drawSize: 32, seed: 20733408 };
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const setup = [
  at('East|1|5', { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East|1|8', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East|1|2', { matchUpStatus: DOUBLE_WALKOVER }),
];

it('the convergence un-decides nothing', () => {
  setSubscriptions({});
  expect(replay(config, setup, 'loser-nobody', POLICY_OFF)).toBeNull();
});

it('the schedule with its two probes replayed un-decides nothing, and every loser seat is derived', () => {
  setSubscriptions({});
  const probes = [
    at('East|1|3', { matchUpStatus: DOUBLE_WALKOVER }),
    at('East|1|4', { matchUpStatus: WALKOVER, winningSide: 2 }),
  ];
  expect(replay(config, [...setup, ...probes], 'loser-nobody-probed', POLICY_OFF)).toBeNull();
});

it("the convergence's produced walkover travels on past the BYE beside it, and converges again once carriers arrive", () => {
  setSubscriptions({});
  const drawId = 'loser-nobody-direct';
  prepareDraw(config, drawId, POLICY_OFF);
  const find = (key: string) => getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === key);
  const enter = (steps: Step[]) => {
    for (const step of steps) {
      const params = {
        propagateExitStatus: true,
        matchUpId: find(coordinate(step)).matchUpId,
        outcome: step.outcome,
        drawId,
      };
      const observed = observeMutation(params);
      expect(observed.error).toBeUndefined();
      expect(observed.invariantViolations ?? []).toEqual([]);
    }
  };
  enter([
    ...setup,
    at('East|1|3', { matchUpStatus: DOUBLE_WALKOVER }),
    at('East|1|4', { matchUpStatus: WALKOVER, winningSide: 2 }),
  ]);
  expect(find('West|1|2').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  // under the policy off the convergence's loser seat, `South|1|1` dp 2, shows the walkover it produced, not the BYE its
  // single exit had sent there; the draw's own BYE beside it relays that walkover on into `South|2|1`, where it waits
  expect(find('South|1|1').matchUpStatus).toEqual(BYE);
  expect(find('South|1|1').sideExitProvenance?.[2]).toMatchObject({ matchUpStatus: WALKOVER });
  expect(find('South|2|1').matchUpStatus).toEqual(WALKOVER);
  expect(find('South|2|1').winningSide).toBeUndefined();
  // ...and `West|2|1`, where the walkover `West|1|2` produced meets the one relayed past `West|1|1`'s BYE, converges, so
  // its loser seat shows the produced walkover as well
  expect(find('West|2|1').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(find('Southwest|1|1').sideExitProvenance?.[1]).toMatchObject({ matchUpStatus: WALKOVER });
  // the walkovers in `West|1|3` and `West|1|4` wait for their arrivals, and nobody has reached `South|1|2`
  for (const key of ['West|1|3', 'West|1|4']) {
    expect(find(key).matchUpStatus).toEqual(WALKOVER);
    expect(find(key).winningSide).toBeUndefined();
  }
  expect(find('South|1|2').sides.filter((side: any) => side.participantId)).toEqual([]);

  enter([at('East|1|6', { winningSide: 1 }), at('East|1|7', { winningSide: 1 })]);
  // each walkover is decided for its arrival, and both carriers converge in `South|1|2`
  expect(find('West|1|3').winningSide).toEqual(2);
  expect(find('West|1|4').winningSide).toEqual(1);
  expect(find('South|1|2').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(find('South|1|2').sides.filter((side: any) => side.participantId)).toHaveLength(2);
  // in `South|2|1` the walkover it produced meets the one waiting there, so that matchUp converges too
  expect(find('South|2|1').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(find('South|2|1').drawPositions.filter(Boolean)).toEqual([2]);
  // `South|2|1`'s produced walkover goes on and waits in `South|3|1`, pending
  const final = find('South|3|1');
  expect(final.matchUpStatus).toEqual(WALKOVER);
  expect(final.winningSide).toBeUndefined();
  expect((final.drawPositions ?? []).filter(Boolean)).toEqual([]);
});
