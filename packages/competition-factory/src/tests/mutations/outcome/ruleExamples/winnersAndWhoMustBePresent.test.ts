import { at, byId, clear, enter, expectSameAsNewDraw, generate, generateTeams, winnerGoesTo } from './standingDraw';
import { loserGoesTo, loserOf, matches, played, players, present, refused, win, winnerOf } from './standingDraw';
import { describe, expect, it } from 'vitest';

// constants and types
import { DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP, MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const feedIn = { drawType: FEED_IN_CHAMPIONSHIP };
const requiring = (requireParticipantsForScoring: boolean) => ({
  [POLICY_TYPE_SCORING]: { requireParticipantsForScoring },
});

describe('no result is accepted while an opponent still has to come from another match', () => {
  const results: [string, MatchUpOutcome][] = [
    ['a played score', played(1)],
    ['a bare winner', { winningSide: 1 }],
    ['a walkover for the one present', { matchUpStatus: WALKOVER, winningSide: 1 }],
    ['a default for the one present', { matchUpStatus: DEFAULTED, winningSide: 1 }],
    ['a retirement', { matchUpStatus: RETIRED, winningSide: 1 }],
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
    ['a double default', { matchUpStatus: DOUBLE_DEFAULT }],
  ];
  // a team match takes its played result from its lines, so only what is entered on the team match itself is asked
  const builds: [string, (policy: object) => void, typeof results][] = [
    ['players', (policy) => generate(feedIn, policy), results],
    ['pairs', (policy) => generate({ ...feedIn, eventType: DOUBLES }, policy), results],
    ['teams', (policy) => generateTeams(feedIn, policy), results.slice(2)],
  ];

  describe.each(builds)('%s', (_kind, build, asked) => {
    describe.each([true, false])('participants required for scoring: %s', (required) => {
      it.each(asked)('%s is refused until both are there', (_name, outcome) => {
        build(requiring(required));
        // nobody there
        refused(at('Main', 2, 1), outcome);
        win(at('Main', 1, 1), 1);
        // one there, the other still to come from the neighbouring first round match
        expect(present(at('Main', 2, 1))).toBe(1);
        refused(at('Main', 2, 1), outcome);
        // the losers' match waits for the same neighbour
        expect(present(loserGoesTo(at('Main', 1, 1)))).toBe(1);
        refused(loserGoesTo(at('Main', 1, 1)), outcome);
      });
    });
  });

  it.each([WALKOVER, DEFAULTED])('a %s against the one present is accepted, for whoever arrives', (matchUpStatus) => {
    const exit = { matchUpStatus, winningSide: 2 };
    generate(feedIn);
    enter(at('Main', 1, 1), played(1));
    enter(at('Main', 2, 1), exit);
    // nobody has won yet: the winner is whoever comes from the neighbouring match
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus });
    expect(winnerOf(at('Main', 2, 1))).toBeUndefined();
    expect(present(at('Main', 3, 1))).toBe(0);

    enter(at('Main', 1, 2), played(1));
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus, winningSide: 2 });
    expect(winnerOf(at('Main', 2, 1))).toBe(winnerOf(at('Main', 1, 2)));
    expect(players(at('Main', 3, 1))).toContain(winnerOf(at('Main', 1, 2)));

    expectSameAsNewDraw(() => {
      generate(feedIn);
      enter(at('Main', 1, 1), played(1));
      enter(at('Main', 1, 2), played(1));
      enter(at('Main', 2, 1), exit);
    });
  });

  it.each([WALKOVER, DEFAULTED])('between teams, a %s against the one present is accepted too', (matchUpStatus) => {
    const exit = { matchUpStatus, winningSide: 2 };
    generateTeams(feedIn);
    win(at('Main', 1, 1), 1);
    enter(at('Main', 2, 1), exit);
    expect(winnerOf(at('Main', 2, 1))).toBeUndefined();

    win(at('Main', 1, 2), 1);
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus, winningSide: 2 });
    expectSameAsNewDraw(() => {
      generateTeams(feedIn);
      win(at('Main', 1, 1), 1);
      win(at('Main', 1, 2), 1);
      enter(at('Main', 2, 1), exit);
    });
  });

  it('a result that was accepted can be cleared while the opponent is still awaited', () => {
    generate(feedIn);
    enter(at('Main', 1, 1), played(1));
    enter(at('Main', 2, 1), { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(at('Main', 2, 1), clear);

    expect(at('Main', 2, 1).matchUpStatus).toBe(TO_BE_PLAYED);
    expectSameAsNewDraw(() => {
      generate(feedIn);
      enter(at('Main', 1, 1), played(1));
    });
  });

  it('an opponent who will never come is not awaited', () => {
    generate(feedIn);
    enter(at('Main', 1, 1), played(1));
    enter(at('Main', 1, 2), { matchUpStatus: DOUBLE_WALKOVER });
    // nobody comes out of a double walkover: the one present has won
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    expect(players(at('Main', 3, 1))).toContain(winnerOf(at('Main', 1, 1)));
  });

  it('first round places that have no names yet can be scored where participants are not required', () => {
    const empty = { drawType: SINGLE_ELIMINATION, drawSize: 4, automated: false, eventType: SINGLES };
    generate(empty, requiring(false));
    expect(present(at('Main', 1, 1))).toBe(0);
    enter(at('Main', 1, 1), played(1));
    expect(at('Main', 1, 1)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });

    generate(empty, requiring(true));
    refused(at('Main', 1, 1), played(1));
  });
});

