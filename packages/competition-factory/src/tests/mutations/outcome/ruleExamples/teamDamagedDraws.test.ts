import { CLEAR, editStoredDraw, storedMatchUps, teamDraw } from './teamFreshDraw';
import type { TeamDraw } from './teamFreshDraw';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and types
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { INVALID_VALUES, MISSING_DRAW_POSITION } from '@Constants/errorConditionConstants';
import type { DrawLink, MatchUp } from '@Types/tournamentTypes';

/**
 * Team draws whose stored record was changed outside the engine, so that it holds something no sequence of calls
 * produces. A new result that depends on the damaged part is refused before anything is written; clears keep working.
 * Each example builds a sound draw through calls, then edits the stored record by hand and loads it again.
 */

const find = (matchUps: MatchUp[], matchUpId: string) => {
  const found = matchUps.find((m) => m.matchUpId === matchUpId);
  if (!found) throw new Error('no match ' + matchUpId);
  return found;
};
const positions = (draw: TeamDraw, matchUpId: string) => draw.kept(matchUpId).drawPositions?.filter(Boolean);

describe('a team match that holds three places', () => {
  /** the first team match is won by its second team, the other by its first; the final is given a third place */
  function overfullFinal() {
    const draw = teamDraw();
    const [first, second] = [draw.dual(1, 1), draw.dual(1, 2)];
    draw.playLines(first, [2, 2]);
    draw.playLines(second, [1, 1]);
    const final = draw.dual(2, 1);
    const sound = positions(draw, final.matchUpId) ?? [];
    expect(sound).toHaveLength(2);
    const stray = first.drawPositions?.find((position) => !sound.includes(position));
    editStoredDraw(draw.drawId, (stored) => {
      const structure = stored.structures?.[0];
      if (!structure || !stray) throw new Error('no structure');
      find(storedMatchUps(structure), final.matchUpId).drawPositions = [...sound, stray].sort((a, b) => a - b);
    });
    expect(positions(draw, final.matchUpId)).toHaveLength(3);
    return { draw, first, second, final };
  }

  it('takes no result: on the team match or on one of its lines, with nothing written', () => {
    const { draw, final } = overfullFinal();
    draw.refuse(draw.line(final, 1), { winningSide: 1 });
    draw.refuse(draw.line(final, 1), { matchUpStatus: WALKOVER, winningSide: 2 });
    draw.refuse(final.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    draw.refuse(final.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    draw.refuse(final.matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
  });

  it('clearing the line that decided the other feeding match still works, and leaves the final two places', () => {
    const { draw, second, final } = overfullFinal();
    draw.enter(draw.line(second, 2), CLEAR);
    expect(positions(draw, final.matchUpId)).toHaveLength(2);
    expect(positions(draw, final.matchUpId)).not.toContain(second.drawPositions?.[0]);
  });
});

describe('three team matches that all send their winner to one team match', () => {
  /** eight teams; the third first-round match is edited to send its winner where the first two send theirs */
  function threeFeeders() {
    const draw = teamDraw({ drawSize: 8 });
    const feeders = [1, 2, 3].map((roundPosition) => draw.dual(1, roundPosition).matchUpId);
    const receiver = draw.dual(2, 1).matchUpId;
    editStoredDraw(draw.drawId, (stored) => {
      const structure = stored.structures?.[0];
      if (!structure) throw new Error('no structure');
      find(storedMatchUps(structure), feeders[2]).winnerMatchUpId = receiver;
    });
    return { draw, feeders, receiver };
  }

  it.each([false, true])(
    'a double exit on one of them is refused whole, naming the three and where they send (force %s)',
    (force) => {
      const { draw, feeders, receiver } = threeFeeders();
      const result = draw.refuse(
        feeders[0],
        { matchUpStatus: DOUBLE_WALKOVER },
        { propagateExitStatus: true, ...(force && { force }) },
      );
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.info).toContain(receiver);
      for (const feeder of feeders) expect(result.info).toContain(feeder);
    },
  );
});

describe('a BYE sent to a side for which the receiving team match lists no place', () => {
  /**
   * Eight teams in four structures. The first round of the first structure is played, and one team match of the
   * structure its losers go to; that match's loser is placed in a third structure. The third structure is then
   * edited to hold only that one place.
   */
  function trimmedReceiver(trimmed: boolean) {
    const draw = teamDraw({ drawSize: 8, drawType: COMPASS });
    const stored = tournamentEngine.getEvent({ drawId: draw.drawId }).drawDefinition;
    const structures = draw.structures();
    const index = (structureId: string) => structures.findIndex((s) => s.structure.structureId === structureId);
    const links: DrawLink[] = stored?.links ?? [];
    const firstLosers = links.find((link) => index(link.source.structureId) === 0 && link.source.roundNumber === 1);
    const second = index(firstLosers?.target.structureId ?? '');
    const third = index(links.find((link) => index(link.source.structureId) === second)?.target.structureId ?? '');
    expect(second).toBeGreaterThan(0);
    expect(third).toBeGreaterThan(0);

    for (const roundPosition of [1, 2, 3, 4]) draw.playLines(draw.dual(1, roundPosition), [1, 1]);
    draw.playLines(draw.dual(1, 1, second), [1, 1]);
    if (trimmed) {
      editStoredDraw(draw.drawId, (edited) => {
        const structure = edited.structures?.[third];
        if (!structure || !('positionAssignments' in structure)) throw new Error('no structure');
        const kept = (structure.positionAssignments ?? []).filter((assignment) => assignment.participantId);
        expect(kept).toHaveLength(1);
        structure.positionAssignments = kept;
        for (const matchUp of structure.matchUps ?? []) matchUp.drawPositions = [kept[0].drawPosition];
      });
    }
    return { draw, source: draw.dual(1, 2, second), third };
  }
  const placed = (draw: TeamDraw, third: number) => draw.structures()[third].positionAssignments;

  it.each([false, true])('is refused, and nothing is written (carrying the exit: %s)', (propagateExitStatus) => {
    const { draw, source, third } = trimmedReceiver(true);
    const result = draw.refuse(source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, { propagateExitStatus });
    expect(result.error).toEqual(MISSING_DRAW_POSITION);
    for (const assignment of placed(draw, third)) expect(Number.isInteger(assignment.drawPosition)).toBe(true);
  });

  it('is placed where the receiving team match lists the place', () => {
    const { draw, source, third } = trimmedReceiver(false);
    draw.enter(source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    expect(placed(draw, third).filter((assignment) => assignment.bye)).toHaveLength(1);
    for (const assignment of placed(draw, third)) expect(Number.isInteger(assignment.drawPosition)).toBe(true);
  });
});

describe('a saved record in which a BYE "won" its team match', () => {
  /**
   * Eight places and six teams, so two first-round team matches are a team against a BYE. The team match beside one
   * of them is a double walkover. The record is then edited to what such a saved record holds: a line of the BYE match
   * given to the BYE side, that match completed with the BYE side as winner, and both of its places kept in the
   * next two rounds.
   */
  function byeThatWon() {
    const draw = teamDraw({
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      drawProfile: { participantsCount: 6 },
      drawSize: 8,
    });
    const entered = draw.structures()[0].structure.structureId;
    const bye = draw
      .teamMatchUps()
      .find((m) => m.structureId === entered && m.roundNumber === 1 && m.matchUpStatus === BYE);
    if (!bye?.roundPosition) throw new Error('no BYE');
    const beside = draw.dual(1, bye.roundPosition % 2 ? bye.roundPosition + 1 : bye.roundPosition - 1);
    const next = draw.dual(2, Math.ceil(bye.roundPosition / 2));
    const last = draw.dual(3, 1);
    draw.enter(beside.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    const byeSide = bye.sides?.find((side) => side.bye)?.sideNumber ?? 0;
    const line = draw.line(bye, 3);
    const both = draw.kept(bye.matchUpId).drawPositions;
    const tally = byeSide === 2 ? [0, 1] : [1, 0];
    editStoredDraw(draw.drawId, (stored) => {
      const structure = stored.structures?.[0];
      if (!structure) throw new Error('no structure');
      const matchUps = storedMatchUps(structure);
      const won = find(matchUps, bye.matchUpId);
      Object.assign(find(won.tieMatchUps ?? [], line), {
        score: { scoreStringSide1: '', scoreStringSide2: '' },
        matchUpStatus: WALKOVER,
        winningSide: byeSide,
      });
      Object.assign(won, {
        score: {
          sets: [{ side1Score: tally[0], side2Score: tally[1] }],
          scoreStringSide1: tally.join('-'),
          scoreStringSide2: [...tally].reverse().join('-'),
        },
        matchUpStatus: 'COMPLETED',
        winningSide: byeSide,
      });
      find(matchUps, next.matchUpId).drawPositions = both;
      Object.assign(find(matchUps, last.matchUpId), { drawPositions: both, matchUpStatus: BYE });
    });
    return { draw, bye, beside };
  }

  function expectABye(draw: TeamDraw, bye: { matchUpId: string }) {
    const settled = draw.kept(bye.matchUpId);
    expect(settled.matchUpStatus).toBe(BYE);
    expect(settled.winningSide).toBeUndefined();
    expect((settled.tieMatchUps ?? []).map((line) => [line.matchUpStatus, line.winningSide ?? null])).toEqual(
      (settled.tieMatchUps ?? []).map(() => [TO_BE_PLAYED, null]),
    );
  }

  it('changing the double walkover beside it to a double default is refused', () => {
    const { draw, beside } = byeThatWon();
    draw.refuse(
      beside.matchUpId,
      { matchUpStatus: DOUBLE_DEFAULT },
      { propagateExitStatus: true, allowChangePropagation: true },
    );
    expect(draw.kept(beside.matchUpId).matchUpStatus).toBe(DOUBLE_WALKOVER);
  });

  it('clearing the double walkover beside it works, and the BYE is a BYE again', () => {
    const { draw, bye, beside } = byeThatWon();
    draw.enter(beside.matchUpId, CLEAR);
    expect(draw.kept(beside.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    expectABye(draw, bye);
  });

  it('clearing the BYE match itself works, and the BYE is a BYE again', () => {
    const { draw, bye } = byeThatWon();
    draw.enter(bye.matchUpId, CLEAR);
    expectABye(draw, bye);
  });
});
