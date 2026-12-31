import { CLEAR, teamDraw } from './teamFreshDraw';
import type { TeamDraw } from './teamFreshDraw';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  SUSPENDED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * The lines of a team match and the line-ups of its teams.
 * Each example uses a draw of four teams unless it says otherwise; a team match has three singles lines and the first
 * team to win two lines wins it.
 */

const playersRequired = (requireParticipantsForScoring: boolean) => ({
  [POLICY_TYPE_SCORING]: { requireParticipantsForScoring },
});
const seated = (draw: TeamDraw, matchUpId: string) =>
  draw
    .read(matchUpId)
    .sides?.map((side) => side.participantId)
    .filter(Boolean);

describe('a played line holds both teams in its team match', () => {
  /** both first-round team matches are won 2-0 by their first team; `finalLine` is entered on the final's first line */
  function finalWithALine(finalLine?: MatchUpOutcome) {
    const draw = teamDraw();
    const [first, second] = [draw.dual(1, 1), draw.dual(1, 2)];
    draw.playLines(first, [1, 1]);
    draw.playLines(second, [1, 1]);
    const final = draw.dual(2, 1);
    expect(seated(draw, final.matchUpId)).toHaveLength(2);
    if (finalLine) draw.enter(draw.line(final, 1), finalLine);
    return { draw, first, second, final };
  }

  it('a call that would take a team out of the final, or put another there, is refused', () => {
    const { draw, first, second, final } = finalWithALine({ winningSide: 1 });
    const teams = seated(draw, final.matchUpId);
    for (const feeder of [first, second]) {
      // clearing or correcting a line that decided the feeding match would take its winner out of the final
      draw.refuse(draw.line(feeder, 2), CLEAR);
      draw.refuse(draw.line(feeder, 2), { winningSide: 2 });
      // so would an exit for the other team, or for both
      draw.refuse(feeder.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
      draw.refuse(feeder.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 });
      draw.refuse(feeder.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
      draw.refuse(feeder.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
      draw.refuse(feeder.matchUpId, { winningSide: 2 }, { disableAutoCalc: true });
    }
    expect(seated(draw, final.matchUpId)).toEqual(teams);
  });

  it.each([
    { matchUpStatus: WALKOVER, winningSide: 1 },
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: ABANDONED },
    { matchUpStatus: CANCELLED },
  ] as MatchUpOutcome[])('the played line still holds both teams when the final itself is then marked %o', (status) => {
    const { draw, first, second, final } = finalWithALine({ winningSide: 1 });
    draw.enter(final.matchUpId, status);
    const teams = seated(draw, final.matchUpId);
    expect(teams).toHaveLength(2);
    draw.refuse(draw.line(first, 2), CLEAR);
    draw.refuse(draw.line(first, 2), { winningSide: 2 });
    draw.refuse(first.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
    draw.refuse(second.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    expect(seated(draw, final.matchUpId)).toEqual(teams);
  });

  it('calls that leave both teams where they are stay allowed', () => {
    const { draw, first, final } = finalWithALine({ winningSide: 1 });
    const teams = seated(draw, final.matchUpId);
    // a further line for the same winner, the same line result again, and the same winner under another status
    draw.enter(draw.line(first, 3), { winningSide: 2 });
    draw.enter(draw.line(first, 1), { winningSide: 1 });
    draw.enter(first.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    draw.enter(first.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
    expect(seated(draw, final.matchUpId)).toEqual(teams);
    expect(draw.kept(draw.line(final, 1)).winningSide).toBe(1);
  });

  it.each([undefined, { matchUpStatus: CANCELLED }, { matchUpStatus: DEAD_RUBBER }] as (MatchUpOutcome | undefined)[])(
    'a line of the final that was not played holds nobody: %o',
    (finalLine) => {
      const { draw, first, final } = finalWithALine(finalLine);
      draw.enter(draw.line(first, 2), CLEAR);
      expect(seated(draw, final.matchUpId)).toHaveLength(1);
    },
  );

  it('the way out is to clear the played line first', () => {
    const { draw, first, final } = finalWithALine({ winningSide: 1 });
    draw.refuse(draw.line(first, 2), CLEAR);
    draw.enter(draw.line(final, 1), CLEAR);
    draw.enter(draw.line(first, 2), CLEAR);
    expect(seated(draw, final.matchUpId)).toHaveLength(1);
    const freed = draw.standing();

    // the same as a draw in which only the three lines that stand were played
    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [1]);
    fresh.playLines(fresh.dual(1, 2), [1, 1]);
    expect(freed).toStrictEqual(fresh.standing());
  });
});

describe('a team waiting alone keeps a point given to it on a line', () => {
  // eight teams; the losers of the first round meet again in a second structure
  function waitingTeam(matchUpStatus: typeof WALKOVER | typeof DEFAULTED) {
    const draw = teamDraw({ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 });
    const second = draw.structures().findIndex((structure) => structure.fedByLinks);
    const first = draw.dual(1, 1);
    const walkover: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
    // the loser goes on with the walkover carried along, and waits there for an opponent
    draw.enter(first.matchUpId, walkover, { propagateExitStatus: true });
    const meeting = () => draw.dual(1, 1, second);
    expect(seated(draw, meeting().matchUpId)).toHaveLength(1);
    const waiting = meeting().sides?.find((side) => side.participantId)?.sideNumber ?? 0;
    const line = draw.line(meeting(), 1);
    draw.enter(line, { matchUpStatus, winningSide: waiting });
    return { draw, first, walkover, meeting, waiting, line };
  }

  it.each([WALKOVER, DEFAULTED] as const)(
    'while the carried walkover stands, what feeds its match can still change (%s on the line)',
    (matchUpStatus) => {
      const { draw, first, meeting } = waitingTeam(matchUpStatus);
      draw.enter(first.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: true });
      expect(seated(draw, meeting().matchUpId)).toEqual([first.sides?.[0].participantId]);
    },
  );

  it.each([WALKOVER, DEFAULTED] as const)(
    'once the carried walkover is withdrawn the match is in progress with the point, and holds its team (%s)',
    (matchUpStatus) => {
      const { draw, first, walkover, meeting, waiting, line } = waitingTeam(matchUpStatus);
      draw.enter(first.matchUpId, walkover, { propagateExitStatus: false });
      const reopened = draw.kept(meeting().matchUpId);
      expect(reopened.matchUpStatus).toBe(IN_PROGRESS);
      expect(reopened.winningSide).toBeUndefined();
      expect(reopened.score?.sets?.[0]).toMatchObject({ [`side${waiting}Score`]: 1 });

      // clearing or changing the match that sent the team there is refused until the line is cleared
      draw.refuse(first.matchUpId, CLEAR);
      draw.refuse(first.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
      draw.enter(line, CLEAR);
      draw.enter(first.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
      expect(seated(draw, meeting().matchUpId)).toEqual([first.sides?.[0].participantId]);
    },
  );
});

describe('a line whose players are not named', () => {
  it('can be scored when players are not required, as long as both teams are known', () => {
    const draw = teamDraw({ lineUps: false, policyDefinitions: playersRequired(false) });
    const dual = draw.dual(1, 1);
    expect(draw.read(draw.line(dual, 1)).sides?.some((side) => side.participantId)).toBeFalsy();
    draw.playLines(dual, [1, 1]);
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { scoreStringSide1: '2-0' },
    });
    expect(seated(draw, draw.dual(2, 1).matchUpId)).toEqual([dual.sides?.[0].participantId]);
  });

  it('is refused a win, with nothing written, when players are required', () => {
    const draw = teamDraw({ lineUps: false, policyDefinitions: playersRequired(true) });
    const dual = draw.dual(1, 1);
    const wins: MatchUpOutcome[] = [{ winningSide: 1 }, { winningSide: 2 }, { matchUpStatus: RETIRED, winningSide: 1 }];
    for (const outcome of wins) {
      expect(draw.refuse(draw.line(dual, 1), outcome).error).toEqual(MISSING_ASSIGNMENTS);
    }
    expect(draw.kept(dual.matchUpId)).not.toHaveProperty('score');
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  });
});

describe.each([true, false])('a walkover or a default on a line (players required: %s)', (required) => {
  const exits = ([WALKOVER, DEFAULTED] as const).flatMap((matchUpStatus) =>
    [1, 2].map((winningSide) => ({ matchUpStatus, winningSide })),
  );

  it.each(exits)('is accepted for either side as soon as one team is in the match: %o', (exit) => {
    const draw = teamDraw({ policyDefinitions: playersRequired(required) });
    draw.playLines(draw.dual(1, 1), [1, 1]);
    const final = draw.dual(2, 1);
    expect(seated(draw, final.matchUpId)).toHaveLength(1);
    draw.enter(draw.line(final, 1), exit);
    expect(draw.kept(draw.line(final, 1))).toMatchObject(exit);
    expect(draw.kept(final.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
  });

  it.each(exits)('is refused while no team is in the match: %o', (exit) => {
    const draw = teamDraw({ policyDefinitions: playersRequired(required) });
    const final = draw.dual(2, 1);
    expect(seated(draw, final.matchUpId)).toHaveLength(0);
    const refused = draw.refuse(draw.line(final, 1), exit);
    if (!required) expect(refused.error).toEqual(MISSING_ASSIGNMENTS);
  });

  it('play on a line still needs both teams: a win, a retirement or a score is refused with one team there', () => {
    const draw = teamDraw({ policyDefinitions: playersRequired(required) });
    draw.playLines(draw.dual(1, 1), [1, 1]);
    const final = draw.dual(2, 1);
    const games = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1' }).outcome;
    const play: MatchUpOutcome[] = [
      { winningSide: 1 },
      { winningSide: 2 },
      { matchUpStatus: RETIRED, winningSide: 1 },
      { score: games.score },
    ];
    for (const outcome of play) draw.refuse(draw.line(final, 1), outcome);
  });
});

describe('a line given to the team that has not arrived', () => {
  it('is accepted, and the point is there for that team when it arrives', () => {
    const draw = teamDraw();
    draw.enter(draw.dual(1, 1).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    const final = draw.dual(2, 1);
    const present = final.sides?.find((side) => side.participantId)?.sideNumber ?? 0;
    const absent = 3 - present;
    draw.enter(draw.line(final, 1), { matchUpStatus: WALKOVER, winningSide: absent });
    expect(draw.kept(draw.line(final, 1))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: absent });
    expect(draw.kept(final.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
    expect(draw.kept(final.matchUpId).score?.sets?.[0]).toMatchObject({ [`side${absent}Score`]: 1 });

    // the opponent arrives
    draw.playLines(draw.dual(1, 2), [1, 1]);
    expect(seated(draw, final.matchUpId)).toHaveLength(2);
    expect(draw.kept(final.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
    const arrived = draw.standing();

    // the same as a draw in which both teams were in the final before the line was given
    const fresh = teamDraw();
    fresh.enter(fresh.dual(1, 1).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    fresh.playLines(fresh.dual(1, 2), [1, 1]);
    fresh.enter(fresh.line(fresh.dual(2, 1), 1), { matchUpStatus: WALKOVER, winningSide: absent });
    expect(arrived).toStrictEqual(fresh.standing());
  });
});

describe('the order in which lines finished', () => {
  function threeFinishedLines() {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 2, 1]);
    const lines = [1, 2, 3].map((n) => draw.line(dual, n));
    const finishingOrder = lines.map((matchUpId, index) => ({ matchUpId, orderOfFinish: index + 1 }));
    expect(tournamentEngine.setOrderOfFinish({ drawId: draw.drawId, finishingOrder }).success).toBe(true);
    expect(lines.map((id) => draw.kept(id).orderOfFinish)).toEqual([1, 2, 3]);
    return { draw, lines };
  }

  it.each([
    ['cleared', CLEAR],
    ['suspended', { matchUpStatus: SUSPENDED }],
  ] as [string, MatchUpOutcome][])('a line that is %s is no longer in that order', (_label, outcome) => {
    const { draw, lines } = threeFinishedLines();
    draw.enter(lines[0], outcome);
    expect(draw.kept(lines[0]).matchUpStatus).not.toBe(COMPLETED);
    expect(draw.kept(lines[0])).not.toHaveProperty('orderOfFinish');
  });

  it('a finished line that is scored again keeps its place in the order', () => {
    const { draw, lines } = threeFinishedLines();
    draw.enter(lines[0], { winningSide: 2 });
    expect(draw.kept(lines[0]).orderOfFinish).toBe(1);
  });
});

describe('a team takes its line-up along', () => {
  const copies = (draw: TeamDraw, matchUpId: string) =>
    (draw.kept(matchUpId).sides ?? []).filter((side) => side.lineUp?.length).map((side) => side.sideNumber);

  it('a team that leaves a team match leaves no line-up behind on the empty side', () => {
    const draw = teamDraw();
    const first = draw.dual(1, 1);
    draw.playLines(first, [1, 1]);
    const final = draw.dual(2, 1);
    const side = final.sides?.find((s) => s.participantId)?.sideNumber;
    expect(copies(draw, final.matchUpId)).toEqual([side]);

    // the deciding line is corrected: nobody has won the first team match, and its winner leaves the final
    draw.enter(draw.line(first, 2), { winningSide: 2 });
    expect(seated(draw, final.matchUpId)).toHaveLength(0);
    expect(copies(draw, final.matchUpId)).toEqual([]);
  });

  it('after the deciding line, the next team match holds the line-up of the team that came through', () => {
    const draw = teamDraw();
    const first = draw.dual(1, 1);
    draw.playLines(first, [1, 1]);
    draw.enter(draw.line(first, 2), { winningSide: 2 });
    draw.playLines(first, [0, 0, 2]);
    const final = draw.dual(2, 1);
    expect(seated(draw, final.matchUpId)).toEqual([first.sides?.[1].participantId]);
    const players = (lineUp?: { participantId: string }[]) => (lineUp ?? []).map((p) => p.participantId).sort();
    const side = final.sides?.find((s) => s.participantId)?.sideNumber;
    const copy = draw.kept(final.matchUpId).sides?.find((s) => s.sideNumber === side)?.lineUp;
    const own = draw.kept(first.matchUpId).sides?.find((s) => s.sideNumber === 2)?.lineUp;
    expect(players(copy).length).toBeGreaterThan(0);
    expect(players(copy)).toEqual(players(own));
    const corrected = draw.standing({ lineUpCopies: true });

    // the same, stored line-ups included, as a draw in which the three lines were entered once with their results
    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [1, 2, 2]);
    expect(corrected).toStrictEqual(fresh.standing({ lineUpCopies: true }));
  });
});
