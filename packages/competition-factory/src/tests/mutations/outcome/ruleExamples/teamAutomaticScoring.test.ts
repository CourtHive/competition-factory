import { CLEAR, officialDecision, teamDraw, threeSingles, twoSingles } from './teamFreshDraw';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { INVALID_MATCHUP_STATUS, INVALID_SCORE } from '@Constants/errorConditionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  NOT_PLAYED,
  RETIRED,
  SUSPENDED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * Team matches whose result is taken from their lines (automatic scoring, the default).
 * Each example uses a draw of four teams unless it says otherwise; a team match has three singles lines and the first
 * team to win two lines wins it.
 */

const level = (points: number) => [{ setNumber: 1, side1Score: points, side2Score: points }];
const decision = (points: number, winningSide = 2): MatchUpOutcome =>
  ({ matchUpStatus: COMPLETED, winningSide, score: { overtime: officialDecision, sets: level(points) } }) as any;

const teamExits: MatchUpOutcome[] = [
  { matchUpStatus: WALKOVER, winningSide: 1 },
  { matchUpStatus: DEFAULTED, winningSide: 1 },
  { matchUpStatus: RETIRED, winningSide: 1 },
  { matchUpStatus: DOUBLE_WALKOVER },
  { matchUpStatus: DOUBLE_DEFAULT },
];

describe('a team winner is not named by hand while the lines decide', () => {
  it.each([
    ['no line played', []],
    ['one line played', [1]],
    ['the lines level', [1, 2]],
    ['the lines already giving that winner', [1, 1]],
  ])('a winner sent for the team match is refused with %s', (_label, winners) => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, winners);
    const strings = { scoreStringSide1: '2-0', scoreStringSide2: '0-2' };
    for (const winningSide of [1, 2]) {
      const refused = draw.refuse(dual.matchUpId, { winningSide });
      if (!winners.length) expect(refused.error).toEqual(INVALID_MATCHUP_STATUS);
      draw.refuse(dual.matchUpId, { matchUpStatus: COMPLETED, winningSide, score: strings });
    }
  });

  it('a request that switches automatic scoring off may name the winner', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, { winningSide: 2 }, { disableAutoCalc: true });
    expect(draw.kept(dual.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(draw.dual(2, 1).sides?.map((side) => side.participantId)).toContain(dual.sides?.[1].participantId);
  });

  it.each([
    { matchUpStatus: WALKOVER, winningSide: 2 },
    { matchUpStatus: DEFAULTED, winningSide: 2 },
    { matchUpStatus: RETIRED, winningSide: 2 },
  ] as MatchUpOutcome[])('an exit on the team match may name the winner: %o', (exit) => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, exit);
    expect(draw.kept(dual.matchUpId)).toMatchObject(exit);
    expect(draw.dual(2, 1).sides?.map((side) => side.participantId)).toContain(dual.sides?.[1].participantId);
  });

  it.each([CANCELLED, ABANDONED] as const)('a team match can be marked %s without its lines', (matchUpStatus) => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, { matchUpStatus });
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(matchUpStatus);
  });

  it.each([IN_PROGRESS, SUSPENDED, NOT_PLAYED] as const)(
    'a team winner sent with the status %s is refused',
    (matchUpStatus) => {
      const draw = teamDraw();
      const dual = draw.dual(1, 1);
      expect(draw.refuse(dual.matchUpId, { matchUpStatus, winningSide: 1 }).error).toEqual(INVALID_MATCHUP_STATUS);
      draw.playLines(dual, [1]);
      expect(draw.refuse(dual.matchUpId, { matchUpStatus, winningSide: 1 }).error).toEqual(INVALID_MATCHUP_STATUS);
    },
  );
});

