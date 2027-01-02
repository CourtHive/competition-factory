import {
  at,
  drawId,
  enter,
  generate,
  generateTeams,
  loserGoesTo,
  loserOf,
  played,
  players,
  standing,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { expectNoScore, expectPlainSuccess } from './emptyResultChecks';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { draw, snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { ADAPTIVE, DOUBLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const east = (position: number) => at('East', 1, position);
const walkover = { winningSide: 1, matchUpStatus: WALKOVER };
const original = played(1, '6-1 6-2');
const corrected = played(1, '6-3 6-1');
const closer = played(1, '6-4 6-3');

it.each([SINGLES, DOUBLES])('%s clears the score without a loser selection', (eventType) => {
  generate(
    { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, automated: false, eventType },
    { scoring: { requireParticipantsForScoring: false } },
  );
  const structureId = defined(draw().structures?.[0].structureId);
  const entrants = defined(draw().entries);
  for (const drawPosition of [1, 3, 5, 7]) {
    const participantId = defined(entrants[drawPosition - 1]).participantId;
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
  }

  const { matchUpId } = at('Main', 1, 1);
  const nextId = at('Main', 2, 1).matchUpId;
  function change(outcome: object) {
    const prepared = structuredClone(storedRecord());
    const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
    expectPlainSuccess(call.result);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    return call.notices
      .filter((notice) => notice.startsWith(MODIFY_MATCHUP + ' '))
      .map((notice) => JSON.parse(notice.slice(MODIFY_MATCHUP.length + 1)).matchUp.matchUpId);
  }

  // The winner advances on the first call. Changing how they won leaves them in place.
  expect(change(original)).toStrictEqual([matchUpId, nextId]);
  expect(stored(matchUpId).score?.scoreStringSide1).toBe('6-1 6-2');
  expect(stored(nextId).drawPositions).toStrictEqual([1]);
  expect(change(walkover)).toContain(matchUpId);
  expect(stored(matchUpId).matchUpStatus).toBe(WALKOVER);
  expectNoScore(matchUpId);
  expect(stored(nextId).drawPositions).toStrictEqual([1]);
});

function prepare(eventType: string, position: number, selection: number, score: object) {
  setClock('2026-10-25T00:01:00.000Z');
  generate({ drawType: ADAPTIVE, drawSize: 6, eventType });
  // Keep the same ranking of the unselected losers on both draws, even after the score correction.
  for (const slot of [1, 2, 3]) {
    const other = slot < position ? closer : original;
    enter(east(slot), slot === position ? score : other);
  }
  const receiver = () => loserGoesTo(east(position));
  expect(players(receiver).filter(Boolean)).toHaveLength(0);
  if (!selection) return;

  const { structureId } = east(position);
  const participantId = defined(loserOf(east(selection)));
  const params = { drawId, structureId, roundNumber: 1, participantId, random: () => 0 };
  expect(engine.luckyDrawAdvancement(params).success).toBe(true);
  const remaining = [1, 2, 3].filter((slot) => slot !== selection).map((slot) => loserOf(east(slot)));
  expect(players(receiver)).toStrictEqual(remaining);
}

const entries = [
  ['identical result', original, original],
  ['winner only', { winningSide: 1 }, original],
  ['corrected score', corrected, corrected],
] as const;

for (const eventType of [SINGLES, DOUBLES]) {
  for (const [position, selection, when] of [
    [1, 0, 'before selection'],
    [1, 3, 'with this loser in the seat'],
    [1, 1, 'with another loser in the seat'],
    [2, 3, 'with the second loser in the seat'],
    [3, 1, 'after a preceding loser was selected'],
  ] as const) {
    it.each(entries)(`${eventType} %s ${when}`, (_, outcome, score) => {
      prepare(eventType, position, selection, score);
      const expected = standing();
      const fresh = snapshot().record;

      prepare(eventType, position, selection, original);
      const { matchUpId } = east(position);
      const receiver = () => loserGoesTo(east(position));
      const prepared = structuredClone(storedRecord());
      const linked = structuredClone(stored(receiver().matchUpId));
      const seats = players(receiver);
      const copy = vi.spyOn(recording, 'recordWholeCall').mockClear();
      const oldWrite = vi.spyOn(writer, 'setMatchUpState').mockClear();
      const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
      expect.soft(copy).not.toHaveBeenCalled();
      expect.soft(oldWrite).not.toHaveBeenCalled();
      expect(call.arrayStack).toBe(true);
      expect(call.result).toStrictEqual({ success: true, context: {} });
      expect(players(receiver)).toStrictEqual(seats);
      expect(standing()).toStrictEqual(expected);
      expect(stored(receiver().matchUpId)).toStrictEqual(linked);
      expect(snapshot().record).toStrictEqual(fresh);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      const topics = ['modifyDrawDefinition', 'modifyMatchUp'];
      if (score === corrected) topics.push('updateInContextMatchUp');
      expect(call.notices.map((notice) => notice.split(' ')[0])).toStrictEqual(topics);
      for (const notice of call.notices.slice(1)) expect(notice).toContain(matchUpId);
    });
  }
}

function repeatWin(matchUpId: string, outcome: object) {
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  expect(call.arrayStack).toBe(true);
  expect(call.result).toStrictEqual({ success: true, context: {} });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.notices.map((notice) => notice.split(' ')[0])).toStrictEqual([
    'modifyDrawDefinition',
    'modifyMatchUp',
    'updateInContextMatchUp',
  ]);
  for (const notice of call.notices.slice(1)) expect(notice).toContain(matchUpId);
}

it('keeps the winning position when the result changes to a default without a loser link', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generate({ drawSize: 8, automated: false }, { scoring: { requireParticipantsForScoring: false } });
  const { matchUpId } = at('Main', 1);
  const next = () => stored(at('Main', 2).matchUpId);
  enter(at('Main', 1), original);
  expect(next().drawPositions).toStrictEqual([1]);
  const before = structuredClone(next());
  repeatWin(matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(next()).toStrictEqual(before);
  expect(stored(matchUpId).score).toStrictEqual(original.score);
  // On a fresh draw with players, the same default with the standing points sends the winner's position.
  const resultsByPosition = () =>
    standing().map(({ at, positions, score, status, winner }) => ({
      at,
      positions,
      score,
      status,
      winner,
    }));
  const expected = resultsByPosition();
  generate();
  enter(at('Main', 1), { ...original, matchUpStatus: DEFAULTED });
  expect(resultsByPosition()).toStrictEqual(expected);
});

for (const eventType of [SINGLES, DOUBLES]) {
  it(`${eventType} keeps the separately placed loser beside a BYE when the winner takes a walkover`, () => {
    const receiver = () => loserGoesTo(east(2));
    function place(score: object) {
      setClock('2026-10-25T00:01:00.000Z');
      generate({ drawType: ADAPTIVE, drawSize: 6, eventType });
      enter(east(1), closer);
      enter(east(2), score);
      // The third loser ranks last even when both losers gave walkovers.
      enter(east(3), walkover);
      const seat = { drawId, structureId: receiver().structureId, drawPosition: 2 };
      expect(engine.assignDrawPositionBye(seat).success).toBe(true);
      const participantId = defined(loserOf(east(1)));
      const params = { drawId, structureId: east(1).structureId, roundNumber: 1, participantId, random: () => 0 };
      expect(engine.luckyDrawAdvancement(params).success).toBe(true);
      expect(players(receiver)).toStrictEqual([defined(loserOf(east(2))), undefined]);
      expect(receiver().sides?.[1].bye).toBe(true);
    }

    place(walkover);
    const expected = standing();
    const fresh = snapshot().record;
    place(original);
    const linked = structuredClone(stored(receiver().matchUpId));
    repeatWin(east(2).matchUpId, walkover);
    expect(standing()).toStrictEqual(expected);
    expect(stored(receiver().matchUpId)).toStrictEqual(linked);
    expect(snapshot().record).toStrictEqual(fresh);
  });
}

const defaulted = { winningSide: 1, matchUpStatus: DEFAULTED };
const carry = { propagateExitStatus: true };
const withdraw = { propagateExitStatus: false };
const receiverOfSecond = () => stored(loserGoesTo(east(2)).matchUpId);

function repeatSecond(outcome: object, extra: object, topics: string[], context = true) {
  const prepared = structuredClone(storedRecord());
  const params = { drawId, matchUpId: east(2).matchUpId, outcome, ...extra };
  const call = playCall({ prepared, params });
  expect(call.arrayStack).toBe(true);
  expect(call.result).toStrictEqual(context ? { success: true, context: {} } : { success: true });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.notices.map((notice) => notice.split(' ')[0])).toStrictEqual(['modifyDrawDefinition', ...topics]);
  return call.notices.slice(1);
}

function selectThird(eventType: string, result: object, extra = {}) {
  setClock('2026-10-25T00:01:00.000Z');
  generate({ drawType: ADAPTIVE, drawSize: 6, eventType });
  enter(east(1), original);
  enter(east(2), result, extra);
  enter(east(3), original);
  const participantId = defined(loserOf(east(3)));
  const params = { drawId, structureId: east(3).structureId, roundNumber: 1, participantId, random: () => 0 };
  expect(engine.luckyDrawAdvancement(params).success).toBe(true);
  expect(players(loserGoesTo(east(2)))).toStrictEqual([loserOf(east(1)), loserOf(east(2))]);
}

const restated = ['modifyMatchUp', 'modifyMatchUp', 'updateInContextMatchUp', 'updateInContextMatchUp'];
const withdrawn = ['modifyPositionAssignments', 'modifyMatchUp', 'modifyMatchUp', 'updateInContextMatchUp'];

for (const eventType of [SINGLES, DOUBLES]) {
  it(`${eventType} changing the win to a walkover keeps the two selected positions without a new award`, () => {
    selectThird(eventType, walkover, carry);
    const fresh = snapshot().record;
    const expected = standing();
    selectThird(eventType, original);
    const before = structuredClone(receiverOfSecond());
    const notices = repeatSecond(walkover, carry, ['modifyMatchUp', 'updateInContextMatchUp']);
    for (const notice of notices) expect(notice).toContain(east(2).matchUpId);
    expect(receiverOfSecond()).toStrictEqual(before);
    expect(receiverOfSecond()).not.toHaveProperty('sideExitProvenance');
    expect(standing()).toStrictEqual(expected);
    expect(snapshot().record).toStrictEqual(fresh);
  });

  it(`${eventType} a walkover already carried after selection changes with its source`, () => {
    selectThird(eventType, defaulted);
    enter(east(2), defaulted, carry);
    expect(receiverOfSecond().matchUpStatus).toBe(DEFAULTED);
    const fresh = snapshot().record;
    const expected = standing();

    selectThird(eventType, walkover);
    enter(east(2), walkover, carry);
    expect(receiverOfSecond().matchUpStatus).toBe(WALKOVER);
    const notices = repeatSecond(defaulted, carry, restated);
    expect(notices.some((notice) => notice.includes(receiverOfSecond().matchUpId))).toBe(true);
    expect(standing()).toStrictEqual(expected);
    expect(snapshot().record).toStrictEqual(fresh);
  });
}

it.each([
  ['changes to a default', defaulted, carry, restated],
  ['is withdrawn on false', walkover, withdraw, withdrawn],
  ['stays when the flag is omitted', walkover, {}, ['modifyMatchUp']],
] as const)('a team walkover carried to the next match %s', (_, outcome, extra, topics) => {
  setClock('2026-10-25T00:01:00.000Z');
  const start = () => generateTeams({ drawType: ADAPTIVE, drawSize: 6 });
  start();
  enter(east(2), outcome, extra === withdraw ? withdraw : carry);
  const fresh = snapshot().record;
  const expected = standing();

  start();
  enter(east(2), walkover, carry);
  expect(receiverOfSecond().matchUpStatus).toBe(WALKOVER);
  expect(receiverOfSecond()).toHaveProperty('sideExitProvenance');
  repeatSecond(outcome, extra, [...topics], 'propagateExitStatus' in extra);
  if (extra === withdraw) expect(receiverOfSecond()).not.toHaveProperty('sideExitProvenance');
  expect(standing()).toStrictEqual(expected);
  expect(snapshot().record).toStrictEqual(fresh);
});

it('a team walkover repeated before selection keeps the original reply and leaves the receiver open', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawType: ADAPTIVE, drawSize: 6 });
  enter(east(2), walkover);
  const fresh = snapshot().record;
  expect(receiverOfSecond()).not.toHaveProperty('sideExitProvenance');
  const notices = repeatSecond(walkover, {}, ['modifyMatchUp'], false);
  expect(notices[0]).toContain(east(2).matchUpId);
  expect(snapshot().record).toStrictEqual(fresh);
});

it('a repeated team default with no losing team leaves the next match untouched', () => {
  setClock('2026-10-25T00:01:00.000Z');
  const profile = { drawType: DOUBLE_ELIMINATION, eventType: TEAM, tieFormat: threeSingles, automated: false };
  generate(profile, { scoring: { requireParticipantsForScoring: false } });
  const structureId = at('Main', 1).structureId;
  const participantId = defined(draw().entries?.[0].participantId);
  expect(engine.assignDrawPosition({ drawId, structureId, drawPosition: 1, participantId }).success).toBe(true);
  enter(at('Main', 1), defaulted);
  const { matchUpId } = at('Main', 1);
  const next = () => stored(at('Main', 2).matchUpId);
  expect(next()).not.toHaveProperty('sides');
  const fresh = snapshot().record;
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome: defaulted } });
  expect(call.arrayStack).toBe(true);
  expect(call.result).toStrictEqual({ success: true, context: {} });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.notices.map((notice) => notice.split(' ')[0])).toStrictEqual(['modifyDrawDefinition', 'modifyMatchUp']);
  expect(call.notices[1]).toContain(matchUpId);
  expect(next()).not.toHaveProperty('sides');
  expect(snapshot().record).toStrictEqual(fresh);
});
