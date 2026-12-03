import { observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';
import path from 'path';
import fs from 'fs';

/**
 * A SEAT THAT EMPTIES IS READ IN THE STATE IT LEAVES, NOT THE ONE IT REPLACES (census run-17 baseline F2
 * ERROR_IMPLIES_NO_MUTATION, DOUBLE_ELIMINATION 16/14 seed 20751564, `ERR_EXISTING_POSITION_ASSIGNMENT`).
 *
 * `Main|2|4`'s walkover is entered while its side 1 still awaits the winner of `Main|1|7`: the exit is pending, with no
 * winningSide, and its loser, dp 16, is not yet sent on. When `Main|1|7`'s winner arrives the walkover is decided for
 * the arrival, and the loser, dp 7 in the Backdraw, is carried past `Backdraw|2|4`'s BYE into `Backdraw|3|2` on side
 * 2, where the walkover waits, pending, for whoever reaches side 1.
 *
 * `Main|1|5`'s double walkover sends dp 12 past `Backdraw|2|3`'s BYE into that side and it is decided for dp 12; two
 * positions sort ascending, so dp 7 moves to side 1 and the award to dp 12 is `winningSide: 2`. `Main|1|4` re-scored
 * takes dp 12 back: dp 7 returns to side 2 and the walkover is pending again, with no winningSide. It once stayed
 * `winningSide: 2`, now naming dp 7, the participant the walkover was against: the lone position's side was read
 * through a round profile built from the stored `[7, 12]` the write was replacing. The next arrival then advanced dp 12
 * into a seat dp 7 already held, and was refused after the draw had changed.
 *
 * Then `Main|1|2`'s walkover sends a second carrier into `Backdraw|2|4`, converging with dp 7 into a double walkover
 * whose produced walkover in `Backdraw|3|2` is pending over two empty seats, and `Backdraw|1|3`'s winner, dp 12,
 * arrives and is decided for it, advancing to `Backdraw|4|2`.
 */

const FIXTURE = path.join(__dirname, '../../fixtures/exitPropagation/aSeatThatEmptiesReadsItsOwnSide20751564.json');
const { config } = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const SCHEDULE = [
  { at: 'Main|1|2', outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
  { at: 'Main|2|4', outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
  { at: 'Main|1|7', outcome: { winningSide: 1 } },
  { at: 'Main|1|3', outcome: { winningSide: 2 } },
  { at: 'Main|1|4', outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 } },
  { at: 'Main|1|5', outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } },
  { at: 'Main|1|4', outcome: { winningSide: 1 } },
  { at: 'Main|1|2', outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
  { at: 'Backdraw|1|3', outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } },
];

const PHASES: Record<number, (at: (where: string) => any) => void> = {
  1: (at) => {
    const pending = at('Main|2|4');
    expect(pending.matchUpStatus).toEqual('WALKOVER');
    expect(pending.winningSide).toBeUndefined();
    expect(pending.drawPositions).toEqual([16]);
    expect(at('Backdraw|3|2').drawPositions).toEqual([7]);
    expect(at('Backdraw|3|2').sides.every((side: any) => !side.participantId)).toEqual(true);
  },
  2: (at) => {
    const decided = at('Main|2|4');
    expect(decided.winningSide).toEqual(1);
    expect(decided.drawPositions).toEqual([13, 16]);
    const carried = at('Backdraw|3|2');
    expect(carried.matchUpStatus).toEqual('WALKOVER');
    expect(carried.winningSide).toBeUndefined();
    expect(carried.sides.map((side: any) => side.drawPosition)).toEqual([undefined, 7]);
  },
  5: (at) => {
    const won = at('Backdraw|3|2');
    expect(won.drawPositions).toEqual([7, 12]);
    expect(won.winningSide).toEqual(2);
    expect(Object.keys(won.sideExitProvenance)).toEqual(['1']);
  },
  6: (at) => {
    const emptied = at('Backdraw|3|2');
    expect(emptied.matchUpStatus).toEqual('WALKOVER');
    expect(emptied.drawPositions).toEqual([7]);
    expect(emptied.sides.map((side: any) => side.drawPosition)).toEqual([undefined, 7]);
    expect(emptied.winningSide).toBeUndefined();
    expect(Object.keys(emptied.sideExitProvenance)).toEqual(['2']);
  },
  7: (at) => {
    expect(at('Backdraw|2|4').matchUpStatus).toEqual('DOUBLE_WALKOVER');
    const produced = at('Backdraw|3|2');
    expect(produced.matchUpStatus).toEqual('WALKOVER');
    expect(produced.winningSide).toBeUndefined();
    expect(produced.drawPositions ?? []).toEqual([]);
  },
  8: (at) => {
    const decided = at('Backdraw|3|2');
    expect(decided.drawPositions).toEqual([12]);
    expect(decided.winningSide).toEqual(1);
    expect(at('Backdraw|4|2').drawPositions).toContain(12);
  },
};

it('a pending award empties back to pending when the position it was decided for is taken back', () => {
  expect(config.seed).toEqual(20751564);
  setSubscriptions({});
  const drawId = 'seat-empties';
  expect(prepareDraw(config, drawId)).toBe(true);
  const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const at = (where: string) => matchUps().find((matchUp) => coordinate(matchUp) === where);

  SCHEDULE.forEach(({ at: where, outcome }, index) => {
    const observed = observeMutation({
      propagateExitStatus: config.propagateExitStatus,
      matchUpId: at(where).matchUpId,
      outcome,
      drawId,
    });
    expect(observed.error).toBeUndefined();
    expect(observed.thrown).toBeUndefined();
    expect(observed.invariantViolations ?? []).toEqual([]);
    PHASES[index]?.(at);
  });
});
