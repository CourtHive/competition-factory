import { CLEAR, officialDecision, plain, teamDraw, twoSingles } from './teamFreshDraw';
import type { TeamDraw } from './teamFreshDraw';
import { describe, expect, it } from 'vitest';

// constants and types
import { COMPLETED, IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

/**
 * Team matches whose result is entered by hand (automatic scoring switched off on that team match).
 * Each example uses a draw of four teams; a team match has three singles lines unless the example says two.
 */

/** side 2 wins 2-0, declared on the team match itself */
const byHand: MatchUpOutcome = {
  matchUpStatus: COMPLETED,
  winningSide: 2,
  score: {
    sets: [{ setNumber: 1, side1Score: 0, side2Score: 2, winningSide: 2 }],
    scoreStringSide1: '0-2',
    scoreStringSide2: '2-0',
  },
};
const manual = { disableAutoCalc: true };

const teamResult = (draw: TeamDraw, matchUpId: string) => {
  const { matchUpStatus, winningSide, score } = draw.kept(matchUpId);
  return plain({ matchUpStatus, winningSide, score });
};
const finalists = (draw: TeamDraw) =>
  draw
    .dual(2, 1)
    .sides?.map((side) => side.participantId)
    .filter(Boolean);

describe('a team result entered by hand stays', () => {
  it('whatever is entered, corrected or cleared on its lines afterwards', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, byHand, manual);
    const declared = teamResult(draw, dual.matchUpId);
    expect(declared).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2, score: { scoreStringSide1: '0-2' } });
    const advanced = finalists(draw);
    expect(advanced).toEqual([dual.sides?.[1].participantId]);

    const steps: [line: number, outcome: MatchUpOutcome][] = [
      [1, { winningSide: 1 }],
      [1, { winningSide: 2 }],
      [1, { winningSide: 1 }],
      [2, { winningSide: 1 }],
      [3, { winningSide: 1 }],
      [3, CLEAR],
    ];
    for (const [n, outcome] of steps) {
      draw.enter(draw.line(dual, n), outcome);
      expect(teamResult(draw, dual.matchUpId)).toStrictEqual(declared);
      expect(finalists(draw)).toEqual(advanced);
    }
    expect([1, 2, 3].map((n) => draw.kept(draw.line(dual, n)).winningSide)).toEqual([1, 1, undefined]);
    const played = draw.standing();

    // the same as a draw in which the result by hand and the two standing lines are all that was entered
    const fresh = teamDraw();
    fresh.enter(fresh.dual(1, 1).matchUpId, byHand, manual);
    fresh.playLines(fresh.dual(1, 1), [1, 1]);
    expect(played).toStrictEqual(fresh.standing());
  });

  it('when a few lines are entered and then backed out: it can be the only result ever entered', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, byHand, manual);
    draw.playLines(dual, [1, 1]);
    draw.enter(draw.line(dual, 2), CLEAR);
    draw.enter(draw.line(dual, 1), CLEAR);
    const backedOut = draw.standing();

    const fresh = teamDraw();
    fresh.enter(fresh.dual(1, 1).matchUpId, byHand, manual);
    expect(backedOut).toStrictEqual(fresh.standing());
  });

  it('in a group, where the standings follow the result by hand and not the lines', () => {
    const draw = teamDraw({ drawType: ROUND_ROBIN });
    const dual = draw.groupDual([1, 2]);
    draw.enter(dual.matchUpId, byHand, manual);
    const tallies = () => draw.standing().standings[0].tallies.map((t: any) => t.tally?.matchUpsWon ?? 0);
    const declared = tallies();
    expect(declared.slice(0, 2)).toEqual([0, 1]);
    draw.playLines(dual, [1, 1, 1]);
    expect(teamResult(draw, dual.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(tallies()).toEqual(declared);
  });

  it('until automatic scoring is turned back on, which hands the decision to the lines', () => {
    const draw = teamDraw({ drawType: ROUND_ROBIN });
    const dual = draw.groupDual([1, 2]);
    draw.enter(dual.matchUpId, byHand, manual);
    draw.playLines(dual, [1, 1]);
    draw.enter(dual.matchUpId, undefined, { enableAutoCalc: true });
    expect(teamResult(draw, dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { scoreStringSide1: '2-0' },
    });
    const handedOver = draw.standing();

    const fresh = teamDraw({ drawType: ROUND_ROBIN });
    fresh.playLines(fresh.groupDual([1, 2]), [1, 1]);
    expect(handedOver).toStrictEqual(fresh.standing());
  });
});

