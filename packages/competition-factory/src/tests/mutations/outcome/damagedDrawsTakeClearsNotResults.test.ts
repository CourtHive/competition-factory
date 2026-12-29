import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { MatchUp, SideExitProvenance } from '@Types/tournamentTypes';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * Draws stored in a state no sequence of results leaves behind. Each is made by entering results and then editing
 * the stored record. A result that depends on the edited part is refused before anything is written. A clear is
 * accepted, and it takes back what the cleared result stands for and nothing else.
 */
const drawId = 'damaged-draw';

/** how many exits a match records as having arrived from another match */
function carriedExits(matchUp: { sideExitProvenance?: SideExitProvenance }) {
  return Object.values(matchUp.sideExitProvenance ?? {}).filter((receipt) => receipt.matchUpStatus).length;
}

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

const matches = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
/** the stored matchUp itself, to edit */
function storedMatch(roundNumber: number, roundPosition: number, structureIndex = 0): MatchUp {
  const structure = defined(storedRecord().events?.[0].drawDefinitions?.[0].structures?.[structureIndex]);
  return defined(
    matchUpsOf(structure)?.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition),
    `match ${roundNumber}/${roundPosition}`,
  );
}
const id = (roundNumber: number, roundPosition: number) => storedMatch(roundNumber, roundPosition).matchUpId;
const scored = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const cleared: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED };

function generate(drawType: string = SINGLE_ELIMINATION) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
}

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const flag = propagateExitStatus === undefined ? {} : { propagateExitStatus };
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, ...flag });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

/** the call is refused, the stored record is as it was, and nothing was announced */
function expectRefusedUntouched(matchUpId: string, outcome: MatchUpOutcome) {
  const before = structuredClone(storedRecord());
  deleteNotices();
  const announced: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [topic, () => announced.push(topic)]),
    ),
  });
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
  setSubscriptions({ subscriptions: {} });
  expect(result.success).toBeUndefined();
  expect(result.error).toBeDefined();
  expect(storedRecord()).toStrictEqual(before);
  expect(announced).toEqual([]);
}

/** what every match holds, read by place */
const standing = () =>
  matches()
    .map((m) => ({
      at: [m.structureName, m.roundNumber, m.roundPosition].join(' '),
      players: m.sides?.map((side) => side.participantId),
      status: m.matchUpStatus,
      winner: m.winningSide,
      exits: carriedExits(m),
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

describe('the loser of a played match holds the place its winner should have', () => {
  /** both first-round matches are played; the second-round match seats the first one's loser */
  function damage() {
    generate();
    enter(id(1, 1), scored(1));
    enter(id(1, 2), scored(1));
    const next = storedMatch(2, 1);
    expect(next.drawPositions).toEqual([1, 3]);
    next.drawPositions = [2, 3];
  }

  it('refuses the result of that match entered again: its winner has no place to go to', () => {
    damage();
    expectRefusedUntouched(id(1, 1), scored(1));
  });

  it.each([
    ['the match whose loser went on', 1],
    ['the other match feeding the same place', 2],
  ])('accepts a clear of %s', (_name, roundPosition) => {
    damage();
    enter(id(1, roundPosition), cleared);
    const match = storedMatch(1, roundPosition);
    expect(match.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(match.winningSide).toBeUndefined();
    // the other first-round result stands
    expect(storedMatch(1, 3 - roundPosition)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  it('still refuses a result that would send a second player to the held place after the clear', () => {
    damage();
    enter(id(1, 1), cleared);
    // the clear took back a winner who was never there: the wrong player is not removed in passing
    expect(storedMatch(2, 1).drawPositions).toEqual([2, 3]);
    expectRefusedUntouched(id(1, 1), scored(1));
  });
});

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS])(
  '%s: a carried exit whose source is stored as a played match',
  (drawType) => {
    describe.each([WALKOVER, DEFAULTED] as const)('%s', (matchUpStatus) => {
      const exit: MatchUpOutcome = { matchUpStatus, winningSide: 1 };

      /** The first match's loser carries an exit to the linked structure; the match is then stored as played. */
      function damage(neighbourPlayed: boolean) {
        generate(drawType);
        if (neighbourPlayed) enter(id(1, 2), scored(1));
        enter(id(1, 1), exit, true);
        const exits = standing().filter((match) => match.exits);
        expect(exits.length).toBeGreaterThan(0);
        const source = storedMatch(1, 1);
        source.matchUpStatus = COMPLETED;
        source.score = scored(1).score;
        // the exit beyond now names a source that holds no exit
        expect(standing().filter((match) => match.exits)).toEqual(exits);
      }

      it.each([
        ['is still to come', false],
        ['has arrived', true],
      ])('clearing the source takes the exit back where the opponent %s', (_name, neighbourPlayed) => {
        // a draw that holds only the neighbouring result, if any
        generate(drawType);
        if (neighbourPlayed) enter(id(1, 2), scored(1));
        const expected = standing();

        damage(neighbourPlayed);
        enter(id(1, 1), cleared);

        expect(standing()).toStrictEqual(expected);
        // and the draw takes results again as a new one does
        enter(id(1, 1), scored(1));
        const repaired = standing();
        generate(drawType);
        if (neighbourPlayed) enter(id(1, 2), scored(1));
        enter(id(1, 1), scored(1));
        expect(repaired).toStrictEqual(standing());
      });
    });
  },
);

describe('a played second-round match holds a player whose first-round match is stored as unplayed', () => {
  function damage() {
    generate();
    enter(id(1, 1), scored(1));
    enter(id(1, 2), scored(1));
    enter(id(2, 1), scored(1));
    const feeder = storedMatch(1, 1);
    feeder.matchUpStatus = TO_BE_PLAYED;
    delete feeder.winningSide;
    delete feeder.score;
  }

  it('refuses a first-round result won by the player who is not in the second round', () => {
    damage();
    expectRefusedUntouched(id(1, 1), scored(2));
    expectRefusedUntouched(id(1, 1), { matchUpStatus: WALKOVER, winningSide: 2 });
  });

  it('accepts a clear of the second-round result, and leaves its players where they are stored', () => {
    damage();
    enter(id(2, 1), cleared);
    const next = storedMatch(2, 1);
    expect(next.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(next.winningSide).toBeUndefined();
    expect(next.drawPositions).toEqual([1, 3]);
    expect(storedMatch(3, 1).drawPositions?.filter(Boolean) ?? []).toEqual([]);
  });
});

describe('a second-round match is stored as won, and its winner was never sent on', () => {
  function damage() {
    generate();
    enter(id(1, 1), scored(1));
    enter(id(1, 2), scored(1));
    const next = storedMatch(2, 1);
    next.matchUpStatus = COMPLETED;
    next.winningSide = 1;
    next.score = scored(1).score;
    expect(storedMatch(3, 1).drawPositions?.filter(Boolean) ?? []).toEqual([]);
  }

  it('accepts a clear, which leaves the draw as one holding the first-round results only', () => {
    generate();
    enter(id(1, 1), scored(1));
    enter(id(1, 2), scored(1));
    const expected = standing();

    damage();
    enter(id(2, 1), cleared);

    expect(standing()).toStrictEqual(expected);
    // the result can then be entered, and its winner goes on
    enter(id(2, 1), scored(1));
    expect(storedMatch(3, 1).drawPositions?.filter(Boolean)).toEqual([1]);
  });
});
