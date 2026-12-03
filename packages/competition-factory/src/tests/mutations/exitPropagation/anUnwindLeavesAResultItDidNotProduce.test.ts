import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw, replayFailure as replay } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * AN UNWIND LEAVES A RESULT IT DID NOT PRODUCE (census s13 and s16 policy-off DRAW_INCONSISTENCY WINNER_NOT_ADVANCED,
 * COMPASS 32: 20472094, 20596101, 20599098).
 *
 * Two losers carry their exits past West's first-round BYEs into `West|2|3` and `West|2|4`, where each waits, pending,
 * for the winner of `West|1|5` or `West|1|7`. A double exit in East sends its produced exit into one of those feeders
 * and is corrected to a played win. Unwinding it once walked on from `West|2|3`, the carrier's matchUp, as if that
 * matchUp's walkover were the double exit's, and took the carrier's own exit back out of `Southwest|1|2`. `West|2|3`'s
 * walkover is the carrier's, untouched by the correction: the corrected draw equals the one the played win entered
 * directly reaches, with both exits still pending and nobody yet sent on to `Southwest|1|2`.
 *
 * When the awaited winners arrive each exit is decided for its arrival, and the two carriers go on over the loser links
 * into `Southwest|1|2`, where the two carries converge into a double walkover, by both routes alike.
 */

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const arrive = (keys: string[]) => keys.map((key) => at(key, { winningSide: 1 }));
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

const CASES = [
  {
    config: { drawType: COMPASS, propagateExitStatus: true, participantsCount: 29, drawSize: 32, seed: 20472094 },
    schedule: [
      at('East|1|11', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('East|1|15', { matchUpStatus: DEFAULTED, winningSide: 1 }),
      at('East|1|10', { matchUpStatus: DOUBLE_DEFAULT }),
      at('East|1|10', { winningSide: 1 }),
    ],
    arrivals: ['East|1|9', 'East|1|13', 'East|1|14', 'West|1|5', 'West|1|7'],
    corrected: 2,
  },
  {
    config: { drawType: COMPASS, propagateExitStatus: true, participantsCount: 27, drawSize: 32, seed: 20596101 },
    schedule: [
      at('East|1|13', { matchUpStatus: DOUBLE_WALKOVER }),
      at('East|1|11', { matchUpStatus: DEFAULTED, winningSide: 1 }),
      at('East|1|15', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('East|1|13', { winningSide: 2 }),
    ],
    arrivals: ['East|1|9', 'East|1|10', 'East|1|14', 'West|1|5', 'West|1|7'],
    corrected: 0,
  },
  {
    config: { drawType: COMPASS, propagateExitStatus: true, participantsCount: 27, drawSize: 32, seed: 20599098 },
    schedule: [
      at('East|1|15', { matchUpStatus: WALKOVER, winningSide: 2 }),
      at('East|1|11', { matchUpStatus: DEFAULTED, winningSide: 1 }),
      at('East|1|14', { matchUpStatus: DOUBLE_WALKOVER }),
      at('East|1|14', { winningSide: 1 }),
    ],
    arrivals: ['East|1|9', 'East|1|10', 'East|1|13', 'West|1|5', 'West|1|7'],
    corrected: 2,
  },
];

function drawAfter(config: any, steps: Step[], drawId: string) {
  setSubscriptions({});
  prepareDraw(config, drawId, POLICY_OFF);
  for (const step of steps) {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(step));
    const result: any = observeMutation({
      propagateExitStatus: true,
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

it.each(CASES)(
  '$config.seed: the corrected schedule and its arrivals leave a consistent draw',
  ({ config, schedule, arrivals }) => {
    setSubscriptions({});
    expect(replay(config, [...schedule, ...arrive(arrivals)], `unwind-leaves-${config.seed}`, POLICY_OFF)).toBeNull();
  },
);

it.each(CASES)(
  '$config.seed: the correction reaches the draw the played win entered directly reaches, exits pending',
  ({ config, schedule, corrected }) => {
    const viaCorrection = drawAfter(config, schedule, `unwind-leaves-corrected-${config.seed}`);
    const direct = drawAfter(
      config,
      schedule.filter((_, index) => index !== corrected),
      `unwind-leaves-direct-${config.seed}`,
    );
    expect(viaCorrection).toEqual(direct);
    for (const key of ['West|2|3', 'West|2|4']) {
      expect([WALKOVER, DEFAULTED]).toContain(viaCorrection[key].matchUpStatus);
      expect(viaCorrection[key].winningSide).toBeUndefined();
    }
    expect(viaCorrection['Southwest|1|2'].matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(viaCorrection['Southwest|1|2'].occupants.filter(Boolean)).toEqual([]);
  },
);

it.each(CASES)(
  '$config.seed: once the awaited winners arrive, both routes converge the carries in Southwest|1|2',
  ({ config, schedule, corrected, arrivals }) => {
    const viaCorrection = drawAfter(config, [...schedule, ...arrive(arrivals)], `unwind-arrived-${config.seed}`);
    const direct = drawAfter(
      config,
      [...schedule.filter((_, index) => index !== corrected), ...arrive(arrivals)],
      `unwind-arrived-direct-${config.seed}`,
    );
    expect(viaCorrection).toEqual(direct);
    expect(viaCorrection['West|2|3'].winningSide).toEqual(1);
    expect(viaCorrection['West|2|4'].winningSide).toEqual(1);
    expect(viaCorrection['Southwest|1|2'].matchUpStatus).toEqual(DOUBLE_WALKOVER);
    expect(viaCorrection['Southwest|1|2'].occupants).toEqual([
      viaCorrection['West|2|3'].occupants[1],
      viaCorrection['West|2|4'].occupants[1],
    ]);
  },
);