describe('a result by hand that switches automatic scoring off', () => {
  it.each([
    ['no line played', [], undefined],
    ['one line played', [1], '1-0'],
    ['the lines level', [1, 2], '1-1'],
    ['the lines giving the other team the win', [1, 1], '2-0'],
  ] as [string, number[], string | undefined][])('is accepted with %s', (_label, winners, tally) => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, winners);
    expect(draw.kept(dual.matchUpId).score?.scoreStringSide1).toBe(tally);
    const lines = () => [1, 2, 3].map((n) => teamResult(draw, draw.line(dual, n)));
    const before = lines();

    draw.enter(dual.matchUpId, byHand, manual);
    expect(teamResult(draw, dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 2,
      score: { scoreStringSide1: '0-2', scoreStringSide2: '2-0' },
    });
    expect(lines()).toStrictEqual(before);
    expect(finalists(draw)).toEqual([dual.sides?.[1].participantId]);
  });

  it('a winner alone, with no score, is accepted the same way', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 1]);
    draw.enter(dual.matchUpId, { winningSide: 2 }, manual);
    expect(teamResult(draw, dual.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(finalists(draw)).toEqual([dual.sides?.[1].participantId]);
  });
});

describe('a score sent without sets is laid over the tally the team match holds', () => {
  const decided = (score: object): MatchUpOutcome => ({ matchUpStatus: COMPLETED, winningSide: 2, score }) as any;

  it.each([
    ['a decision alone', { overtime: officialDecision }],
    [
      'a decision with the two score strings',
      { overtime: officialDecision, scoreStringSide1: '1-1', scoreStringSide2: '1-1' },
    ],
  ] as [string, object][])('%s keeps the level tally and adds the decision and the winner', (_label, score) => {
    const draw = teamDraw({ tieFormat: twoSingles });
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 2]);
    const held = draw.kept(dual.matchUpId);
    expect(held).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-1' } });
    const tally = (held.score?.sets ?? []).map(({ side1Score, side2Score }) => [side1Score, side2Score]);
    expect(tally).toEqual([[1, 1]]);

    draw.enter(dual.matchUpId, decided(score), manual);
    const after = draw.kept(dual.matchUpId);
    expect(after).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 2,
      score: { scoreStringSide1: '1-1', scoreStringSide2: '1-1', overtime: officialDecision },
    });
    expect((after.score?.sets ?? []).map(({ side1Score, side2Score }) => [side1Score, side2Score])).toEqual(tally);
    expect(finalists(draw)).toEqual([dual.sides?.[1].participantId]);
  });

  it('in a group, the lines the tally came from still count in the standings', () => {
    const draw = teamDraw({ drawType: ROUND_ROBIN, tieFormat: twoSingles });
    const dual = draw.groupDual([1, 2]);
    draw.playLines(dual, [1, 2]);
    draw.enter(dual.matchUpId, decided({ overtime: officialDecision }), manual);
    const [first, second] = draw.standing().standings[0].tallies.map((t: any) => t.tally);
    expect(first).toMatchObject({ matchUpsLost: 1, tieMatchUpsWon: 1, tieMatchUpsLost: 1 });
    expect(second).toMatchObject({ matchUpsWon: 1, tieMatchUpsWon: 1, tieMatchUpsLost: 1 });
  });
});

describe('clearing a result by hand while turning automatic scoring back on', () => {
  /** side 1 wins the first team match by hand; `lineWinner` wins two of its lines */
  function byHandThenLines(lineWinner: number) {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, { winningSide: 1 }, manual);
    draw.playLines(dual, [lineWinner, lineWinner]);
    return { draw, dual };
  }

  it.each([
    ['the same team', 1],
    ['the other team', 2],
  ] as const)('is refused once the winner has played on, also when the lines give %s the win', (_label, lineWinner) => {
    const { draw, dual } = byHandThenLines(lineWinner);
    draw.enter(draw.dual(1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    const final = draw.dual(2, 1);
    expect(final.sides?.filter((side) => side.participantId)).toHaveLength(2);
    draw.enter(draw.line(final, 1), { winningSide: 1 });
    draw.refuse(dual.matchUpId, CLEAR, { enableAutoCalc: true });
    expect(draw.kept(dual.matchUpId).winningSide).toBe(1);
  });

  it.each([1, 2])('is accepted while nobody has played on: the lines then give side %i the result', (lineWinner) => {
    const { draw, dual } = byHandThenLines(lineWinner);
    draw.enter(dual.matchUpId, CLEAR, { enableAutoCalc: true });
    expect(draw.kept(dual.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: lineWinner });
    const cleared = draw.standing();

    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [lineWinner, lineWinner]);
    expect(cleared).toStrictEqual(fresh.standing());
  });
});
