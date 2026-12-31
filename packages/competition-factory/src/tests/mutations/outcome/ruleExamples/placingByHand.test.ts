import {
  DRAW_ID,
  cleared,
  enter,
  expectRefused,
  matchUpAt,
  matchUps,
  newDraw,
  played,
  standing,
  standingOfNewDraw,
  structureNamed,
} from './callExamples';
import { afterEach, describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';

// constants
import {
  ARRIVED_FROM_RESULT,
  BYE_ADVANCEMENT_PLAYED,
  PARTICIPANT_DUE,
} from '@Query/drawDefinition/positionActionRefusal';
import { FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * Placing, moving and removing participants by hand once results have been entered. A placement that would
 * contradict a result that stands is refused and names what to clear first. Results are never undone silently.
 */

afterEach(() => tournamentEngine.reset());

const main = (roundNumber: number, roundPosition: number) => ({ structureName: 'Main', roundNumber, roundPosition });
const seat = (drawPosition: number) => ({
  structureId: structureNamed('Consolation').structureId,
  drawId: DRAW_ID,
  drawPosition,
});
const assignment = (structureName: string, drawPosition: number) =>
  structureNamed(structureName).positionAssignments.find((held: any) => held.drawPosition === drawPosition);
const losersDraw = { drawType: FIRST_ROUND_LOSER_CONSOLATION };

describe('a move that would contradict a result is refused and names what to clear first', () => {
  const swap = () =>
    tournamentEngine.swapDrawPositionAssignments({
      structureId: structureNamed('Main').structureId,
      drawPositions: [1, 7],
      drawId: DRAW_ID,
    });

  it('refuses to swap two players whose first matchUps are decided', () => {
    newDraw({ ...losersDraw, drawSize: 16 });
    enter(main(1, 4), played(1));
    enter(main(1, 1), played(2));
    const decided = [matchUpAt(main(1, 1)).matchUpId, matchUpAt(main(1, 4)).matchUpId];
    const refused = expectRefused(swap, CONTRADICTORY_POSITION_ACTION);
    const named: string[] = refused.context.mustClear.map((entry: any) => entry.matchUpId);
    expect(named.length).toBeGreaterThan(0);
    for (const matchUpId of named) expect(decided).toContain(matchUpId);
    // clearing what was named is enough
    for (const matchUpId of named)
      expect(tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome: cleared }).success).toBe(true);
    expect(swap().success).toBe(true);
  });

  it('makes the same swap while neither of them has played', () => {
    newDraw({ ...losersDraw, drawSize: 16 });
    const before = [1, 7].map((drawPosition) => assignment('Main', drawPosition).participantId);
    expect(swap().success).toBe(true);
    expect([7, 1].map((drawPosition) => assignment('Main', drawPosition).participantId)).toEqual(before);
  });

  it('makes the swap once the results named are cleared', () => {
    newDraw({ ...losersDraw, drawSize: 16 });
    enter(main(1, 4), played(1));
    enter(main(1, 1), played(2));
    enter(main(1, 4), cleared);
    enter(main(1, 1), cleared);
    expect(swap().success).toBe(true);
  });
});