describe('a winner is never sent in the call that turns automatic scoring on', () => {
  it.each([{ enableAutoCalc: true }, { disableAutoCalc: false }])(
    'on a team match scored by its lines, a winner sent with %o is refused',
    (flag) => {
      const draw = teamDraw();
      const dual = draw.dual(1, 1);
      expect(draw.refuse(dual.matchUpId, { winningSide: 1 }, flag).error).toEqual(INVALID_MATCHUP_STATUS);
      draw.playLines(dual, [1, 1]);
      expect(draw.refuse(dual.matchUpId, { winningSide: 1 }, flag).error).toEqual(INVALID_MATCHUP_STATUS);
      expect(draw.refuse(dual.matchUpId, { winningSide: 2 }, flag).error).toEqual(INVALID_MATCHUP_STATUS);
    },
  );

  it.each([{ enableAutoCalc: true }, { disableAutoCalc: false }])(
    'on a team match holding a result entered by hand, a winner sent while turning it on with %j is refused',
    (flag) => {
      const draw = teamDraw();
      const dual = draw.dual(1, 1);
      draw.enter(dual.matchUpId, { winningSide: 2 }, { disableAutoCalc: true });
      draw.playLines(dual, [1, 1, 1]);
      expect(draw.kept(dual.matchUpId).winningSide).toBe(2);
      // whichever side it names: the side the lines give, or the side entered by hand
      for (const winningSide of [1, 2]) {
        expect(draw.refuse(dual.matchUpId, { winningSide }, flag).error).toEqual(INVALID_MATCHUP_STATUS);
      }
    },
  );

  it('turning automatic scoring on without a winner takes the result from the lines', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, { winningSide: 2 }, { disableAutoCalc: true });
    draw.playLines(dual, [1, 1]);
    expect(draw.kept(dual.matchUpId).winningSide).toBe(2);
    draw.enter(dual.matchUpId, undefined, { enableAutoCalc: true });
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { scoreStringSide1: '2-0' },
    });
    const turnedOn = draw.standing();

    // the same as a draw in which only the two lines were ever played
    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [1, 1]);
    expect(turnedOn).toStrictEqual(fresh.standing());
  });
});

describe('an outside decision while the lines decide', () => {
  it.each([
    ['no line is finished', [], 0],
    ['one of the two lines is finished', [1], 1],
    ['the points sent are not the points the lines earned', [1, 2], 2],
  ] as [string, number[], number][])('is refused when %s', (_label, winners, points) => {
    const draw = teamDraw({ tieFormat: twoSingles });
    const dual = draw.dual(1, 1);
    draw.playLines(dual, winners);
    draw.refuse(dual.matchUpId, decision(points));
  });

  it('is refused when every line is finished and the lines are not level', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 2, 1]);
    for (const points of [1, 2]) {
      expect(draw.refuse(dual.matchUpId, decision(points)).error).toEqual(INVALID_MATCHUP_STATUS);
    }
  });

  it('is refused in the call that turns automatic scoring on, even over level lines', () => {
    const draw = teamDraw({ tieFormat: twoSingles });
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 2]);
    expect(draw.refuse(dual.matchUpId, decision(1), { enableAutoCalc: true }).error).toEqual(INVALID_MATCHUP_STATUS);
  });

  it('is accepted when every line is finished, the lines are level and the points sent are theirs', () => {
    const draw = teamDraw({ tieFormat: twoSingles });
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 2]);
    expect(draw.kept(dual.matchUpId)).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-1' } });
    draw.enter(dual.matchUpId, decision(1));
    const decided = draw.kept(dual.matchUpId);
    expect(decided).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 2,
      score: { sets: level(1), overtime: officialDecision },
    });
    // the team match is still scored by its lines
    expect((decided as any).disableAutoCalc).toBeUndefined();
    expect(draw.dual(2, 1).sides?.map((side) => side.participantId)).toContain(dual.sides?.[1].participantId);
  });

  it('with automatic scoring switched off in the same call, a decision is free of the lines', () => {
    for (const winners of [[], [1], [1, 1]]) {
      const draw = teamDraw({ tieFormat: twoSingles });
      const dual = draw.dual(1, 1);
      draw.playLines(dual, winners);
      draw.enter(dual.matchUpId, decision(2), { disableAutoCalc: true });
      expect(draw.kept(dual.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    }
  });
});

describe('outcomes given by round and position', () => {
  const profile = { drawSize: 4, drawId: 'rule-example', tieFormat: threeSingles, eventType: TEAM };

  it('naming the winner of a team match scored by its lines is refused', () => {
    const draw = teamDraw();
    const before = tournamentEngine.getTournament().tournamentRecord;
    const result: any = tournamentEngine.applyOutcomes({
      drawId: draw.drawId,
      outcomes: [{ roundNumber: 1, roundPosition: 1, winningSide: 1 }],
    });
    expect(result.success).toBeUndefined();
    expect(result.error).toBeDefined();
    expect(tournamentEngine.getTournament().tournamentRecord).toStrictEqual(before);
  });

  it('a generated draw whose profile names the winner of such a team match is refused', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ ...profile, outcomes: [{ roundNumber: 1, roundPosition: 1, winningSide: 1 }] } as any],
      nonRandom: 1,
    });
    expect(result.success).toBeUndefined();
    expect(result.error).toBeDefined();
  });
});

