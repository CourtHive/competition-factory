import {
  DRAW_ID,
  attachLineUps,
  cleared,
  enter,
  expectRefused,
  matchUpAt,
  newDraw,
  played,
  storedAt,
} from './callExamples';
import { afterEach, describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { CANNOT_CHANGE_OUTCOME, CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import { COMPLETED, DEAD_RUBBER, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * Results that are refused because of what already stands further on in the draw.
 */

afterEach(() => tournamentEngine.reset());

const first = { roundNumber: 1, roundPosition: 1 };
const second = { roundNumber: 1, roundPosition: 2 };
const final = { roundNumber: 2, roundPosition: 1 };

describe('a line of a team matchUp whose winner has played on', () => {
  const tieFormat = {
    collectionDefinitions: [
      {
        collectionId: 'singles',
        matchUpType: SINGLES,
        matchUpCount: 3,
        matchUpValue: 1,
        matchUpFormat: 'SET3-S:6/TB7',
      },
    ],
    winCriteria: { valueGoal: 2 },
  };
  const line = (where: typeof first, index: number) => matchUpAt(where).tieMatchUps[index].matchUpId;
  const sendLine = (where: typeof first, index: number, outcome: object) =>
    tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId: line(where, index), outcome });

  /** four teams; side 1 wins the first semifinal two lines to one, and a line of the final has been played */
  function playedOn() {
    newDraw({ eventType: TEAM, drawSize: 4, tieFormat });
    attachLineUps();
    expect(sendLine(first, 0, played(1))).toMatchObject({ success: true });
    expect(sendLine(first, 1, played(2)).success).toBe(true);
    expect(sendLine(first, 2, played(1)).success).toBe(true);
    expect(matchUpAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    for (const index of [0, 1]) expect(sendLine(second, index, played(1)).success).toBe(true);
    expect(sendLine(final, 0, played(1)).success).toBe(true);
  }

  it('is not corrected to a result that would give the team matchUp to the other team', () => {
    playedOn();
    expectRefused(() => sendLine(first, 2, played(2)), CANNOT_CHANGE_WINNING_SIDE);
    expectRefused(() => sendLine(first, 0, played(2)), CANNOT_CHANGE_WINNING_SIDE);
    expect(matchUpAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  it('is corrected when the team matchUp keeps its winner', () => {
    playedOn();
    expect(sendLine(first, 1, played(1)).success).toBe(true);
    expect(matchUpAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(matchUpAt(first).score.scoreStringSide1).toEqual('3-0');
  });

  it('is corrected once the line played in the final is cleared', () => {
    playedOn();
    expect(sendLine(final, 0, cleared).success).toBe(true);
    expect(sendLine(first, 2, played(2)).success).toBe(true);
    expect(matchUpAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  });
});

describe('a deciding matchUp that both finalists left without playing', () => {
  const main = (roundNumber: number, roundPosition = 1) => ({ structureName: 'Main', roundNumber, roundPosition });
  const backdraw = (roundNumber: number) => ({ structureName: 'Backdraw', roundNumber, roundPosition: 1 });
  const decider = { structureName: 'Decider', roundNumber: 1, roundPosition: 1 };

  /**
   * Four players, every matchUp played up to the final, and the final left by both finalists. The tournament says
   * that a double exit puts no BYE in the place of the player it would have sent on.
   */
  function closedFinal() {
    const policyDefinitions = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
    newDraw({ drawType: DOUBLE_ELIMINATION, drawSize: 4 }, { policyDefinitions });
    for (const where of [main(1, 1), main(1, 2), backdraw(1), main(2), backdraw(2)]) enter(where, played(1));
    expect(matchUpAt(main(3)).sides.filter((side: any) => side.participantId)).toHaveLength(2);
    enter(main(3), { matchUpStatus: DOUBLE_WALKOVER });
  }

  it('is closed without a result and holds nobody', () => {
    closedFinal();
    const kept = storedAt(decider);
    expect(kept.matchUpStatus).toEqual(DEAD_RUBBER);
    expect(kept.winningSide).toBeUndefined();
    expect(kept).not.toHaveProperty('score');
    expect(matchUpAt(decider).sides.filter((side: any) => side.participantId)).toEqual([]);
  });

  it.each([
    ['a winner', { winningSide: 1 }],
    ['a played result', played(1)],
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
  ])('takes no result: %s is refused', (_, outcome) => {
    closedFinal();
    const { matchUpId } = matchUpAt(decider);
    expectRefused(
      () => tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome }),
      CANNOT_CHANGE_OUTCOME,
    );
  });

  it('opens again when the final is cleared', () => {
    closedFinal();
    enter(main(3), cleared);
    expect(storedAt(decider).matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(storedAt(main(3)).matchUpStatus).toEqual(TO_BE_PLAYED);
  });
});
