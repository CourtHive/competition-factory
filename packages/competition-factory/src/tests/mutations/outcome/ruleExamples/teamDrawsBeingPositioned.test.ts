import { CLEAR, teamDraw } from './teamFreshDraw';
import type { TeamDraw } from './teamFreshDraw';
import POLICY_SCORING_DEFAULT from '@Fixtures/policies/POLICY_SCORING_DEFAULT';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and types
import { COMPLETED, DEFAULTED, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SCORE } from '@Constants/matchUpActionConstants';
import type { Entry } from '@Types/tournamentTypes';

/**
 * Team draws in which teams are still being placed.
 * By default a team match whose two teams are placed takes results while other places are empty. A scoring policy can
 * require every place of a structure to be filled first; it asks this only of the structures teams are entered into,
 * never of a structure that fills from the results of another.
 */

const allPlaces = (requireAllPositionsAssigned: boolean) => ({
  [POLICY_TYPE_SCORING]: { requireAllPositionsAssigned },
});

/** a draw of eight places with no team placed, and the call that places teams in the first structure */
function unplaced(policyDefinitions?: object, drawType?: string) {
  const draw = teamDraw({ drawSize: 8, drawType, drawProfile: { automated: false }, policyDefinitions });
  const { structure } = draw.structures()[0];
  const teams = (tournamentEngine.getEvent({ drawId: draw.drawId }).event?.entries ?? []).map(
    (entry: Entry) => entry.participantId,
  );
  const place = (drawPositions: number[]) => {
    for (const drawPosition of drawPositions) {
      const result = tournamentEngine.assignDrawPosition({
        participantId: teams[drawPosition - 1],
        structureId: structure.structureId,
        drawId: draw.drawId,
        drawPosition,
      });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
    }
  };
  const byes = (drawPositions: number[]) => {
    for (const drawPosition of drawPositions) {
      const result = tournamentEngine.assignDrawPositionBye({
        structureId: structure.structureId,
        drawId: draw.drawId,
        drawPosition,
      });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
    }
  };
  return { draw, place, byes };
}

const attach = (policyDefinitions: object) =>
  expect(tournamentEngine.attachPolicies({ policyDefinitions, allowReplacement: true }).success).toBe(true);
const finalists = (draw: TeamDraw, roundNumber = 2) =>
  draw
    .dual(roundNumber, 1)
    .sides?.map((side) => side.participantId)
    .filter(Boolean);
const offersScore = (draw: TeamDraw, matchUpId: string) =>
  !!tournamentEngine
    .matchUpActions({ drawId: draw.drawId, matchUpId })
    .validActions?.some((action: { type: string }) => action.type === SCORE);