describe('an exit entered on a team match stands above its lines', () => {
  it.each(teamExits)('lines played under %o are recorded and change nothing of the team match', (exit) => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, exit);
    const before = draw.standing();
    const team = draw.kept(dual.matchUpId);

    // the other team wins two lines, which would decide the team match if it were played
    draw.playLines(dual, [2, 2]);
    expect([1, 2].map((n) => draw.kept(draw.line(dual, n)).winningSide)).toEqual([2, 2]);
    const after = draw.kept(dual.matchUpId);
    expect(after.matchUpStatus).toBe(team.matchUpStatus);
    expect(after.winningSide).toBe(team.winningSide);
    expect(after.score).toStrictEqual(team.score);

    // nothing else in the draw has moved: only the two lines differ
    const now = draw.standing();
    const withoutLines = (reading: typeof now) =>
      reading.matches.map(({ lines: _lines, ...rest }: { lines: unknown }) => rest);
    expect(withoutLines(now)).toStrictEqual(withoutLines(before));
    expect(now.places).toStrictEqual(before.places);
  });

  it.each(teamExits)('clearing %o settles the team match from the lines that stand', (exit) => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, exit);
    draw.playLines(dual, [2, 2]);
    draw.enter(dual.matchUpId, CLEAR);
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 2,
      score: { scoreStringSide1: '0-2' },
    });
    const settled = draw.standing();

    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [2, 2]);
    expect(settled).toStrictEqual(fresh.standing());
  });

  it('one line played under an exit leaves the team match in progress when the exit is cleared', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    draw.playLines(dual, [2]);
    draw.enter(dual.matchUpId, CLEAR);
    const settled = draw.standing();

    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [2]);
    expect(fresh.kept(fresh.dual(1, 1).matchUpId).matchUpStatus).toBe(IN_PROGRESS);
    expect(settled).toStrictEqual(fresh.standing());
  });

  it('a walkover carried into a team match also stands above the lines played there', () => {
    // eight teams; the losers of the first round meet again in a second structure
    const draw = teamDraw({ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 });
    const second = draw.structures().findIndex((structure) => structure.fedByLinks);
    expect(second).toBeGreaterThan(0);
    draw.enter(draw.dual(1, 1).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
    draw.playLines(draw.dual(1, 2), [1, 1]);
    const meeting = () => draw.dual(1, 1, second);
    expect(meeting().sides?.filter((side) => side.participantId)).toHaveLength(2);
    const carried = draw.kept(meeting().matchUpId);
    expect(carried.matchUpStatus).toBe(WALKOVER);
    const absent = 3 - (carried.winningSide ?? 0);

    // the team that did not come is given two lines: the walkover still stands
    const before = draw.standing();
    draw.playLines(meeting(), [absent, absent]);
    const after = draw.kept(meeting().matchUpId);
    expect(after).toMatchObject({ matchUpStatus: WALKOVER, winningSide: carried.winningSide });
    expect(after.score).toStrictEqual(carried.score);
    expect(draw.standing().places).toStrictEqual(before.places);
  });
});

