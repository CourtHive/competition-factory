import { at, attempt, drawId, enter, expectSameAsNewDraw, generate, lines, loserGoesTo, played } from './standingDraw';
import { generateTeams as generateTeamDraw } from './standingDraw';
import { describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * WHAT TRAVELS WITH A RESULT DOES NOT CHANGE THE RESULT. A note or a schedule sent on the same call is written beside
 * the result; the draw is left exactly as the same call leaves it without them.
 */

const consolation = { drawType: FIRST_MATCH_LOSER_CONSOLATION };
const generateTeams = () => generateTeamDraw(consolation);
const noteOf = (matchUpId: string) => engine.findMatchUp({ drawId, matchUpId }).matchUp?.notes;

describe('a note sent with a result', () => {
  const results: [string, object, object][] = [
    ['a played score', played(1), {}],
    ['a carried walkover', { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: true }],
    ['a default that is not carried', { matchUpStatus: DEFAULTED, winningSide: 1 }, { propagateExitStatus: false }],
  ];

  it.each(results)('%s is entered as it is without the note, and the note is kept', (_name, outcome, flags) => {
    generate(consolation);
    enter(at('Main', 1, 2), played(1));
    enter(at('Main', 1, 1), outcome, { ...flags, notes: 'the referee was called' });

    expect(noteOf(at('Main', 1, 1).matchUpId)).toBe('the referee was called');
    // the note belongs to the result it was sent with, not to the match the loser was sent to
    expect(noteOf(loserGoesTo(at('Main', 1, 1)).matchUpId)).toBeUndefined();
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(at('Main', 1, 2), played(1));
      enter(at('Main', 1, 1), outcome, flags);
    });
  });

  it.each(results.slice(1))('%s between two teams is entered as it is without the note', (_name, outcome, flags) => {
    generateTeams();
    enter(at('Main', 1, 1), outcome, { ...flags, notes: 'one team did not travel' });

    expect(noteOf(at('Main', 1, 1).matchUpId)).toBe('one team did not travel');
    expectSameAsNewDraw(() => {
      generateTeams();
      enter(at('Main', 1, 1), outcome, flags);
    });
  });

  it('a line of a team match is entered as it is without the note', () => {
    generateTeams();
    const [first, second] = lines(at('Main', 1, 1));
    enter(first, played(2), { notes: 'played indoors' });
    enter(second, played(2), { notes: 'played indoors' });

    expect(at('Main', 1, 1).winningSide).toBe(2);
    expect(noteOf(first.matchUpId)).toBe('played indoors');
    expectSameAsNewDraw(() => {
      generateTeams();
      for (const line of lines(at('Main', 1, 1)).slice(0, 2)) enter(line, played(2));
    });
  });
});

describe('a schedule sent with a result', () => {
  const when = () => ({ scheduledDate: engine.getTournamentInfo().tournamentInfo.startDate });
  const dateOf = (matchUpId: string) =>
    engine.findMatchUp({ drawId, matchUpId, inContext: true }).matchUp?.schedule?.scheduledDate;

  it.each([
    ['a played score', played(1), {}],
    ['a carried walkover', { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: true }],
  ] as [string, object, object][])('%s is entered as it is without the schedule', (_name, outcome, flags) => {
    generate(consolation);
    enter(at('Main', 1, 2), played(1));
    enter(at('Main', 1, 1), outcome, { ...flags, schedule: when() });

    expect(dateOf(at('Main', 1, 1).matchUpId)).toBe(when().scheduledDate);
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(at('Main', 1, 2), played(1));
      enter(at('Main', 1, 1), outcome, flags);
    });
  });

  it('a team walkover is entered as it is without the schedule', () => {
    generateTeams();
    const exit = { matchUpStatus: WALKOVER, winningSide: 1 };
    enter(at('Main', 1, 1), exit, { propagateExitStatus: true, schedule: when() });

    expect(dateOf(at('Main', 1, 1).matchUpId)).toBe(when().scheduledDate);
    expectSameAsNewDraw(() => {
      generateTeams();
      enter(at('Main', 1, 1), exit, { propagateExitStatus: true });
    });
  });

  it('does not make a refused result acceptable', () => {
    generate(consolation);
    // nobody has reached the second round yet
    expect(attempt(at('Main', 2, 1), played(1)).error).toBeDefined();
    expect(attempt(at('Main', 2, 1), played(1), { schedule: when() }).error).toBeDefined();
    expect(attempt(at('Main', 2, 1), played(1), { notes: 'early' }).error).toBeDefined();
  });
});