describe('a qualifying final whose winner changes, where qualifiers are placed but not replaced', () => {
  const qualifyingProfiles = [
    { structureProfiles: [{ stageSequence: 1, drawSize: 8, qualifyingPositions: 2, participantsCount: 8 }] },
  ];
  const profile = { participantsCount: 6, qualifyingProfiles };
  const placing = { policyDefinitions: { progression: { autoPlaceQualifiers: true } } };
  const qualifying = (roundNumber: number, roundPosition: number) =>
    byId(
      matches().find(
        (m) => m.stage === QUALIFYING && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
      )?.matchUpId,
    );
  const inMain = (participantId?: string) =>
    matches().filter((m) => m.stage === MAIN && players(m).includes(participantId)).length;

  it.each([
    ['a played score', played(2)],
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 2 }],
  ] as [string, MatchUpOutcome][])('%s for the other finalist sends nobody new', (_name, correction) => {
    generate(profile);
    enter(qualifying(1, 1), played(1));
    enter(qualifying(1, 2), played(1));
    enter(qualifying(2, 1), played(1), placing);
    const first = winnerOf(qualifying(2, 1));
    const other = loserOf(qualifying(2, 1));
    expect(inMain(first)).toBe(1);
    const place = matches().find((m) => m.stage === MAIN && players(m).includes(first));

    enter(qualifying(2, 1), correction, placing);

    expect(winnerOf(qualifying(2, 1))).toBe(other);
    // the earlier winner keeps the place; the new winner waits to be placed by hand
    expect(inMain(first)).toBe(1);
    expect(inMain(other)).toBe(0);
    expect(matches().find((m) => m.stage === MAIN && players(m).includes(first))?.drawPositions).toEqual(
      place?.drawPositions,
    );
  });
});