describe('the score a team exit holds', () => {
  it('a default entered after two lines keeps their points, and a line recorded afterwards adds nothing', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 2]);
    draw.enter(dual.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
    expect(draw.kept(dual.matchUpId).score?.scoreStringSide1).toBe('1-1');
    draw.playLines(dual, [0, 0, 2]);
    expect(draw.kept(draw.line(dual, 3)).winningSide).toBe(2);
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: DEFAULTED,
      winningSide: 1,
      score: { scoreStringSide1: '1-1' },
    });
  });

  it.each([
    { matchUpStatus: WALKOVER, winningSide: 1 },
    { matchUpStatus: DEFAULTED, winningSide: 1 },
    { matchUpStatus: RETIRED, winningSide: 1 },
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: DOUBLE_DEFAULT },
  ] as MatchUpOutcome[])('%o entered before any line never gains a score', (exit) => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, exit);
    expect(draw.kept(dual.matchUpId)).not.toHaveProperty('score');
    draw.playLines(dual, [1, 2]);
    expect(draw.kept(dual.matchUpId)).not.toHaveProperty('score');
  });

  it.each([
    { matchUpStatus: DEFAULTED, winningSide: 1 },
    { matchUpStatus: RETIRED, winningSide: 1 },
    { matchUpStatus: DOUBLE_DEFAULT },
  ] as MatchUpOutcome[])('lines before or after %o: the two orders differ only in the team score', (exit) => {
    const withoutTeamScores = (reading: { matches: { score?: unknown }[] }) => ({
      ...reading,
      matches: reading.matches.map(({ score: _score, ...rest }) => rest),
    });
    const linesFirst = teamDraw();
    linesFirst.playLines(linesFirst.dual(1, 1), [1, 2]);
    linesFirst.enter(linesFirst.dual(1, 1).matchUpId, exit);
    expect(linesFirst.kept(linesFirst.dual(1, 1).matchUpId).score?.scoreStringSide1).toBe('1-1');
    const first = linesFirst.standing();

    const exitFirst = teamDraw();
    exitFirst.enter(exitFirst.dual(1, 1).matchUpId, exit);
    exitFirst.playLines(exitFirst.dual(1, 1), [1, 2]);
    expect(exitFirst.kept(exitFirst.dual(1, 1).matchUpId)).not.toHaveProperty('score');
    const second = exitFirst.standing();

    expect(withoutTeamScores(first)).toStrictEqual(withoutTeamScores(second));
    expect(first).not.toStrictEqual(second);
  });

  it('correcting a line that stood when the default was entered changes the held score and the standings', () => {
    const play = (firstLineWinner: number) => {
      const draw = teamDraw({ drawType: ROUND_ROBIN });
      const dual = draw.groupDual([1, 2]);
      draw.playLines(dual, [firstLineWinner]);
      draw.enter(dual.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
      // first entered under the default: counts for nothing
      draw.playLines(dual, [0, 2]);
      return { draw, dual };
    };
    const { draw, dual } = play(1);
    const tally = () => draw.standing().standings[0].tallies.find((t) => t.drawPosition === 1)?.tally;
    expect(draw.kept(dual.matchUpId).score?.scoreStringSide1).toBe('1-0');
    expect(tally()).toMatchObject({ tieMatchUpsWon: 1, tieMatchUpsLost: 0 });

    draw.enter(draw.line(dual, 1), { winningSide: 2 });
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: DEFAULTED,
      winningSide: 1,
      score: { scoreStringSide1: '0-1' },
    });
    expect(tally()).toMatchObject({ tieMatchUpsWon: 0, tieMatchUpsLost: 1 });

    // the same as a draw in which the first line was entered with its corrected result from the start
    expect(draw.standing()).toStrictEqual(play(2).draw.standing());
  });
});

describe('a team match that is called off stands above its lines', () => {
  it.each([
    [ABANDONED, '1-0'],
    [CANCELLED, ''],
  ] as const)(
    'a line played under %s is recorded and does not reopen it; clearing the status settles from the lines',
    (matchUpStatus, held) => {
      const draw = teamDraw();
      const dual = draw.dual(1, 1);
      draw.playLines(dual, [1]);
      draw.enter(dual.matchUpId, { matchUpStatus });
      // an abandoned team match keeps the points it had; a cancelled one shows none
      const shown = () => draw.kept(dual.matchUpId).score?.scoreStringSide1 ?? '';
      expect(shown()).toBe(held);

      draw.playLines(dual, [0, 2]);
      expect(draw.kept(draw.line(dual, 2)).winningSide).toBe(2);
      expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(matchUpStatus);
      expect(shown()).toBe(held);
      expect(draw.kept(dual.matchUpId).winningSide).toBeUndefined();

      draw.enter(dual.matchUpId, CLEAR);
      expect(draw.kept(dual.matchUpId)).toMatchObject({
        matchUpStatus: IN_PROGRESS,
        score: { scoreStringSide1: '1-1' },
      });
      const settled = draw.standing();

      const fresh = teamDraw();
      fresh.playLines(fresh.dual(1, 1), [1, 2]);
      expect(settled).toStrictEqual(fresh.standing());
    },
  );

  it.each([ABANDONED, CANCELLED] as const)('two lines won under %s do not complete the team match', (matchUpStatus) => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(dual.matchUpId, { matchUpStatus });
    draw.playLines(dual, [2, 2]);
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(matchUpStatus);
    expect(draw.kept(dual.matchUpId).winningSide).toBeUndefined();
    expect(draw.dual(2, 1).sides?.filter((side) => side.participantId)).toHaveLength(0);

    draw.enter(dual.matchUpId, CLEAR);
    const settled = draw.standing();
    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [2, 2]);
    expect(settled).toStrictEqual(fresh.standing());
  });
});

