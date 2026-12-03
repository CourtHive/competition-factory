import { getDrawMatchUps, observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw, replayFailure } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import { expect, it } from 'vitest';

// constants
import { BYE, DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A BYE TAKING A DECIDED MATCHUP'S SEAT TAKES ITS ARRIVAL ONWARD WITH IT (COMPASS 32/25, default policy, seed 105740,
 * shrunk from a targeted COMPASS hunt: "Southwest|2|1 side 2: an arrival entry names BYE Southwest|1|2, which is
 * undecided").
 *
 * `East|1|15`'s walkover sends its loser through `West|1|8` into `West|2|4`, where they lose again and go on into
 * `Southwest|1|2`. That walkover is decided for the participant opposite, who goes on into `Southwest|2|1` and is recorded
 * there as having arrived by `Southwest|1|2`'s result. Re-scoring `East|1|14` as a walkover sends its loser into
 * `West|1|7` carrying an exit, which reaches `West|2|4` and converges with the walkover there. A double exit has no loser,
 * so the carrier comes back out of `Southwest|1|2` and its seat takes the BYE a double exit's loser seat gets.
 * `Southwest|1|2` is now a BYE, and its winner goes on through it: a BYE records no arrival by result, so the arrival in
 * `Southwest|2|1` goes too. Left there, it named a BYE matchUp with no winner.
 */

const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 25, drawSize: 32, seed: 105740 };
const at = (structureName: string, roundNumber: number, roundPosition: number, outcome: any) => ({
  structureName,
  roundNumber,
  roundPosition,
  outcome,
});
const SCHEDULE = [
  at('East', 1, 11, { winningSide: 1 }),
  at('East', 1, 9, { winningSide: 2 }),
  at('East', 1, 14, { winningSide: 2 }),
  at('East', 1, 13, { matchUpStatus: WALKOVER, winningSide: 1 }),
  at('East', 1, 15, { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('West', 2, 3, { winningSide: 1 }),
  at('East', 1, 8, { winningSide: 1 }),
  at('East', 1, 6, { matchUpStatus: WALKOVER, winningSide: 2 }),
  at('East', 1, 4, { matchUpStatus: DEFAULTED, winningSide: 1 }),
  at('East', 1, 2, { winningSide: 1 }),
];
const CONVERGENCE = at('East', 1, 14, { matchUpStatus: WALKOVER, winningSide: 2 });

const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;

function play(drawId: string, steps: any[]) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId)).toBe(true);
  for (const { structureName, roundNumber, roundPosition, outcome } of steps) {
    const target = getDrawMatchUps(drawId).find(
      (matchUp: any) => coordinate(matchUp) === `${structureName}|${roundNumber}|${roundPosition}`,
    );
    const observed = observeMutation({ propagateExitStatus: true, matchUpId: target.matchUpId, outcome, drawId });
    expect(observed.error).toBeUndefined();
    expect(observed.thrown).toBeUndefined();
  }
  return Object.fromEntries(getDrawMatchUps(drawId).map((matchUp: any) => [coordinate(matchUp), matchUp]));
}

/** the arrival entries on a matchUp: a source and the result the occupant won there, no exit status of its own */
const arrivalsFrom = (matchUp: any, source: any) =>
  Object.values(matchUp.sideExitProvenance ?? {}).filter(
    (entry: any) => entry?.sourceMatchUpId === source.matchUpId && !entry.matchUpStatus,
  );

// CONTROL: before the convergence the walkover is decided, and its winner's arrival is recorded onward
it('records the walkover winner arriving in Southwest|2|1 while the walkover stands', () => {
  const before = play('bye-takes-arrival-before', SCHEDULE);
  expect(before['Southwest|1|2']).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(arrivalsFrom(before['Southwest|2|1'], before['Southwest|1|2'])).toEqual([
    { previousMatchUpStatus: WALKOVER, sourceMatchUpId: before['Southwest|1|2'].matchUpId },
  ]);
});

it('takes the arrival out of Southwest|2|1 when Southwest|1|2 becomes a BYE', () => {
  const after = play('bye-takes-arrival-after', [...SCHEDULE, CONVERGENCE]);
  expect(after['West|2|4']).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER });
  expect(after['Southwest|1|2'].matchUpStatus).toEqual(BYE);
  expect(after['Southwest|1|2'].winningSide).toBeUndefined();
  const advanced = after['Southwest|1|2'].sides.find((side: any) => side.participantId)?.participantId;
  expect(after['Southwest|2|1'].sides.map((side: any) => side.participantId)).toContain(advanced);
  expect(arrivalsFrom(after['Southwest|2|1'], after['Southwest|1|2'])).toEqual([]);
});

it('replays clean, its relational probes included', () => {
  setSubscriptions({});
  expect(replayFailure(CONFIG, [...SCHEDULE, CONVERGENCE], 'bye-takes-arrival-replay')).toBeNull();
});
