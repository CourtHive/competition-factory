import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { at, clear, drawId, generate, lines, played, standing } from './ruleExamples/standingDraw';
import { setSubscriptions } from '@Global/state/globalState';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { defined } from '@Tests/helpers/defined';
import { afterEach, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { stored } from './clearRecord';

// constants
import {
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { TEAM } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function start(drawSize = 8, participantsCount = drawSize) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  generate({ drawType: SINGLE_ELIMINATION, drawSize, participantsCount, eventType: TEAM, tieFormat: threeSingles });
}
const dual = (r: number, p = 1) => at('Main', r, p).matchUpId;
const line = (r: number, p: number, n: number) =>
  defined(lines(at('Main', r, p)).find((m) => m.collectionPosition === n)).matchUpId;

function send(matchUpId: string, outcome: object, flags: object = {}, reversed = false) {
  const prepared = structuredClone(storedRecord());
  if (reversed) {
    // The reader reloads the same saved draw in side 2, side 1 order after every call.
    for (const structure of prepared.events?.[0].drawDefinitions?.[0].structures ?? []) {
      for (const m of matchUpsOf(structure) ?? [])
        if (m.sides?.length === 2) m.sides.sort((a, b) => defined(b.sideNumber) - defined(a.sideNumber));
    }
  }
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...flags } });
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  return call.notices;
}

function score(winningSide: number) {
  const set = {
    setNumber: 1,
    winningSide,
    side1Score: winningSide === 1 ? 2 : 0,
    side2Score: winningSide === 1 ? 0 : 2,
  };
  return { winningSide, matchUpStatus: COMPLETED, score: { sets: [set] } };
}
const hand = { disableAutoCalc: true };
const doubleWalk = { matchUpStatus: DOUBLE_WALKOVER };
function check(id: string, position: number, departed: number, notices?: string[]) {
  const m = stored(id);
  expect(m.drawPositions).toStrictEqual([position]);
  for (const side of m.sides ?? []) {
    if (!('drawPosition' in side)) {
      expect(side).not.toHaveProperty('displaySideNumber');
      continue;
    }
    expect(side.drawPosition).not.toBe(departed);
    expect(side.drawPosition).toBe(position);
  }
  if (!notices) return;
  const updates = notices
    .filter((n) => n.startsWith(MODIFY_MATCHUP + ' '))
    .map((n) => JSON.parse(n.slice(MODIFY_MATCHUP.length + 1)).matchUp)
    .filter((t) => t.matchUpId === id);
  expect(updates.length).toBeGreaterThan(0);
  for (const update of updates) {
    expect(update.drawPositions).toStrictEqual(m.drawPositions);
    expect(update.sides).toStrictEqual(m.sides);
  }
}

it('removes the departing team from the stored sides of a cancelled final', () => {
  function play(early: boolean) {
    start();
    send(dual(1), score(1), hand);
    send(dual(1, 4), { matchUpStatus: DOUBLE_DEFAULT }, hand);
    send(dual(1, 2), doubleWalk, { ...hand, propagateExitStatus: true });
    if (early) {
      send(dual(1, 3), score(1), hand);
      expect(stored(dual(3)).drawPositions).toStrictEqual([1, 5]);
    }
    send(dual(3), { matchUpStatus: CANCELLED }, hand);
    const notices = send(dual(1, 3), doubleWalk, { ...hand, propagateExitStatus: true });
    check(dual(3), 1, 5, early ? notices : undefined);
    return standing();
  }
  expect(play(true)).toStrictEqual(play(false));
});

it('drops the former finalist when a line changes after the final was cleared', () => {
  function play(early: boolean) {
    start(4);
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const retired = { ...played(2, '6-1 2-0'), matchUpStatus: RETIRED, winningSide: 2 };
    if (early) send(line(1, 2, 2), retired);
    send(dual(1), played(2, '7-5 7-5'), hand);
    send(line(1, 2, 3), { matchUpStatus: WALKOVER, winningSide: 2 });
    if (early) {
      send(line(2, 1, 3), played(1));
      send(dual(2), clear);
      expect(stored(dual(2)).drawPositions).toStrictEqual([2, 4]);
    }
    // The default changes the winner while the points played before retirement stand.
    const notices = send(line(1, 2, 2), {
      matchUpStatus: DEFAULTED,
      winningSide: 1,
      ...(!early && { score: retired.score }),
    });
    check(dual(2), 2, 4, early ? notices : undefined);
    return standing();
  }
  expect(play(true)).toStrictEqual(play(false));
});

it('keeps the team with the bye when both results are cleared in reversed storage order', () => {
  start(8, 6);
  const before = standing();
  send(dual(1, 3), score(1), hand, true);
  send(dual(2, 2), score(2), hand, true);
  send(dual(2, 2), clear, hand, true);
  expect(stored(dual(2, 2)).drawPositions).toStrictEqual([5, 8]);
  const notices = send(dual(1, 3), clear, hand, true);
  check(dual(2, 2), 8, 5, notices);
  expect(standing()).toStrictEqual(before);
});
