import { prepareDraw, replayFailure as replay } from '@Tests/testHarness/exitPropagation/sweep';
import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A PENDING PRODUCED EXIT STANDS WHEN A POSITION ADVANCES INTO IT, EVEN WHERE A BYE HAS CLAIMED THE OTHER SEAT.
 *
 * Census w2 9100521 (COMPASS 32/29), shrunk to six steps, with the two arrivals the pending rule now needs. The
 * walkovers at `East|1|4` and `East|1|7` send carriers into `West|1|2` and `West|1|4`, each pending (no winningSide,
 * nobody sent on) until `East|1|3`'s and `East|1|8`'s losers arrive; then each is decided for the arrival, and the two
 * carriers go on past South's BYEs into `South|2|1` and converge. Its double walkover leaves a produced WALKOVER in
 * `South|3|1`, pending, beside a BYE's claim on the other seat (`BYE>BYE` in provenance). A position then
 * advances into it past a BYE in `South|2|2`: here an EMPTY one, structurally, as a BYE placeholder does.
 * `arrivalIntoProvenanceOnlyExit` is the rule that places the arrival beside a pending exit (a participant takes it;
 * an empty position leaves it pending, since a produced exit awards no empty seat). It counted every
 * provenance entry as an exit, so the BYE's claim made the lone pending exit look like a convergence, the rule
 * declined, and the generic advance overwrote the matchUp TO_BE_PLAYED while its provenance still recorded the
 * walkover (ORIGIN_ON_UNDECIDED_MATCHUP, PROPAGATED_EXIT_LOST). It counts exits only.
 *
 * Since a BYE origin waits for its feeder to deliver, this schedule no longer records the BYE's claim: the BYE in
 * `South|2|2` still awaits its other seat. The outcome below is unchanged.
 */

type Step = { structureName: string; roundNumber: number; roundPosition: number; outcome: any };
const at = (coordinate: string, outcome: any): Step => {
  const [structureName, roundNumber, roundPosition] = coordinate.split('|');
  return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
};

const config = { drawType: COMPASS, drawSize: 32, participantsCount: 29, seed: 9100521, propagateExitStatus: true };
const steps = [
  at('East|1|13', { matchUpStatus: DOUBLE_WALKOVER }),
  at('East|1|11', { winningSide: 2 }),
  at('East|1|12', { winningSide: 2 }),
  at('East|1|4', { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East|1|7', { matchUpStatus: WALKOVER, winningSide: 1 }),
  // the losers the carried walkovers in `West|1|2` and `West|1|4` await
  at('East|1|3', { winningSide: 1 }),
  at('East|1|8', { winningSide: 1 }),
  at('West|1|6', { matchUpStatus: DOUBLE_DEFAULT }),
];
// the participant the advanced position (drawPosition 5) awaits: `West|1|5`'s loser
const arrival = [
  at('East|1|9', { winningSide: 1 }),
  at('East|1|10', { winningSide: 1 }),
  at('West|1|5', { winningSide: 1 }),
];
const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

it('the census replay holds every property', () => {
  setSubscriptions({});
  expect(replay(config, steps, 'bye-claim-replay')).toBeNull();
  expect(replay(config, [...steps, ...arrival], 'bye-claim-arrival-replay')).toBeNull();
});

it('the produced walkover stands, pending, with the advanced position beside it', () => {
  const drawId = 'bye-claim';
  setSubscriptions({});
  prepareDraw(config, drawId);
  const find = (coordinate: string) => getDrawMatchUps(drawId).find((matchUp) => key(matchUp) === coordinate);
  const enter = (step: Step) => {
    const target = find(key(step));
    const result: any = tournamentEngine.setMatchUpStatus({
      propagateExitStatus: config.propagateExitStatus,
      matchUpId: target.matchUpId,
      outcome: step.outcome,
      drawId,
    });
    expect(result.success).toEqual(true);
  };
  // pending before their arrivals: each carried walkover waits in West, and nothing reaches South
  steps.slice(0, 5).forEach(enter);
  for (const coordinate of ['West|1|2', 'West|1|4']) {
    expect(find(coordinate).matchUpStatus).toEqual(WALKOVER);
    expect(find(coordinate).winningSide).toBeUndefined();
  }
  expect(find('South|2|1').matchUpStatus).not.toEqual(DOUBLE_WALKOVER);
  steps.slice(5).forEach(enter);
  expect(find('South|2|1').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  const matchUp = find('South|3|1');
  // CONTROL: the shape is reached, a position advanced into the produced walkover. The BYE's claim is no longer
  // recorded beside it: `South|2|2` is a BYE whose other seat (drawPosition 5) holds nobody yet, so it has delivered
  // nothing and the side records no origin (`aByeOriginWaitsForItsFeederToDeliver`)
  expect(matchUp.drawPositions.filter(Boolean)).toHaveLength(1);
  expect(Object.values(matchUp.sideExitProvenance ?? {}).map((entry: any) => entry.matchUpStatus)).toEqual([WALKOVER]);
  expect(matchUp.matchUpStatus).toEqual(WALKOVER);
  expect(matchUp.winningSide).toBeUndefined();
  expect(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);

  // the awaited participant arrives at drawPosition 5: the walkover is decided for them
  arrival.forEach(enter);
  const decided = find('South|3|1');
  expect(decided.matchUpStatus).toEqual(WALKOVER);
  expect(decided.sides.find((side: any) => side.sideNumber === decided.winningSide)?.participantId).toBeDefined();
  expect(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);
});