describe('a double walkover entered over lines', () => {
  it('the lines that had decided the team match keep their results', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 1]);
    expect(draw.kept(dual.matchUpId).winningSide).toBe(1);
    draw.enter(dual.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(draw.kept(dual.matchUpId).winningSide).toBeUndefined();
    expect([1, 2, 3].map((n) => draw.kept(draw.line(dual, n)))).toMatchObject([
      { matchUpStatus: COMPLETED, winningSide: 1 },
      { matchUpStatus: COMPLETED, winningSide: 1 },
      { matchUpStatus: TO_BE_PLAYED },
    ]);
    const entered = draw.standing();

    // the same as a draw in which the double walkover was entered first and the lines were played under it
    const fresh = teamDraw();
    fresh.enter(fresh.dual(1, 1).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    fresh.playLines(fresh.dual(1, 1), [1, 1]);
    expect(entered).toStrictEqual(fresh.standing());
  });

  it('stays a double walkover when one of the lines played before it is cleared', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 1]);
    draw.enter(dual.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    draw.enter(draw.line(dual, 2), CLEAR);
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(draw.kept(dual.matchUpId).winningSide).toBeUndefined();
    const cleared = draw.standing();

    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [1]);
    fresh.enter(fresh.dual(1, 1).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    expect(cleared).toStrictEqual(fresh.standing());
  });
});

describe('a team walkover keeps no score', () => {
  it('lines played before a walkover give it no score and count for nothing in the standings', () => {
    const draw = teamDraw({ drawType: ROUND_ROBIN });
    const dual = draw.groupDual([1, 2]);
    draw.playLines(dual, [2]);
    draw.enter(dual.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    expect(draw.kept(dual.matchUpId)).not.toHaveProperty('score');
    const tally = (reading: any, drawPosition: number) =>
      reading.standings[0].tallies.find((t: any) => t.drawPosition === drawPosition).tally;
    const walkedOver = draw.standing();
    // a win for the team that was there; the line the other team had won is not counted
    expect(tally(walkedOver, 1)).toMatchObject({ matchUpsWon: 1, tieMatchUpsWon: 0, tieMatchUpsLost: 0 });
    expect(tally(walkedOver, 2)).toMatchObject({ matchUpsLost: 1, tieMatchUpsWon: 0, tieMatchUpsLost: 0 });
  });

  it('a default that replaces the walkover takes the points of the lines that stand', () => {
    const draw = teamDraw({ drawType: ROUND_ROBIN });
    const dual = draw.groupDual([1, 2]);
    draw.playLines(dual, [2]);
    draw.enter(dual.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    draw.enter(dual.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
    expect(draw.kept(dual.matchUpId).score?.scoreStringSide1).toBe('0-1');
    const replaced = draw.standing();

    const fresh = teamDraw({ drawType: ROUND_ROBIN });
    fresh.playLines(fresh.groupDual([1, 2]), [2]);
    fresh.enter(fresh.groupDual([1, 2]).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
    expect(replaced).toStrictEqual(fresh.standing());
  });
});

describe('lines of a team match that is already decided, or not yet met', () => {
  it('a team match decided by its lines takes its winner at once, and a later line still updates the score', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 1]);
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { scoreStringSide1: '2-0' },
    });
    expect(draw.dual(2, 1).sides?.map((side) => side.participantId)).toContain(dual.sides?.[0].participantId);
    draw.playLines(dual, [0, 0, 2]);
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { scoreStringSide1: '2-1' },
    });
  });

  it('a team waiting alone that is given two lines wins the team match before its opponent arrives', () => {
    const draw = teamDraw();
    draw.playLines(draw.dual(1, 1), [1, 1]);
    const final = draw.dual(2, 1);
    expect(final.sides?.filter((side) => side.participantId)).toHaveLength(1);
    const waiting = final.sides?.find((side) => side.participantId)?.sideNumber ?? 0;
    draw.enter(draw.line(final, 1), { matchUpStatus: WALKOVER, winningSide: waiting });
    expect(draw.kept(final.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
    draw.enter(draw.line(final, 2), { matchUpStatus: DEFAULTED, winningSide: waiting });
    expect(draw.kept(final.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: waiting });
    // the third line is still accepted and counted
    draw.enter(draw.line(final, 3), { matchUpStatus: WALKOVER, winningSide: 3 - waiting });
    expect(draw.kept(final.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: waiting });
    expect(draw.kept(final.matchUpId).score?.sets?.[0]).toMatchObject(
      waiting === 1 ? { side1Score: 2, side2Score: 1 } : { side1Score: 1, side2Score: 2 },
    );
  });

  it('a team opposite a BYE advances past it, and a line there gives nobody a result', () => {
    const draw = teamDraw({ drawProfile: { participantsCount: 3 } });
    const withBye = draw.teamMatchUps().find((m) => m.roundNumber === 1 && m.sides?.some((side) => side.bye));
    expect(withBye).toBeDefined();
    if (!withBye) return;
    const team = withBye.sides?.find((side) => side.participantId)?.participantId;
    expect(draw.dual(2, 1).sides?.map((side) => side.participantId)).toContain(team);
    for (const winningSide of [1, 2]) {
      draw.refuse(draw.line(withBye, 1), { winningSide });
      draw.refuse(draw.line(withBye, 1), { matchUpStatus: WALKOVER, winningSide });
    }
    expect(draw.kept(withBye.matchUpId).winningSide).toBeUndefined();
  });
});

