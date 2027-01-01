import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { tallyParticipantResults } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import { clear, drawId, enter, generateTeams, lines, matches, played, standing } from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it } from 'vitest';
import { draw, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { COMPLETED, NOT_PLAYED } from '@Constants/matchUpStatusConstants';
import { MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { AD_HOC, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { SINGLES } from '@Constants/eventConstants';

const singles = {
  collectionId: 'singles',
  collectionName: 'Singles',
  matchUpType: SINGLES,
  matchUpFormat: 'SET3-S:6/TB7',
  matchUpCount: 3,
  scoreValue: 1,
};
const score = {
  sets: [{ setNumber: 1, side1Score: 0, side2Score: 2, winningSide: 2 }],
  scoreStringSide1: '0-2',
  scoreStringSide2: '2-0',
};
const outcome = { matchUpStatus: COMPLETED, winningSide: 2, score };
const unplayed = { matchUpStatus: NOT_PLAYED, score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] } };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

function group() {
  setClock('2026-10-25T00:01:00.000Z');
  const tieFormat = { collectionDefinitions: [singles], winCriteria: { aggregateValue: true } };
  generateTeams({ drawSize: 4, drawType: ROUND_ROBIN, tieFormat });
  const [hand, other] = matches().filter((m) => m.roundNumber === 1);
  expect(hand.sides?.map((s) => s.drawPosition)).toStrictEqual([1, 2]);
  return { hand, line: lines(other)[0] };
}

function positions() {
  return defined(positionAssignmentsOf(structuresOf(draw().structures?.[0])?.[0]));
}

function checkGames(matchUpId: string) {
  const hand = stored(matchUpId);
  expect(hand).toMatchObject({ ...outcome, disableAutoCalc: true });
  expect(hand).not.toHaveProperty('tieFormat');
  const assigned = positions();
  const expected = defined(tallyParticipantResults({ matchUps: matches() }).participantResults);
  const actual = Object.fromEntries(assigned.map((p) => [defined(p.participantId), p.tally]));
  expect.soft(actual).toStrictEqual(expected);
  expect.soft(assigned.find((p) => p.drawPosition === 1)?.tally).toMatchObject({ gamesWon: 0, gamesLost: 2 });
  expect.soft(assigned.find((p) => p.drawPosition === 2)?.tally).toMatchObject({ gamesWon: 2, gamesLost: 0 });
  return { standings: standing(), positions: structuredClone(assigned) };
}

it.each(['event', 'draw', 'container'])('counts the first hand-scored result with the %s format', (source) => {
  const { hand } = group();
  const prepared = structuredClone(storedRecord());
  const event = defined(prepared.events?.[0]);
  const definition = defined(event.drawDefinitions?.[0]);
  const container = defined(definition.structures?.[0]);
  const format = defined(event.tieFormat);
  if (source !== 'event') {
    delete event.tieFormat;
    if (source === 'draw') definition.tieFormat = format;
    else container.tieFormat = format;
  }
  const params = { drawId, matchUpId: hand.matchUpId, disableAutoCalc: true, outcome };
  const call = playCall({ prepared, params });
  expect(call.result).toStrictEqual({ success: true, context: {} });
  expect(call.arrayStack).toBe(true);
  expect(call.notices.some((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '))).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  checkGames(hand.matchUpId);
});

it.each([
  ['played', played(1)],
  ['not played', { matchUpStatus: NOT_PLAYED }],
  ['not played with points', unplayed],
] as const)('counts hand-scored games in either order with a line %s elsewhere', (_, result) => {
  function play(lineFirst: boolean) {
    const { hand, line } = group();
    if (lineFirst) enter(line, result);
    enter(hand, outcome, { disableAutoCalc: true });
    checkGames(hand.matchUpId);
    if (!lineFirst) enter(line, result);
    return checkGames(hand.matchUpId);
  }
  expect(play(true)).toStrictEqual(play(false));
});

it('keeps the other hand-scored result when a line is cleared', () => {
  const fresh = group();
  enter(fresh.hand, outcome, { disableAutoCalc: true });
  const expected = checkGames(fresh.hand.matchUpId);

  const { hand, line } = group();
  enter(hand, outcome, { disableAutoCalc: true });
  enter(line, unplayed);
  checkGames(hand.matchUpId);
  enter(line, clear);
  expect(checkGames(hand.matchUpId)).toStrictEqual(expected);
});

it('counts no games from a played line before the hand score is entered', () => {
  const { hand } = group();
  for (const { matchUpId } of matches()) expect(engine.disableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
  enter(defined(lines(hand)[0]), played(1, '6-1 6-2'));
  expect(stored(hand.matchUpId)).not.toHaveProperty('score');
  const expected = defined(engine.tallyParticipantResults({ matchUps: matches() }).participantResults);
  for (const { participantId, tally } of positions()) {
    expect(tally).toStrictEqual(expected[defined(participantId)]);
    expect(tally).toMatchObject({ gamesWon: 0, gamesLost: 0 });
  }
});

it('counts a hand-scored result in an ad hoc team draw with the event games format', () => {
  setClock('2026-10-25T00:01:00.000Z');
  const tieFormat = { collectionDefinitions: [singles], winCriteria: { aggregateValue: true } };
  generateTeams({ drawSize: 8, drawType: AD_HOC, automated: true, roundsCount: 3, tieFormat });
  const hand = defined(matches()[0]);
  const prepared = structuredClone(storedRecord());
  const params = { drawId, matchUpId: hand.matchUpId, disableAutoCalc: true, outcome };
  const call = playCall({ prepared, params });
  expect(call.result).toStrictEqual({ success: true, context: {} });
  expect(call.arrayStack).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.notices.some((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '))).toBe(true);
  expect(stored(hand.matchUpId)).toMatchObject({ ...outcome, disableAutoCalc: true });
  const assigned = defined(positionAssignmentsOf(draw().structures?.[0]));
  const expected = defined(engine.tallyParticipantResults({ matchUps: matches() }).participantResults);
  const actual = Object.fromEntries(assigned.map((p) => [defined(p.participantId), p.tally]));
  expect(actual).toStrictEqual(expected);
  const [first, second] = defined(hand.sides);
  expect(actual[defined(first.participantId)]).toMatchObject({ gamesWon: 0, gamesLost: 2 });
  expect(actual[defined(second.participantId)]).toMatchObject({ gamesWon: 2, gamesLost: 0 });
});