describe('a place that an undecided matchUp will fill is not filled by hand', () => {
  it('refuses a BYE on a place two losers are still owed, naming the matchUps that owe them', () => {
    newDraw(losersDraw);
    const owed = [matchUpAt(main(1, 1)).matchUpId, matchUpAt(main(1, 2)).matchUpId].sort();
    const refused = expectRefused(() => tournamentEngine.assignDrawPositionBye(seat(1)), CONTRADICTORY_POSITION_ACTION);
    expect(refused.context.reservedFor.map((entry: any) => entry.matchUpId).sort()).toEqual(owed);
    // the results the place was kept for are entered as on any draw
    enter(main(1, 1), played(1));
    enter(main(1, 2), played(1));
    expect([1, 2].every((drawPosition) => assignment('Consolation', drawPosition).participantId)).toBe(true);
  });

  it('takes a BYE on a place that no matchUp owes anyone any more', () => {
    newDraw(losersDraw);
    enter(main(1, 1), { matchUpStatus: DOUBLE_WALKOVER });
    const open = [1, 2].find((drawPosition) => {
      const held = assignment('Consolation', drawPosition);
      return !held.participantId && !held.bye;
    });
    expect(open).toBeDefined();
    expect(tournamentEngine.assignDrawPositionBye(seat(open as number)).success).toBe(true);
    enter(main(1, 2), played(1));
  });

  it('lets a player who loses a first matchUp in the second round take the place of a BYE put there by hand', () => {
    newDraw({ drawType: FIRST_MATCH_LOSER_CONSOLATION, participantsCount: 6 });
    // the player at the top of the draw has a BYE in the first round, so the second round holds their first matchUp
    const throughBye = matchUpAt(main(1, 1)).sides.find((side: any) => side.participantId).participantId;
    expect(matchUpAt(main(1, 1)).sides.some((side: any) => side.bye)).toBe(true);
    const fed = matchUpAt({ structureName: 'Consolation', roundNumber: 2, roundPosition: 1 });
    const lowest = Math.min(...fed.drawPositions.filter(Boolean));
    expect(tournamentEngine.assignDrawPositionBye(seat(lowest)).success).toBe(true);
    expect(assignment('Consolation', lowest).bye).toBe(true);
    enter(main(1, 2), played(1));
    const top = matchUpAt(main(2, 1));
    const losing = top.sides.find((side: any) => side.participantId === throughBye).sideNumber;
    enter(main(2, 1), played((3 - losing) as 1 | 2));
    const taken = assignment('Consolation', lowest);
    expect(taken.participantId).toEqual(throughBye);
    expect(taken.bye).toBeUndefined();
  });
});

describe('a player still playing in one part of a draw is not placed by hand in another', () => {
  it('refuses to place the winner of a first matchUp in the consolation, naming the matchUp they are due in', () => {
    newDraw(losersDraw);
    enter(main(1, 1), { matchUpStatus: DOUBLE_WALKOVER });
    enter(main(1, 3), played(1));
    const winner = matchUpAt(main(1, 3)).sides.find((side: any) => side.sideNumber === 1).participantId;
    const free = [1, 2].find((drawPosition) => {
      const held = assignment('Consolation', drawPosition);
      return !held.participantId && !held.bye;
    }) as number;
    const refused = expectRefused(
      () => tournamentEngine.assignDrawPosition({ ...seat(free), participantId: winner }),
      CONTRADICTORY_POSITION_ACTION,
    );
    expect(refused.context.reservedFor).toEqual([
      expect.objectContaining({ reason: PARTICIPANT_DUE, participantId: winner, roundNumber: 2, roundPosition: 2 }),
    ]);
  });
});

describe('a BYE is not moved away once the player beside it has played on', () => {
  it('refuses the swap until the result played beyond the BYE is cleared', () => {
    newDraw({ participantsCount: 7 });
    const byePosition = structureNamed('Main').positionAssignments.find((held: any) => held.bye).drawPosition;
    const beside = matchUps().find(
      (matchUp) => matchUp.roundNumber === 1 && matchUp.drawPositions.includes(byePosition),
    );
    const feeder = matchUps().find(
      (matchUp) =>
        matchUp.roundNumber === 1 &&
        matchUp.matchUpId !== beside.matchUpId &&
        matchUp.winnerMatchUpId === beside.winnerMatchUpId,
    );
    enter(feeder, played(1));
    const next = matchUps().find((matchUp) => matchUp.matchUpId === beside.winnerMatchUpId);
    enter(next, played(1));
    const other = structureNamed('Main').positionAssignments.find(
      (held: any) => held.participantId && Math.abs(held.drawPosition - byePosition) > 3,
    ).drawPosition;
    const swap = () =>
      tournamentEngine.swapDrawPositionAssignments({
        structureId: structureNamed('Main').structureId,
        drawPositions: [byePosition, other],
        drawId: DRAW_ID,
      });
    const refused = expectRefused(swap, CONTRADICTORY_POSITION_ACTION);
    expect(refused.context.mustClear).toEqual([
      expect.objectContaining({ matchUpId: next.matchUpId, reason: BYE_ADVANCEMENT_PLAYED }),
    ]);
    enter(next, cleared);
    expect(swap().success).toBe(true);
  });
});

