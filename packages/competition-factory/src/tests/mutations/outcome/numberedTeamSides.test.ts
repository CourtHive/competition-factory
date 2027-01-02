import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as teamPlan from '@Mutate/matchUps/outcome/plan/teamPlan';
import { byId, drawId, generate, loserGoesTo, matches, standing, winnerGoesTo } from './ruleExamples/standingDraw';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { stored } from './clearRecord';

// constants and types
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MAIN,
} from '@Constants/drawDefinitionConstants';
import { COMPLETED, DOUBLE_DEFAULT, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function start(params: object) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  generate({ eventType: TEAM, tieFormat: threeSingles, ...params });
}

function first(roundPosition: number) {
  return defined(matches().find((m) => m.stage === MAIN && m.roundNumber === 1 && m.roundPosition === roundPosition));
}

function apply(matchUpId: string, sideNumber: number) {
  const dual = byId(matchUpId);
  const side = defined(dual.sides?.find((s) => s.sideNumber === sideNumber));
  const participantId = defined(side.participant?.individualParticipantIds?.[0]);
  const collectionId = defined(dual.tieMatchUps?.[0].collectionId);
  const lineUp = [{ participantId, collectionAssignments: [{ collectionId, collectionPosition: 1 }] }];
  expect(engine.applyLineUps({ drawId, matchUpId, lineUps: [lineUp] }).success).toBe(true);
  return participantId;
}

function report(matchUpId: string) {
  const reported: MatchUp[] = [];
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (messages: { matchUp: MatchUp }[]) => {
        for (const { matchUp } of messages)
          if (matchUp.matchUpId === matchUpId) reported.push(structuredClone(matchUp));
      },
    },
  });
  return reported;
}
const sideOf = (match: MatchUp, n: number) => defined(match.sides?.find((s) => s.sideNumber === n));
function reloadDual(matchUpId: string, reverse: boolean) {
  const record = structuredClone(storedRecord());
  const raw = defined(
    record.events?.[0].drawDefinitions?.[0].structures
      ?.flatMap((s) => matchUpsOf(s) ?? [])
      .find((m) => m.matchUpId === matchUpId),
  );
  expect(raw.sides?.map((s) => s.sideNumber)).toStrictEqual([1, 2]);
  if (reverse) raw.sides?.reverse();
  expect(engine.setState(record).success).toBe(true);
}

function prepare(matchUpId: string, reverse: boolean, reload = false) {
  const player = new Map<number, string>();
  for (const side of reverse ? [2, 1] : [1, 2]) player.set(side, apply(matchUpId, side));
  if (reload) reloadDual(matchUpId, reverse);
  const current = stored(matchUpId);
  expect(sideOf(current, 1).lineUp?.[0].participantId).toBe(player.get(1));
  expect(current.sides?.map((s) => s.sideNumber)).toStrictEqual(reverse ? [2, 1] : [1, 2]);
  const kept = structuredClone(sideOf(current, 2).lineUp);
  expect(kept?.[0].participantId).toBe(player.get(2));
  const notices = report(matchUpId);
  return () => {
    for (const match of [stored(matchUpId), defined(notices.at(-1))]) {
      expect(sideOf(match, 2).lineUp).toStrictEqual(kept);
      expect(sideOf(match, 1).lineUp?.length ?? 0).toBe(0);
    }
  };
}

it.each([false, true])('keeps the other finalist’s line-up when the team with a bye leaves, reversed %s', (reverse) => {
  start({ drawSize: 4, participantsCount: 3 });
  const bye = first(1);
  const other = first(2);
  expect(bye.drawPositions).toContain(1);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: other.matchUpId,
      outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    }).success,
  ).toBe(true);
  const final = winnerGoesTo(other);
  const check = prepare(final.matchUpId, reverse);
  expect(engine.removeDrawPositionAssignment({ drawId, structureId: bye.structureId, drawPosition: 1 }).success).toBe(
    true,
  );
  check();
  const left = standing();
  start({ drawSize: 4, participantsCount: 3 });
  expect(
    engine.removeDrawPositionAssignment({ drawId, structureId: first(1).structureId, drawPosition: 1 }).success,
  ).toBe(true);
  const fresh = first(2);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: fresh.matchUpId,
      outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    }).success,
  ).toBe(true);
  apply(winnerGoesTo(fresh).matchUpId, 2);
  expect(standing()).toEqual(left);
});