describe('automatic scoring belongs to the team match', () => {
  it('a line sent with the request to switch automatic scoring off leaves its team match scored by its lines', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    draw.enter(draw.line(dual, 1), { winningSide: 1 }, { disableAutoCalc: true });
    draw.enter(draw.line(dual, 2), { winningSide: 1 }, { disableAutoCalc: true });
    expect((draw.kept(dual.matchUpId) as any).disableAutoCalc).toBeUndefined();
    expect(draw.kept(dual.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    // the lines still decide: a correction reopens the team match
    draw.enter(draw.line(dual, 2), { winningSide: 2 }, { disableAutoCalc: true });
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
    expect(draw.kept(dual.matchUpId).winningSide).toBeUndefined();
    const flagged = draw.standing();

    const fresh = teamDraw();
    fresh.playLines(fresh.dual(1, 1), [1, 2]);
    expect(flagged).toStrictEqual(fresh.standing());
  });
});

describe('a team match with no line result', () => {
  it('holds no score, before any line and after its only line result is cleared', () => {
    const draw = teamDraw();
    const dual = draw.dual(1, 1);
    const untouched = draw.standing();
    expect(draw.kept(dual.matchUpId)).not.toHaveProperty('score');
    draw.playLines(dual, [1]);
    expect(draw.kept(dual.matchUpId).score?.scoreStringSide1).toBe('1-0');
    draw.enter(draw.line(dual, 1), CLEAR);
    expect(draw.kept(dual.matchUpId)).not.toHaveProperty('score');
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(draw.standing()).toStrictEqual(untouched);
  });
});

describe('a team match whose lines finish level', () => {
  it('is drawn where no winner is needed: completed, the level score kept, no winner', () => {
    const draw = teamDraw({ drawType: ROUND_ROBIN, tieFormat: twoSingles });
    const dual = draw.groupDual([1, 2]);
    draw.playLines(dual, [1, 2]);
    const drawn = draw.kept(dual.matchUpId);
    expect(drawn).toMatchObject({ matchUpStatus: COMPLETED, score: { scoreStringSide1: '1-1' } });
    expect(drawn.winningSide).toBeUndefined();
    const tallies = draw.standing().standings[0].tallies;
    expect(tallies.slice(0, 2).map((t: any) => t.tally.matchUpsDrawn)).toEqual([1, 1]);
  });

  it('where a winner is needed, is not complete on the lines alone and is refused as complete without a winner', () => {
    const draw = teamDraw({ tieFormat: twoSingles });
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 2]);
    expect(draw.kept(dual.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
    const complete = { matchUpStatus: COMPLETED, score: { sets: level(1) } } as MatchUpOutcome;
    expect(draw.refuse(dual.matchUpId, complete).error).toEqual(INVALID_SCORE);
    expect(draw.refuse(dual.matchUpId, complete, { disableAutoCalc: true }).error).toEqual(INVALID_SCORE);
  });

  it('once decided, keeps the level score, the winner and how the winner was decided', () => {
    const draw = teamDraw({ tieFormat: twoSingles });
    const dual = draw.dual(1, 1);
    draw.playLines(dual, [1, 2]);
    draw.enter(dual.matchUpId, decision(1, 1));
    expect(draw.kept(dual.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { scoreStringSide1: '1-1', scoreStringSide2: '1-1', sets: level(1), overtime: officialDecision },
    });
    expect(draw.dual(2, 1).sides?.map((side) => side.participantId)).toContain(dual.sides?.[0].participantId);
  });
});
