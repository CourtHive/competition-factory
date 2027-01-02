import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import {
  clear,
  drawId,
  generate,
  loserGoesTo,
  matches,
  played,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { setSubscriptions } from '@Global/state/globalState';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { stored } from './clearRecord';

// constants and types
import { CANCELLED, COMPLETED, SUSPENDED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function draw(named: number[], byLine = false, reverse = false) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  const tieFormat = {
    collectionDefinitions: [{ ...threeSingles.collectionDefinitions[0], matchUpCount: 1 }],
    winCriteria: { valueGoal: 1 },
  };
  generate(
    { drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 4, automated: false, eventType: TEAM, tieFormat },
    { scoring: { requireParticipantsForScoring: false } },
  );
  const first = (position: number) =>
    defined(matches().find((m) => m.stage === MAIN && m.roundNumber === 1 && m.roundPosition === position));
  const a = first(reverse ? 2 : 1);
  const b = first(reverse ? 1 : 2);
  const final = winnerGoesTo(a);
  const entries = defined(engine.getEvent({ drawId }).event?.entries);
  for (const drawPosition of named) {
    const participantId = defined(entries[drawPosition - 1]).participantId;
    expect(engine.assignDrawPosition({ drawId, drawPosition, structureId: a.structureId, participantId }).success).toBe(
      true,
    );
  }
  if (named.length)
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  function submit(matchUpId: string, outcome: MatchUpOutcome | typeof clear, manual = false) {
    const prepared = structuredClone(storedRecord());
    const call = playCall({
      prepared,
      params: { drawId, matchUpId, outcome, ...(manual && { disableAutoCalc: true }) },
    });
    expect(call.result.success, JSON.stringify(call.result)).toBe(true);
    expect(call.arrayStack).toBe(true);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  }
  const line = (m: typeof a) => defined(m.tieMatchUps?.[0]).matchUpId;
  const source = byLine ? line(a) : a.matchUpId;
  return {
    award: (winningSide: 1 | 2) =>
      submit(source, byLine ? played(winningSide) : { matchUpStatus: COMPLETED, winningSide }, !byLine),
    suspend: (onLine: boolean) => submit(onLine ? line(final) : final.matchUpId, { matchUpStatus: SUSPENDED }),
    other: () => submit(b.matchUpId, { matchUpStatus: COMPLETED, winningSide: 1 }, true),
    remove: () => submit(source, clear, !byLine),
    cancel: () => submit(b.matchUpId, { matchUpStatus: CANCELLED }),
    final: () => stored(final.matchUpId),
  };
}

function checkPositions(final: ReturnType<typeof stored>, positions: number[]) {
  expect(final.drawPositions ?? []).toEqual(positions);
  for (const side of final.sides ?? []) {
    if ('drawPosition' in side && side.drawPosition !== undefined) expect(positions).toContain(side.drawPosition);
  }
}

const all = [1, 2, 3, 4];
it('drops the first winner from the suspended final when the winner changes', () => {
  const d = draw([]);
  d.award(1);
  d.suspend(true);
  expect(d.final().sides?.find((s) => s.sideNumber === 1)).toMatchObject({ drawPosition: 1 });
  d.award(2);
  checkPositions(d.final(), [2]);
  const reversed = standing();
  const fresh = draw([]);
  fresh.award(2);
  fresh.suspend(true);
  expect(standing()).toEqual(reversed);
});

it.each([
  { how: 'open dual', named: [], byLine: false, onLine: false },
  { how: 'open final line', named: [], byLine: false, onLine: true },
  { how: 'named dual', named: all, byLine: false, onLine: false },
  { how: 'deciding line with the other teams unnamed', named: [1, 2], byLine: true, onLine: false },
  { how: 'named deciding line', named: all, byLine: true, onLine: false },
])('reverses, clears and cancels without leaving a departed team position, $how', ({ named, byLine, onLine }) => {
  const d = draw(named, byLine);
  d.award(1);
  d.suspend(onLine);
  d.other();
  checkPositions(d.final(), [1, 3]);
  d.award(2);
  checkPositions(d.final(), [2, 3]);
  const reversed = standing();
  d.remove();
  checkPositions(d.final(), [3]);
  const cleared = standing();
  d.cancel();
  checkPositions(d.final(), []);
  const cancelled = standing();

  const next = draw(named, byLine);
  next.award(2);
  next.other();
  if (onLine) next.suspend(true);
  expect(standing()).toEqual(reversed);
  const other = draw(named, byLine);
  other.other();
  if (onLine) other.suspend(true);
  expect(standing()).toEqual(cleared);
  const last = draw(named, byLine);
  last.cancel();
  if (onLine) last.suspend(true);
  expect(standing()).toEqual(cancelled);
});
it.each([true, false])('keeps the other side when a stored winner leaves, reverse %s', (reverse) => {
  const d = draw([], false, reverse);
  d.award(1);
  d.other();
  d.suspend(true);
  const keptSide = reverse ? 1 : 2;
  const kept = reverse ? 1 : 3;
  d.remove();
  checkPositions(d.final(), [kept]);
  expect(d.final().sides?.find((side) => side.sideNumber === keptSide)).toMatchObject({ drawPosition: kept });
  const cleared = standing();
  const fresh = draw([], false, reverse);
  fresh.other();
  fresh.suspend(true);
  expect(standing()).toEqual(cleared);
});

it('reads the team at the start of a clear, before it leaves the consolation', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generate(
    {
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      drawSize: 8,
      automated: false,
      eventType: TEAM,
      tieFormat: threeSingles,
    },
    { scoring: { requireParticipantsForScoring: false } },
  );
  const first = (position: number) =>
    defined(matches().find((m) => m.stage === MAIN && m.roundNumber === 1 && m.roundPosition === position));
  const entries = defined(engine.getEvent({ drawId }).event?.entries);
  const { structureId } = first(1);
  for (const [i, entry] of entries.entries()) {
    expect(
      engine.assignDrawPosition({ drawId, structureId, drawPosition: i + 1, participantId: entry.participantId })
        .success,
    ).toBe(true);
  }
  const a = first(1);
  const b = first(2);
  const loser = loserGoesTo(a);
  const next = winnerGoesTo(loser);
  const scored: MatchUpOutcome = {
    matchUpStatus: COMPLETED,
    winningSide: 1,
    score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 0, winningSide: 1 }] },
  };
  const walkover: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
  function enter(m: typeof a, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
    const prepared = structuredClone(storedRecord());
    const call = playCall({
      prepared,
      params: {
        drawId,
        matchUpId: m.matchUpId,
        outcome,
        disableAutoCalc: true,
        ...(propagateExitStatus && { propagateExitStatus }),
      },
    });
    expect(call.result.success, JSON.stringify(call.result)).toBe(true);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    return call.notices;
  }
  enter(a, walkover, true);
  enter(b, scored);
  enter(loser, { ...walkover, winningSide: 2 });
  enter(next, walkover);
  enter(first(3), scored);
  enter(first(4), scored);
  enter(loserGoesTo(first(3)), scored);
  enter(winnerGoesTo(next), walkover);
  enter(a, scored);
  const before = structuredClone(stored(next.matchUpId));
  expect(before.drawPositions).toEqual([1, 4]);
  expect(before.sides?.find((side) => side.sideNumber === 2)).toMatchObject({ drawPosition: 4, displaySideNumber: 2 });
  const notices = enter(b, { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } });
  // A named team's prepared side follows the existing named rule even if
  // the same plan has already removed its position assignment.
  const after = stored(next.matchUpId);
  expect(after.drawPositions).toEqual([1]);
  expect(after.sides).toEqual(before.sides);
  const reported = notices
    .filter((n) => n.startsWith(MODIFY_MATCHUP + ' '))
    .map((n) => JSON.parse(n.slice(MODIFY_MATCHUP.length + 1)).matchUp)
    .find((m) => m.matchUpId === next.matchUpId);
  expect(reported?.sides).toEqual(before.sides);
});