it.each([false, true])('keeps the opponent’s line-up on replacing a team, reversed %s', (reverse) => {
  start({ drawSize: 4, automated: false });
  const { structureId, matchUpId } = first(1);
  const entries = defined(engine.getEvent({ drawId }).event?.entries);
  const assign = (drawPosition: number, index: number) => {
    const participantId = defined(entries[index]).participantId;
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
  };
  assign(1, 0);
  assign(2, 1);
  const check = prepare(matchUpId, reverse, true);
  assign(1, 2);
  check();
  const replaced = standing();
  start({ drawSize: 4, automated: false });
  assign(1, 2);
  assign(2, 1);
  apply(first(1).matchUpId, 2);
  expect(standing()).toEqual(replaced);
});

function score(matchUpId: string, winningSide: 1 | 2) {
  const prepared = structuredClone(storedRecord());
  const set = {
    setNumber: 1,
    winningSide,
    side1Score: winningSide === 1 ? 2 : 0,
    side2Score: winningSide === 2 ? 2 : 0,
  };
  const outcome = { matchUpStatus: COMPLETED, winningSide, score: { sets: [set] } };
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome, disableAutoCalc: true } });
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  return call;
}

for (const drawType of [FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, COMPASS]) {
  for (const side of [1, 2]) {
    it(`${drawType} checks the line-up of the departing loser with only side ${side} filled`, () => {
      function correct(reverse: boolean) {
        start({ drawType, drawSize: 8 });
        const a = first(1);
        const b = first(2);
        score(a.matchUpId, 1);
        score(b.matchUpId, 1);
        const next = loserGoesTo(a);
        const player = apply(next.matchUpId, side);
        reloadDual(next.matchUpId, reverse);
        // The wrong decision can still produce the right result on a retry.
        // Check what the planner reads on the public call as well as what the caller sees.
        const observe = vi.spyOn(teamPlan, 'dualLineUpOps');
        const call = score(a.matchUpId, 2);
        expect(observe).toHaveBeenCalled();
        const held = observe.mock.results.some((r) => r.value === false);
        observe.mockRestore();
        expect(held).toBe(side === 1);
        const after = stored(next.matchUpId);
        expect(sideOf(after, 1).lineUp?.length ?? 0).toBe(0);
        if (side === 2) expect(sideOf(after, 2).lineUp?.[0].participantId).toBe(player);
        return { reply: call.result, draw: standing() };
      }
      const forward = correct(false);
      expect(correct(true)).toStrictEqual(forward);
      start({ drawType, drawSize: 8 });
      score(first(1).matchUpId, 2);
      score(first(2).matchUpId, 1);
      if (side === 2) apply(loserGoesTo(first(1)).matchUpId, 2);
      expect(standing()).toStrictEqual(forward.draw);
    });
  }
}

it('keeps the same final line-up and notices when a hand-set winner becomes a walkover', () => {
  start({ drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8 });
  const generated = generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId });
  const source = first(3);
  const saved = structuredClone(storedRecord());
  const finalId = winnerGoesTo(winnerGoesTo(source)).matchUpId;
  const otherId = winnerGoesTo(loserGoesTo(source)).matchUpId;
  const team = defined(source.sides?.find((side) => side.sideNumber === 1)?.participantId);
  const lineUp = defined(generated.lineUps?.[team]);
  expect(lineUp).toHaveLength(3);

  function change(reverse: boolean) {
    let prepared = structuredClone(saved);
    function send(matchUpId: string, outcome: object, flags: object = {}) {
      if (reverse) {
        for (const structure of prepared.events?.[0].drawDefinitions?.[0].structures ?? []) {
          for (const m of matchUpsOf(structure) ?? [])
            if (m.sides?.length === 2) m.sides.sort((a, b) => defined(b.sideNumber) - defined(a.sideNumber));
        }
      }
      const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...flags } });
      expect(call.result.success).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      prepared = structuredClone(storedRecord());
      return call;
    }

    send(first(4).matchUpId, { matchUpStatus: DOUBLE_DEFAULT }, { propagateExitStatus: true });
    send(source.matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
    const before = standing();
    const call = send(source.matchUpId, { winningSide: 1, matchUpStatus: WALKOVER });
    const final = stored(finalId);
    expect(final.drawPositions).toStrictEqual([5]);
    expect(sideOf(final, 2).lineUp).toStrictEqual(lineUp);
    const updated = call.notices
      .filter((n) => n.startsWith(MODIFY_MATCHUP + ' '))
      .map((n): MatchUp => JSON.parse(n.slice(MODIFY_MATCHUP.length + 1)).matchUp);
    expect(updated.map((m) => m.matchUpId)).toEqual(expect.arrayContaining([finalId, otherId]));
    expect(sideOf(defined(updated.find((m) => m.matchUpId === finalId)), 2).lineUp).toStrictEqual(lineUp);
    expect(call.notices.some((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '))).toBe(true);
    return { before, after: standing(), reply: call.result, notices: updated.map((m) => m.matchUpId) };
  }

  const normal = change(false);
  expect(change(true)).toStrictEqual(normal);
});