describe('a player who arrived from a result stays while that result stands', () => {
  it('refuses to remove a loser from the consolation until the result that sent them is cleared', () => {
    newDraw(losersDraw);
    enter(main(1, 1), played(1));
    const arrived = structureNamed('Consolation').positionAssignments.find(
      (held: any) => held.participantId,
    ).drawPosition;
    const refused = expectRefused(
      () => tournamentEngine.removeDrawPositionAssignment(seat(arrived)),
      CONTRADICTORY_POSITION_ACTION,
    );
    expect(refused.context.mustClear).toEqual([
      expect.objectContaining({ matchUpId: matchUpAt(main(1, 1)).matchUpId, reason: ARRIVED_FROM_RESULT }),
    ]);
    enter(main(1, 1), cleared);
    expect(assignment('Consolation', arrived).participantId).toBeUndefined();
    expect(tournamentEngine.removeDrawPositionAssignment(seat(arrived)).success).toBe(true);
  });

  it('refuses to swap two losers in the consolation while the results that sent them stand', () => {
    newDraw(losersDraw);
    for (const roundPosition of [1, 2, 3, 4]) enter(main(1, roundPosition), played(1));
    const refused = expectRefused(
      () =>
        tournamentEngine.swapDrawPositionAssignments({
          structureId: structureNamed('Consolation').structureId,
          drawPositions: [1, 3],
          drawId: DRAW_ID,
        }),
      CONTRADICTORY_POSITION_ACTION,
    );
    expect(refused.context.mustClear).toHaveLength(2);
    expect(refused.context.mustClear.every((entry: any) => entry.reason === ARRIVED_FROM_RESULT)).toBe(true);
  });
});

describe('a loser may decline the consolation', () => {
  /** the loser of the first matchUp is replaced in the consolation by a BYE */
  function declined() {
    newDraw(losersDraw);
    enter(main(1, 1), played(1));
    enter(main(1, 2), played(1));
    const loser = matchUpAt(main(1, 1)).sides.find((side: any) => side.sideNumber === 2).participantId;
    const { drawPosition } = structureNamed('Consolation').positionAssignments.find(
      (held: any) => held.participantId === loser,
    );
    const removed = tournamentEngine.removeDrawPositionAssignment({ ...seat(drawPosition), replaceWithBye: true });
    expect(removed.success).toBe(true);
    return { loser, drawPosition };
  }

  it('puts a BYE in their place and records who declined', () => {
    const { loser, drawPosition } = declined();
    expect(assignment('Consolation', drawPosition)).toMatchObject({
      declinedMatchUpId: matchUpAt(main(1, 1)).matchUpId,
      declinedParticipantId: loser,
      bye: true,
    });
  });

  it('keeps the decline when the score is corrected and the winner stays', () => {
    const { loser, drawPosition } = declined();
    enter(main(1, 1), {
      ...played(1),
      score: {
        sets: [
          { setNumber: 1, side1Score: 6, side2Score: 0, winningSide: 1 },
          { setNumber: 2, side1Score: 6, side2Score: 0, winningSide: 1 },
        ],
      },
    });
    expect(assignment('Consolation', drawPosition)).toMatchObject({ bye: true, declinedParticipantId: loser });
  });

  it('drops the decline when the result is cleared, and the draw reads as one that never held it', () => {
    const { drawPosition } = declined();
    enter(main(1, 1), cleared);
    const held = assignment('Consolation', drawPosition);
    expect(held.bye).toBeUndefined();
    expect(held.participantId).toBeUndefined();
    expect(held.declinedParticipantId).toBeUndefined();
    const afterClear = standing();
    expect(afterClear).toStrictEqual(standingOfNewDraw(losersDraw, [[main(1, 2), played(1)]]));
  });

  it('drops the decline when the winner is reversed, and the new loser takes the place', () => {
    const { drawPosition } = declined();
    const winner = matchUpAt(main(1, 1)).sides.find((side: any) => side.sideNumber === 1).participantId;
    enter(main(1, 1), played(2));
    const held = assignment('Consolation', drawPosition);
    expect(held.participantId).toEqual(winner);
    expect(held.bye).toBeUndefined();
    expect(held.declinedParticipantId).toBeUndefined();
    const afterReversal = standing();
    expect(afterReversal).toStrictEqual(
      standingOfNewDraw(losersDraw, [
        [main(1, 1), played(2)],
        [main(1, 2), played(1)],
      ]),
    );
  });
});
