import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw, replayFailure as replay } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';

/**
 * A CARRY WAITING IN A SEAT NOBODY HAS REACHED IS DECIDED BY WHOEVER REACHES IT (census run 18 F2
 * ERROR_IMPLIES_NO_MUTATION, FEED_IN_CHAMPIONSHIP 8/7 under `doubleExitPropagateBye: false`, seed 20698096).
 *
 * `Main|1|2`'s walkover carries its loser past two Consolation BYEs into `Consolation|3|1`, where the other seat is
 * empty, so the walkover waits there: WALKOVER, no winningSide. `Main|1|3`'s default then converges `Consolation|1|2`
 * with `Main|1|4`'s double default, and the produced default it sends to `Consolation|2|2` waits there too, because
 * `2|2`'s other seat, dp 3, is still empty. The produced default reserves its empty dp 3 in `3|1` for the arrival it
 * awaits, as a pending produced exit does; the reservation awards nothing, and the carrier keeps their seat and their
 * pending walkover there. Relabelling `Main|1|3`'s default as played withdraws the produced exit and sends its
 * winner into `2|2`; once `Main|2|1`'s loser arrives and `2|2` is decided, its winner arrives in `3|1` and wins the
 * walkover there.
 *
 * Before exits to an empty side waited, the walkover in `3|1` was awarded at once to the empty seat, and the produced
 * exit advanced its empty dp 3 into that seat: with two positions present `3|1` sorted by drawPosition, the carrier
 * moved to side 2, and the kept award went on naming side 2, the carrier who walked over. The real winner of
 * `Consolation|2|2` was then refused the seat (`ERR_EXISTING_POSITION_ASSIGNMENT`, after the result had been written).
 */

const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const CONFIG = {
  drawType: FEED_IN_CHAMPIONSHIP,
  propagateExitStatus: true,
  participantsCount: 7,
  drawSize: 8,
  seed: 20698096,
};
const at = (key: string, outcome: any) => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const SCHEDULE = [
  at('Main|1|2', { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('Main|1|4', { matchUpStatus: DOUBLE_DEFAULT }),
  at('Main|1|3', { matchUpStatus: DEFAULTED, winningSide: 1 }),
  at('Main|1|3', { winningSide: 1 }),
  at('Main|2|1', { winningSide: 1 }),
  at('Consolation|2|2', { matchUpStatus: WALKOVER, winningSide: 2 }),
];

it('no mutation is refused after it has written', () => {
  setSubscriptions({});
  expect(replay(CONFIG, SCHEDULE, 'award-follows-seat', POLICY_OFF)).toBeNull();
});

it('the walkover waits in the seat nobody has reached, and the winner who reaches it takes it', () => {
  setSubscriptions({});
  const drawId = 'award-follows-seat-steps';
  prepareDraw(CONFIG, drawId, POLICY_OFF);
  const find = (key: string) => getDrawMatchUps(drawId).find((matchUp: any) => coordinate(matchUp) === key);
  const apply = (step: any) =>
    observeMutation({
      propagateExitStatus: true,
      matchUpId: find(coordinate(step)).matchUpId,
      outcome: step.outcome,
      drawId,
    });

  // pending: the carried walkover and the produced default each wait for an arrival, and nothing advances
  for (const step of SCHEDULE.slice(0, 3)) apply(step);
  const produced = find('Consolation|2|2');
  expect(produced.matchUpStatus).toEqual(DEFAULTED);
  expect(produced.winningSide).toBeUndefined();
  const waiting = find('Consolation|3|1');
  expect(waiting.matchUpStatus).toEqual(WALKOVER);
  expect(waiting.winningSide).toBeUndefined();
  const carrier = waiting.sides.find((side: any) => side.participantId);
  expect(waiting.sideExitProvenance[carrier.sideNumber].matchUpStatus).toEqual(WALKOVER);
  // the produced default reserves its empty dp 3 one round on, for the arrival it awaits; it awards nobody there
  expect(waiting.drawPositions.filter(Boolean)).toEqual([3, 5]);
  expect(waiting.sides.find((side: any) => side.drawPosition === 3).participantId).toBeUndefined();

  apply(SCHEDULE[3]);
  expect(find('Consolation|3|1').drawPositions).not.toContain(3);

  // resolved: Consolation|2|2's winner arrives in 3|1 and wins the walkover the carrier holds
  for (const step of SCHEDULE.slice(4)) expect(apply(step)?.error).toBeUndefined();
  const arrivalSide = find('Consolation|2|2').winningSide;
  const arrivalId = find('Consolation|2|2').sides.find((side: any) => side.sideNumber === arrivalSide).participantId;
  const fed = find('Consolation|3|1');
  expect(fed.drawPositions).toEqual([5, 6]);
  expect(fed.matchUpStatus).toEqual(WALKOVER);
  const carrierNow = fed.sides.find((side: any) => side.participantId === carrier.participantId);
  expect(fed.winningSide).toEqual(3 - carrierNow.sideNumber);
  expect(fed.sides.find((side: any) => side.sideNumber === fed.winningSide).participantId).toEqual(arrivalId);
});
