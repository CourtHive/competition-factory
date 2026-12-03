import { observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';
import path from 'path';
import fs from 'fs';

/**
 * CARRIED EXITS CONVERGE IN A LOSER SEAT ONLY ONCE THE ARRIVAL THAT SENDS THE CARRIER ON HAS COME, AND ALL SIX RECORDING
 * ORDERS LEAVE ONE DRAW (census s14 ERROR_IMPLIES_NO_MUTATION, COMPASS 32/27 seed 20517704,
 * `doubleExitPropagateBye: false`; seed 20521746 is the same shape).
 *
 * `East|1|15`'s and `East|1|11`'s walkovers send their losers past BYEs into `West|2|4` and `West|2|3`, where each exit
 * waits, pending, for the participant still to arrive opposite. `East|1|13`'s double default sends its produced exit
 * past `West|1|7`'s BYE into `West|2|4`, where it converges with the waiting walkover: the double walkover has no loser,
 * so its own produced walkover waits, pending, in `Southwest|1|2` (and in `West|3|2`). The carrier of `West|2|3` has
 * not been sent on: nobody stands in `Southwest|1|2`.
 *
 * When `West|1|5`'s winner arrives at `West|2|3` the walkover there is decided for the arrival, who goes on, and the
 * carrier goes on over the loser link into `Southwest|1|2`, carrying a walkover into the pending one: the two converge
 * into a double walkover holding the one carrier. Once refused as an active position clear after the draw had moved,
 * every order of the three exits now leaves one pending draw, and one resolved draw after the arrival.
 */

const FIXTURE = path.join(__dirname, '../../fixtures/exitPropagation/aCarrierLeavesAConvergedSeat20517704.json');
const { config } = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const STEPS = [
  { at: 'East|1|15', outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
  { at: 'East|1|11', outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 } },
  { at: 'East|1|13', outcome: { matchUpStatus: 'DOUBLE_DEFAULT' } },
];
const ARRIVAL = [
  { at: 'East|1|9', outcome: { winningSide: 1 } },
  { at: 'East|1|10', outcome: { winningSide: 1 } },
  { at: 'West|1|5', outcome: { winningSide: 1 } },
];
const orders = (steps: typeof STEPS): (typeof STEPS)[] =>
  steps.length <= 1
    ? [steps]
    : steps.flatMap((step, index) =>
        orders([...steps.slice(0, index), ...steps.slice(index + 1)]).map((rest) => [step, ...rest]),
      );
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
// `West|3|2` is read only for its status: which origin it records for a side nobody reached differs by order, apart
const comparable = (draw: any) => ({ ...draw, 'West|3|2': draw['West|3|2'].matchUpStatus });

function play(schedule: { at: string; outcome: any }[], drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(config, drawId, POLICY_OFF)).toBe(true);
  const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  for (const { at, outcome } of schedule) {
    const target = matchUps().find((matchUp) => coordinate(matchUp) === at);
    const observed = observeMutation({
      propagateExitStatus: config.propagateExitStatus,
      matchUpId: target.matchUpId,
      outcome,
      drawId,
    });
    expect(observed.error).toBeUndefined();
    expect(observed.thrown).toBeUndefined();
  }
  // read before the next draw is prepared: preparing replaces engine state
  const names = new Map(matchUps().map((matchUp) => [matchUp.matchUpId, coordinate(matchUp)]));
  return Object.fromEntries(
    matchUps().map((matchUp) => [
      coordinate(matchUp),
      {
        matchUpStatus: matchUp.matchUpStatus,
        winningSide: matchUp.winningSide,
        drawPositions: matchUp.drawPositions,
        participants: (matchUp.sides ?? []).map((side: any) => side?.participantId ?? (side?.bye ? 'BYE' : undefined)),
        provenance: Object.fromEntries(
          Object.entries(matchUp.sideExitProvenance ?? {}).map(([side, entry]: any) => [
            side,
            {
              ...entry,
              sourceMatchUpId: names.get(entry?.sourceMatchUpId) ?? entry?.sourceMatchUpId,
              ...(entry?.byeClaims ? { byeClaims: entry.byeClaims.map((id: string) => names.get(id) ?? id) } : {}),
            },
          ]),
        ),
      },
    ]),
  );
}

it('every recording order of the three exits leaves the same pending draw, and none is refused', () => {
  expect(config.seed).toEqual(20517704);
  const draws = orders(STEPS).map((order, index) => comparable(play(order, `pending-seat-${index}`)));

  const awaiting = draws[0]['West|2|3'];
  expect(awaiting.matchUpStatus).toEqual('WALKOVER');
  expect(awaiting.winningSide).toBeUndefined();
  expect(awaiting.participants.filter(Boolean)).toHaveLength(1);
  expect(draws[0]['West|2|4'].matchUpStatus).toEqual('DOUBLE_WALKOVER');
  const owed = draws[0]['Southwest|1|2'];
  expect(owed.matchUpStatus).toEqual('WALKOVER');
  expect(owed.winningSide).toBeUndefined();
  expect(owed.participants.filter(Boolean)).toEqual([]);
  for (const draw of draws.slice(1)) expect(draw).toEqual(draws[0]);
});

it('the arrival sends the carrier on into the loser seat, where the exits converge, in every order', () => {
  const draws = orders(STEPS).map((order, index) =>
    comparable(play([...order, ...ARRIVAL], `converged-seat-${index}`)),
  );

  const decided = draws[0]['West|2|3'];
  expect(decided.matchUpStatus).toEqual('WALKOVER');
  expect(decided.winningSide).toEqual(1);
  expect(draws[0]['Southwest|1|2'].matchUpStatus).toEqual('DOUBLE_WALKOVER');
  expect(draws[0]['Southwest|1|2'].winningSide).toBeUndefined();
  expect(draws[0]['Southwest|1|2'].participants.filter(Boolean)).toEqual([decided.participants[1]]);
  for (const draw of draws.slice(1)) expect(draw).toEqual(draws[0]);
});
