import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';

/**
 * Stored records that no sequence of results leaves behind, made here by editing the record. Where the record
 * leaves one answer, a result that agrees with it is taken and the draw is then the one a new draw with the same
 * results would be. Where the record can be read two ways, nothing is chosen: the call is refused and the record
 * stays as stored.
 */
const drawId = 'two-readings';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

const matches = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
/** the stored matchUp itself, to edit */
function storedMatch(roundNumber: number, roundPosition: number): MatchUp {
  const structure = defined(storedRecord().events?.[0].drawDefinitions?.[0].structures?.[0]);
  return defined(
    matchUpsOf(structure)?.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition),
    `match ${roundNumber}/${roundPosition}`,
  );
}
const id = (roundNumber: number, roundPosition: number) => storedMatch(roundNumber, roundPosition).matchUpId;
const scored = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;

function generate() {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawId }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
}

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

/** the call is refused, the stored record is as it was, and nothing was announced */
function expectLeftAlone(matchUpId: string, outcome: MatchUpOutcome) {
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
      at: [m.roundNumber, m.roundPosition].join('/'),
      drawPositions: (m.drawPositions ?? []).filter(Boolean),
      players: m.sides?.map((side) => side.participantId),
      scored: m.score?.scoreStringSide1 ?? '',
      status: m.matchUpStatus,
      winner: m.winningSide,
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

/** the first-round match loses its stored result; whoever it sent on stays where they are */
function forgetResult() {
  const feeder = storedMatch(1, 1);
  feeder.matchUpStatus = TO_BE_PLAYED;
  delete feeder.winningSide;
  delete feeder.score;
}

describe('one player of an unplayed first-round match already sits in the second round', () => {
  it.each([1, 2])('a result won by that player (side %i) gives the draw a new one would be', (winningSide) => {
    // a new draw holding that one result
    generate();
    enter(id(1, 1), scored(winningSide));
    const expected = standing();

    forgetResult();
    expect(storedMatch(2, 1).drawPositions?.filter(Boolean)).toEqual([winningSide]);
    enter(id(1, 1), scored(winningSide));

    expect(standing()).toStrictEqual(expected);
  });

  it.each([1, 2])('the same holds after that player (side %i) has played on', (winningSide) => {
    function play() {
      enter(id(1, 1), scored(winningSide));
      enter(id(1, 2), scored(1));
      enter(id(2, 1), scored(1));
    }
    generate();
    play();
    const expected = standing();

    forgetResult();
    enter(id(1, 1), scored(winningSide));

    expect(standing()).toStrictEqual(expected);
  });

  it.each([1, 2])(
    'a result won by the other player is left alone once side %i has played on: two answers',
    (advanced) => {
      generate();
      enter(id(1, 1), scored(advanced));
      enter(id(1, 2), scored(1));
      enter(id(2, 1), scored(1));
      forgetResult();
      // the second round says one player came through, the new result says the other did
      for (const matchUpStatus of [undefined, WALKOVER, DEFAULTED] as const) {
        const other = 3 - advanced;
        expectLeftAlone(id(1, 1), matchUpStatus ? { matchUpStatus, winningSide: other } : scored(other));
      }
    },
  );
});

describe('both players of an unplayed first-round match sit in the second round', () => {
  function damage() {
    generate();
    const next = storedMatch(2, 1);
    expect(next.drawPositions?.filter(Boolean) ?? []).toEqual([]);
    next.drawPositions = [1, 2];
  }

  it.each([1, 2])('a winner (side %i) of the other match has no place there, and neither is moved for them', (side) => {
    damage();
    // which of the two holds the place owed to this winner is not known
    expectLeftAlone(id(1, 2), scored(side));
    expectLeftAlone(id(1, 2), { matchUpStatus: WALKOVER, winningSide: side });
    expect(storedMatch(2, 1).drawPositions).toEqual([1, 2]);
  });
});