describe('the match that decides between two finalists who have each lost once', () => {
  const twoLives = { drawType: DOUBLE_ELIMINATION };
  /** the final is the last match of the first structure; the deciding match is the only match its winner is sent to */
  const final = () => at('Main', 4, 1);
  const decider = () => at('Decider', 1, 1);
  function playToFinal(winningSide: number) {
    generate(twoLives);
    for (let guard = 0; guard < 30; guard++) {
      const next = matches()
        .filter((m) => m.matchUpStatus === TO_BE_PLAYED && present(m) === 2 && m.matchUpId !== decider().matchUpId)
        .sort((a, b) => (a.roundNumber ?? 0) - (b.roundNumber ?? 0))[0];
      if (!next) break;
      enter(next, played(next.matchUpId === final().matchUpId ? winningSide : 1));
    }
    expect(final().winningSide).toBe(winningSide);
  }

  it('is a dead rubber, not a match to be played, when the finalist who never lost wins the final', () => {
    playToFinal(1);
    expect(decider().matchUpStatus).toBe(DEAD_RUBBER);
    expect(decider().winningSide).toBeUndefined();
  });

  it('is to be played when the final is won by the finalist who had lost before', () => {
    playToFinal(2);
    expect(decider().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(present(decider())).toBe(2);
  });

  it('stops being a dead rubber when the winner of the final is changed and it becomes necessary', () => {
    playToFinal(1);
    enter(final(), played(2));
    expect(decider().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(present(decider())).toBe(2);
    expectSameAsNewDraw(() => playToFinal(2));
  });

  it('becomes a dead rubber when the winner of the final is changed and it is no longer necessary', () => {
    playToFinal(2);
    enter(final(), played(1));
    expect(decider().matchUpStatus).toBe(DEAD_RUBBER);
    expectSameAsNewDraw(() => playToFinal(1));
  });

  it('can have its dead rubber cleared and be played all the same', () => {
    playToFinal(1);
    enter(decider(), clear);
    expect(decider().matchUpStatus).toBe(TO_BE_PLAYED);
    enter(decider(), played(2));
    expect(decider()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(final()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });
});

describe('a match that was called off stays called off when a participant arrives in it afterwards', () => {
  const consolation = { drawType: FIRST_MATCH_LOSER_CONSOLATION };

  it.each([ABANDONED, CANCELLED])('%s: the arriving winner takes the place and the status stays', (matchUpStatus) => {
    generate(consolation);
    enter(at('Main', 1, 1), played(1));
    enter(at('Main', 2, 1), { matchUpStatus });
    enter(at('Main', 1, 2), played(1));

    const calledOff = at('Main', 2, 1);
    expect(calledOff.matchUpStatus).toBe(matchUpStatus);
    expect(calledOff.winningSide).toBeUndefined();
    expect(players(calledOff)).toEqual([winnerOf(at('Main', 1, 1)), winnerOf(at('Main', 1, 2))]);
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(at('Main', 1, 1), played(1));
      enter(at('Main', 1, 2), played(1));
      enter(at('Main', 2, 1), { matchUpStatus });
    });
  });

  it.each([ABANDONED, CANCELLED])('%s between teams stays when the second team arrives by a walkover', (status) => {
    const exit = { matchUpStatus: WALKOVER, winningSide: 1 };
    generateTeams(consolation);
    win(at('Main', 1, 1), 1);
    enter(at('Main', 2, 1), { matchUpStatus: status });
    enter(at('Main', 1, 2), exit);

    expect(at('Main', 2, 1).matchUpStatus).toBe(status);
    expect(present(at('Main', 2, 1))).toBe(2);
    expectSameAsNewDraw(() => {
      generateTeams(consolation);
      win(at('Main', 1, 1), 1);
      enter(at('Main', 1, 2), exit);
      enter(at('Main', 2, 1), { matchUpStatus: status });
    });
  });

  it.each([ABANDONED, CANCELLED])('%s: an arriving exit waits and awards nothing until it is cleared', (status) => {
    const exit = { matchUpStatus: WALKOVER, winningSide: 1 };
    generate(consolation);
    enter(at('Main', 1, 2), played(1));
    const receiver = () => loserGoesTo(at('Main', 1, 2));
    enter(receiver(), { matchUpStatus: status });
    enter(at('Main', 1, 1), exit, { propagateExitStatus: true });

    // the exit has arrived, and nobody has won by it
    expect(receiver().matchUpStatus).toBe(status);
    expect(receiver().winningSide).toBeUndefined();
    expect(players(receiver())).toEqual([loserOf(at('Main', 1, 1)), loserOf(at('Main', 1, 2))]);
    expect(present(winnerGoesTo(receiver()))).toBe(0);

    enter(receiver(), clear);
    expect(receiver()).toMatchObject({ matchUpStatus: WALKOVER });
    expect(winnerOf(receiver())).toBe(loserOf(at('Main', 1, 2)));
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(at('Main', 1, 2), played(1));
      enter(at('Main', 1, 1), exit, { propagateExitStatus: true });
    });
  });
});