describe('with no requirement that every place is filled', () => {
  it.each([
    ['no scoring policy', undefined],
    ['the default scoring policy', POLICY_SCORING_DEFAULT],
    ['a policy that does not require it', allPlaces(false)],
  ] as [string, object | undefined][])('%s: two placed teams play while six places are empty', (_label, policy) => {
    const { draw, place } = unplaced(policy);
    place([1, 2]);
    const dual = draw.dual(1, 1);
    expect(dual.readyToScore).toBe(true);
    expect(offersScore(draw, draw.line(dual, 1))).toBe(true);
    draw.playLines(dual, [1, 1]);
    expect(draw.kept(dual.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(finalists(draw)).toEqual([dual.sides?.[0].participantId]);
  });

  it('the result is the same whether the other teams are placed before or after it', () => {
    const early = unplaced();
    early.place([1, 2]);
    early.draw.playLines(early.draw.dual(1, 1), [2, 1, 2]);
    early.place([3, 4, 5, 6, 7, 8]);
    const playedFirst = early.draw.standing();

    const late = unplaced();
    late.place([1, 2, 3, 4, 5, 6, 7, 8]);
    late.draw.playLines(late.draw.dual(1, 1), [2, 1, 2]);
    expect(playedFirst).toStrictEqual(late.draw.standing());
  });
});

describe('with a policy that requires every place to be filled first', () => {
  it('a team match with empty places elsewhere is not ready to score and its lines are not offered a score', () => {
    const { draw, place } = unplaced(allPlaces(true));
    place([1, 2]);
    const dual = draw.dual(1, 1);
    expect(dual.readyToScore).toBeFalsy();
    expect(offersScore(draw, draw.line(dual, 1))).toBe(false);
  });

  it('a result is refused while a place is empty: on a line and on the team match', () => {
    const { draw, place } = unplaced(allPlaces(true));
    place([1, 2]);
    const dual = draw.dual(1, 1);
    expect(draw.refuse(draw.line(dual, 1), { winningSide: 1 }).error).toEqual(MISSING_ASSIGNMENTS);
    expect(draw.refuse(draw.line(dual, 1), { matchUpStatus: WALKOVER, winningSide: 1 }).error).toEqual(
      MISSING_ASSIGNMENTS,
    );
    expect(draw.refuse(dual.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }).error).toEqual(MISSING_ASSIGNMENTS);
    expect(draw.refuse(dual.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 }).error).toEqual(
      MISSING_ASSIGNMENTS,
    );
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  });

  it('a BYE fills a place: once every other place holds a team or a BYE the result is accepted', () => {
    const { draw, place, byes } = unplaced(allPlaces(true));
    place([1, 2, 3, 5, 7]);
    const dual = draw.dual(1, 1);
    draw.refuse(draw.line(dual, 1), { winningSide: 1 });
    byes([4, 6, 8]);
    draw.playLines(dual, [1, 1]);
    expect(draw.kept(dual.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  it('a clear stays allowed while places are empty', () => {
    const { draw, place } = unplaced();
    place([1, 2]);
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 1]);
    attach(allPlaces(true));
    draw.refuse(draw.line(dual, 3), { winningSide: 2 });

    draw.enter(draw.line(dual, 2), CLEAR);
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
    expect(finalists(draw)).toEqual([]);
    draw.enter(draw.line(dual, 1), CLEAR);
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(draw.kept(dual.matchUpId)).not.toHaveProperty('score');
  });

  it('a structure that fills from the results of another takes results while its places are still empty', () => {
    // eight teams, all placed; the losers of the first round meet again in a second structure
    const draw = teamDraw({
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      drawSize: 8,
      policyDefinitions: allPlaces(true),
    });
    const fed = draw.structures().find((structure) => structure.fedByLinks);
    expect(fed).toBeDefined();
    if (!fed) return;
    draw.playLines(draw.dual(1, 1), [1, 1]);
    draw.playLines(draw.dual(1, 2), [1, 1]);
    const places = draw.structures()[fed.index].positionAssignments;
    expect(places.filter((assignment) => assignment.participantId)).toHaveLength(2);
    expect(places.length).toBeGreaterThan(2);

    const meeting = draw.dual(1, 1, fed.index);
    expect(meeting.readyToScore).toBe(true);
    draw.playLines(meeting, [2, 2]);
    expect(draw.kept(meeting.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    const underThePolicy = draw.standing();

    // the same as without the policy
    const fresh = teamDraw({ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 });
    fresh.playLines(fresh.dual(1, 1), [1, 1]);
    fresh.playLines(fresh.dual(1, 2), [1, 1]);
    fresh.playLines(fresh.dual(1, 1, fed.index), [2, 2]);
    expect(underThePolicy).toStrictEqual(fresh.standing());
  });

  it('turning automatic scoring on, sent alone, goes through while places are empty', () => {
    const { draw, place } = unplaced();
    place([1, 2]);
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, { winningSide: 2 }, { disableAutoCalc: true });
    draw.playLines(dual, [1, 1]);
    expect(finalists(draw)).toEqual([dual.sides?.[1].participantId]);
    attach(allPlaces(true));

    draw.enter(dual.matchUpId, undefined, { enableAutoCalc: true });
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { scoreStringSide1: '2-0' },
    });
    expect(finalists(draw)).toEqual([dual.sides?.[0].participantId]);
  });
});
