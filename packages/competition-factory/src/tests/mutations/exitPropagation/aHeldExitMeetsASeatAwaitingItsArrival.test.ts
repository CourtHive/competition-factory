import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw, replayFailure as replay } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import { TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, OLYMPIC } from '@Constants/drawDefinitionConstants';

/**
 * A HELD EXIT IS SENT ON TO A SEAT AN EXIT IS STILL WAITING TO DELIVER (census run 17 F3 MONOTONIC_DECISION, COMPASS
 * and OLYMPIC 32 under `doubleExitPropagateBye: false`; Class A, seeds 20630712, 20646749, 20683666, 20660897,
 * 20721378, 20730952, 20741446).
 *
 * A produced exit comes to rest beside a BYE (`Southeast|1|1` in 20630712) and is held there, to be sent on once the
 * matchUp it feeds can be played. The other feeder of that matchUp is itself a pending exit, waiting for a side nobody
 * has reached yet (`Southeast|1|2`: `South|1|3`'s produced walkover, which `South|1|4`'s loser will win). That feeder
 * was read as finished — an exit feeder delivers nobody — so the held exit stayed where it was, and the matchUp it feeds
 * read TO_BE_PLAYED. Entered in the other order, the exit reached that matchUp before the feeder was decided and waited
 * there, pending, for the arrival.
 *
 * A pending exit still delivers whoever reaches its empty seat, so the held exit goes on and waits for them. Each case
 * is pinned by the census's own `replay` and by the matchUp it un-decided. 20630712 is also pinned on the whole draw —
 * status, winningSide and occupants of every matchUp — against the late result entered first. The other two still
 * differ from that order in one South round-2 matchUp, which holds a BYE in one order and the relayed exit, pending, in
 * the other: that is the run-17 Class B order-dependence, not this one.
 *
 * In 20630712 every carried exit now waits in West until its opponent arrives, so the double exits in `South|1|2` and
 * `South|1|3` form only once `East|1|6`, `East|1|7`, `East|1|9` and `East|1|11` are played: those are its `arrivals`.
 * Its `resolution` then brings `South|1|4`'s loser through `Southeast|1|2`, and they win the held exit in
 * `Southeast|2|1`.
 */

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (key: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const RETIRED_6_3 = { matchUpStatus: RETIRED, winningSide: 1, score: { sets: [{ side1Score: 6, side2Score: 3 }] } };

const CASES = [
  {
    config: { drawType: COMPASS, propagateExitStatus: true, participantsCount: 31, drawSize: 32, seed: 20630712 },
    schedule: [
      at('East|1|10', { matchUpStatus: WALKOVER, winningSide: 2 }),
      at('East|1|3', RETIRED_6_3),
      at('East|1|8', { matchUpStatus: DEFAULTED, winningSide: 1 }),
      at('East|1|12', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('East|1|4', { winningSide: 2 }),
    ],
    // the census probes that complete the reproduction, in the order it applied them; the last is the late one
    probes: [
      at('East|1|2', { matchUpStatus: DOUBLE_WALKOVER }),
      at('East|1|5', { matchUpStatus: WALKOVER, winningSide: 2 }),
    ],
    arrivals: [
      at('East|1|6', { winningSide: 1 }),
      at('East|1|7', { winningSide: 1 }),
      at('East|1|9', { winningSide: 1 }),
      at('East|1|11', { winningSide: 1 }),
    ],
    resolution: [
      at('East|1|13', { winningSide: 1 }),
      at('East|1|14', { winningSide: 1 }),
      at('East|1|15', { winningSide: 1 }),
      at('East|1|16', { winningSide: 1 }),
      at('West|1|7', { winningSide: 1 }),
      at('West|1|8', { winningSide: 1 }),
      at('South|1|4', { winningSide: 1 }),
    ],
    undecided: 'Southeast|2|1',
  },
  {
    config: { drawType: COMPASS, propagateExitStatus: true, participantsCount: 32, drawSize: 32, seed: 20683666 },
    schedule: [
      at('East|1|1', { winningSide: 1 }),
      at('East|1|3', { matchUpStatus: DEFAULTED, winningSide: 1 }),
      at('East|1|5', { winningSide: 1 }),
      at('East|1|6', { winningSide: 2 }),
      at('West|1|3', { matchUpStatus: DOUBLE_WALKOVER }),
    ],
    probes: [
      at('East|1|2', { matchUpStatus: DOUBLE_WALKOVER }),
      at('East|1|4', { matchUpStatus: DEFAULTED, winningSide: 1 }),
    ],
    arrivals: [],
    resolution: [],
    undecided: 'South|2|1',
  },
  {
    config: { drawType: OLYMPIC, propagateExitStatus: true, participantsCount: 32, drawSize: 32, seed: 20646749 },
    schedule: [
      at('East|1|16', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('East|1|13', { matchUpStatus: DOUBLE_WALKOVER }),
      at('East|1|12', { matchUpStatus: WALKOVER, winningSide: 2 }),
      at('East|1|1', { matchUpStatus: DOUBLE_WALKOVER }),
      at('East|1|9', { winningSide: 1 }),
      at('East|1|2', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('East|1|6', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('East|1|8', { matchUpStatus: DOUBLE_DEFAULT }),
      at('East|1|7', { matchUpStatus: WALKOVER, winningSide: 2 }),
      at('East|1|10', { winningSide: 1 }),
      at('East|1|14', { winningSide: 2 }),
      at('East|1|3', { winningSide: 1 }),
      at('East|1|4', { winningSide: 1 }),
    ],
    probes: [
      at('East|1|5', { matchUpStatus: DOUBLE_WALKOVER }),
      at('East|1|11', { matchUpStatus: DEFAULTED, winningSide: 1 }),
      at('East|1|15', { matchUpStatus: WALKOVER, winningSide: 2 }),
    ],
    arrivals: [],
    resolution: [],
    undecided: 'South|2|2',
  },
];

function drawAfter(config: any, steps: Step[], drawId: string) {
  setSubscriptions({});
  prepareDraw(config, drawId, POLICY_OFF);
  for (const step of steps) {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === coordinate(step));
    observeMutation({ propagateExitStatus: true, matchUpId: target.matchUpId, outcome: step.outcome, drawId });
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
  '$config.seed: the late result un-decides nothing',
  ({ config, schedule, probes, arrivals, resolution }) => {
    setSubscriptions({});
    expect(replay(config, schedule, `held-exit-awaiting-${config.seed}`, POLICY_OFF)).toBeNull();
    const full = [...schedule, ...probes, ...arrivals, ...resolution];
    expect(replay(config, full, `held-exit-awaiting-full-${config.seed}`, POLICY_OFF)).toBeNull();
  },
);

it.each(CASES)(
  '$config.seed: the matchUp it un-decided stays decided',
  ({ config, schedule, probes, arrivals, undecided }) => {
    const lateLast = drawAfter(config, [...schedule, ...probes, ...arrivals], `held-exit-awaiting-last-${config.seed}`);
    expect(lateLast[undecided].matchUpStatus).not.toEqual(TO_BE_PLAYED);
  },
);

it('20630712: the held exit waits in Southeast|2|1, and the arrival through Southeast|1|2 wins it', () => {
  const [{ config, schedule, probes, arrivals, resolution }] = CASES;
  // before the arrivals the carried exits wait in West, so neither double exit has formed in South
  const early = drawAfter(config, [...schedule, ...probes], 'held-exit-awaiting-early');
  for (const key of ['West|1|3', 'West|1|4', 'West|1|5', 'West|1|6']) {
    expect(early[key].winningSide, key).toBeUndefined();
    expect(early[key].occupants.filter(Boolean).length, key).toEqual(1);
  }
  expect(early['South|1|2'].matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(early['South|1|3'].matchUpStatus).toEqual(TO_BE_PLAYED);

  // pending: the arrivals converge South|1|2 and South|1|3, and the held exit goes on to wait in Southeast|2|1
  const pending = drawAfter(config, [...schedule, ...probes, ...arrivals], 'held-exit-awaiting-pending');
  expect(pending['South|1|2'].matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(pending['South|1|3'].matchUpStatus).toEqual(DOUBLE_WALKOVER);
  for (const key of ['Southeast|1|2', 'Southeast|2|1']) {
    expect(pending[key].matchUpStatus, key).toEqual(WALKOVER);
    expect(pending[key].winningSide, key).toBeUndefined();
    expect(pending[key].occupants.filter(Boolean), key).toEqual([]);
  }

  // resolved: South|1|4's loser arrives in Southeast|1|2, wins it, goes on, and wins the held exit too
  const resolved = drawAfter(
    config,
    [...schedule, ...probes, ...arrivals, ...resolution],
    'held-exit-awaiting-resolved',
  );
  const arrivalId = resolved['South|1|4'].occupants[1];
  for (const key of ['Southeast|1|2', 'Southeast|2|1']) {
    expect(resolved[key], key).toEqual({ matchUpStatus: WALKOVER, winningSide: 2, occupants: [undefined, arrivalId] });
  }
});

it.each(CASES.slice(0, 1))(
  '$config.seed: the draw is the one the late result entered first reaches',
  ({ config, schedule, probes, arrivals, resolution }) => {
    const late = probes.at(-1) as Step;
    for (const tail of [arrivals, [...arrivals, ...resolution]]) {
      const lateLast = drawAfter(config, [...schedule, ...probes, ...tail], `held-exit-awaiting-last-${config.seed}`);
      const lateFirst = drawAfter(
        config,
        [late, ...schedule, ...probes.slice(0, -1), ...tail],
        `held-exit-awaiting-first-${config.seed}`,
      );
      expect(lateLast).toEqual(lateFirst);
    }
  },
);
