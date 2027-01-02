import {
  byId,
  clear,
  drawId,
  generate,
  loserGoesTo,
  matches,
  played,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import * as reservations from '@Mutate/matchUps/outcome/plan/restoredReservation';
import { unplacedDoubleExit } from '@Mutate/matchUps/outcome/plan/planShared';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { draw, stored } from './clearRecord';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

describe.each([SINGLES, DOUBLES, TEAM])('taking back an award before assignment, %s', (eventType) => {
  const team = eventType === TEAM;
  const win = team ? { matchUpStatus: COMPLETED, winningSide: 1 } : played(1);
  const double = { matchUpStatus: DOUBLE_WALKOVER };
  const walk = { matchUpStatus: WALKOVER, winningSide: 1 };

  function start(drawType: string, assigned: boolean, propagateBye = true) {
    setSubscriptions({ subscriptions: {} });
    setClock('2026-10-25T00:01:00.000Z');
    const profile = { drawType, eventType, drawSize: 8, automated: assigned, ...(team && { tieFormat: threeSingles }) };
    generate(profile, {
      scoring: { requireParticipantsForScoring: false },
      progression: { doubleExitPropagateBye: propagateBye },
    });
    const structureId = defined(draw().structures?.[0].structureId);
    const first = (position: number) =>
      defined(
        matches().find((m) => m.structureId === structureId && m.roundNumber === 1 && m.roundPosition === position),
      );
    const target = (position: number) => winnerGoesTo(first(position)).matchUpId;
    const enter = (position: number, outcome: object) => {
      const prepared = structuredClone(storedRecord());
      const params = {
        drawId,
        matchUpId: first(position).matchUpId,
        outcome: structuredClone(outcome),
        ...(team && { disableAutoCalc: true }),
      };
      const call = playCall({ prepared, params });
      expect(call.result.success, JSON.stringify(call.result)).toBe(true);
      expect(call.arrayStack).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      return call.result;
    };
    function assign(drawPosition: number) {
      const entries = defined(engine.getEvent({ drawId }).event?.entries);
      const participantId = defined(entries[drawPosition - 1].participantId);
      expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
      return participantId;
    }
    return { enter, target, first, assign };
  }

  // Read the real keys. In particular a withdrawn receipt must disappear.
  function result(id: string) {
    const keys = ['drawPositions', 'matchUpStatus', 'winningSide', 'score', 'matchUpStatusCodes', 'sideExitProvenance'];
    const read = (m: object): Partial<ReturnType<typeof stored>> =>
      Object.fromEntries(Object.entries(m).filter(([key]) => keys.includes(key)));
    const match = stored(id);
    return structuredClone({ ...read(match), lines: match.tieMatchUps?.map(read) });
  }

  // The named TEAM final keeps dev's single receipt. The open final carries both.
  function compareFinal(open: ReturnType<typeof result>[], named: ReturnType<typeof result>[], awardAt: 1 | 3) {
    if (!team) {
      expect(open).toStrictEqual(named);
      return;
    }
    const feeder = (position: number) =>
      winnerGoesTo(
        defined(
          matches().find(
            (m) =>
              m.structureId === draw().structures?.[0].structureId &&
              m.roundNumber === 1 &&
              m.roundPosition === position,
          ),
        ),
      );
    const award = feeder(awardAt);
    const exit = feeder(4 - awardAt);
    const key = (m: typeof award) => JSON.stringify(['winner', m.structureId, m.matchUpId]);
    const one = {
      [key(exit)]: { matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER, sourceMatchUpId: exit.matchUpId },
    };
    expect(named.at(-1)?.sideExitProvenance).toStrictEqual(one);
    expect(open.at(-1)?.sideExitProvenance).toStrictEqual({
      ...one,
      [key(award)]: { previousMatchUpStatus: WALKOVER, sourceMatchUpId: award.matchUpId },
    });
    expect(open).toStrictEqual([
      ...named.slice(0, -1),
      { ...named.at(-1), sideExitProvenance: open.at(-1)?.sideExitProvenance },
    ]);
  }

  for (const type of [COMPASS, FEED_IN_CHAMPIONSHIP]) {
    it.each([
      ['clear', clear],
      ['walkover', walk],
    ] as const)('%s after the other feeder won in ' + type, (_, change) => {
      const assigned = start(type, true);
      assigned.enter(2, win);
      assigned.enter(1, double);
      const award = result(assigned.target(1));
      const reply = assigned.enter(1, change);
      const expected = result(assigned.target(1));

      const fresh = start(type, false);
      fresh.enter(2, win);
      if (change === walk) fresh.enter(1, walk);
      const freshResult = result(fresh.target(1));
      const freshDraw = standing();

      const { enter, target } = start(type, false);
      enter(2, win);
      enter(1, double);
      expect(result(target(1))).toStrictEqual(award);
      expect(stored(target(1)).winningSide).toBe(2);
      expect(enter(1, change)).toStrictEqual(reply);
      expect(stored(target(1)).drawPositions).toStrictEqual(change === walk ? [1, 3] : [3]);
      expect(result(target(1))).toStrictEqual(freshResult);
      expect(result(target(1))).toStrictEqual(expected);
      expect(standing()).toStrictEqual(freshDraw);
    });
  }

  it.each([
    [DOUBLE_WALKOVER, WALKOVER],
    [DOUBLE_DEFAULT, DEFAULTED],
  ] as const)('places a named loser when replacing %s with %s', (previous, status) => {
    function correct(replace: boolean) {
      const { enter, target, first, assign } = start(COMPASS, false);
      const loser = assign(2);
      enter(2, win);
      if (replace) {
        enter(1, { matchUpStatus: previous });
        expect(unplacedDoubleExit(first(1))).toBe(false);
      }
      const reply = enter(1, { matchUpStatus: status, winningSide: 1 });
      const linked = loserGoesTo(first(1));
      expect(linked.sides?.map((side) => side.participantId)).toContain(loser);
      expect(stored(target(1)).drawPositions).toStrictEqual([1, 3]);
      return { reply, local: result(target(1)), linked: result(linked.matchUpId), draw: standing() };
    }
    const fresh = correct(false);
    expect(correct(true)).toStrictEqual(fresh);
  });

  it.each(team ? [false, true] : [false])('returns the winner beside the opposite award, lines %s', (lines) => {
    function play(assigned: boolean, correct: boolean) {
      const { first, target } = start(COMPASS, assigned);
      function send(matchUpId: string, outcome: object) {
        const prepared = structuredClone(storedRecord());
        const params = {
          drawId,
          matchUpId,
          outcome: structuredClone(outcome),
          ...(team && !lines && { disableAutoCalc: true }),
        };
        const call = playCall({ prepared, params });
        expect(call.result.success, JSON.stringify(call.result)).toBe(true);
        expect(call.arrayStack).toBe(true);
        assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
        return call;
      }
      function score(position: number) {
        const { matchUpId } = first(position);
        if (lines) {
          const singles = defined(stored(matchUpId).tieMatchUps).slice(0, 2);
          expect(singles).toHaveLength(2);
          for (const line of singles) send(line.matchUpId, played(1));
        } else
          send(
            matchUpId,
            team ? { ...win, score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 0, winningSide: 1 }] } } : win,
          );
        expect(stored(matchUpId).winningSide).toBe(1);
      }
      score(1);
      score(2);
      const source = target(1);
      const final = winnerGoesTo(byId(source)).matchUpId;
      if (correct) send(source, double);
      send(first(3).matchUpId, double);
      score(4);
      const read = () => [result(source), result(target(3)), result(final)];
      const before = read();
      // The opposite award survives. With no withdrawn BYE there is
      // no new seat to reserve elsewhere in the draw.
      const reserve = vi.spyOn(reservations, 'reservePendingSeat').mockClear();
      const call = send(source, walk);
      if (!assigned && correct) expect(reserve).not.toHaveBeenCalled();
      expect(stored(final).drawPositions).toStrictEqual([1, 7]);
      expect(
        call.notices.some(
          (n) =>
            n.startsWith(MODIFY_MATCHUP + ' ') &&
            JSON.parse(n.slice(MODIFY_MATCHUP.length + 1)).matchUp.matchUpId === final,
        ),
      ).toBe(true);
      return { before, after: read(), reply: call.result, draw: standing() };
    }
    if (lines) {
      const { first } = start(COMPASS, false);
      const line = defined(stored(first(1).matchUpId).tieMatchUps?.[0]);
      const prepared = structuredClone(storedRecord());
      const call = playCall({
        prepared: structuredClone(prepared),
        params: { drawId, matchUpId: line.matchUpId, outcome: played(1) },
      });
      expect(call.result.error).toStrictEqual(MISSING_ASSIGNMENTS);
      expect(call.notices).toStrictEqual([]);
      expect(storedRecord()).toStrictEqual(prepared);
      expect(play(true, true).after).toStrictEqual(play(true, false).after);
      return;
    }
    const changed = play(false, true);
    const fresh = play(false, false);
    const named = play(true, true);
    compareFinal(changed.before, named.before, 3);
    expect(changed.after).toStrictEqual(fresh.after);
    expect(changed.reply).toStrictEqual(named.reply);
    expect(changed.draw).toStrictEqual(fresh.draw);
  });

  if (!team)
    it('publishes the withdrawal without a loser link when BYE propagation is off', () => {
      const { enter, first, target } = start(SINGLE_ELIMINATION, false, false);
      enter(1, double);
      enter(2, win);
      const prepared = structuredClone(storedRecord());
      const source = first(1).matchUpId;
      const call = playCall({ prepared, params: { drawId, matchUpId: source, outcome: clear } });
      expect(call.result.success).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      const edits = call.notices
        .filter((n) => n.startsWith(MODIFY_MATCHUP + ' '))
        .map((n) => JSON.parse(n.slice(MODIFY_MATCHUP.length + 1)));
      const meeting = target(1);
      expect(edits.map((e) => e.matchUp.matchUpId)).toStrictEqual([
        source,
        winnerGoesTo(byId(meeting)).matchUpId,
        meeting,
      ]);
      expect(edits.map((e) => e.context)).toStrictEqual(Array(3).fill('modifyMatchUpScore'));
      const after = standing();
      start(SINGLE_ELIMINATION, false, false).enter(2, win);
      expect(standing()).toStrictEqual(after);
    });

  it('keeps the other exit in the final after the winner below it changes', () => {
    function prepare(assigned: boolean, previous: boolean) {
      const { enter, target } = start(COMPASS, assigned);
      enter(3, double);
      enter(4, double);
      if (previous) enter(1, double);
      enter(2, win);
      const final = winnerGoesTo(byId(target(1))).matchUpId;
      const read = () => [result(target(1)), result(final)];
      const before = read();
      const reply = enter(1, walk);
      return { before, reply, after: read(), draw: standing() };
    }

    const fresh = prepare(false, false);
    const assigned = prepare(true, true);
    const changed = prepare(false, true);
    compareFinal(changed.before, assigned.before, 1);
    expect(changed.before[1].drawPositions).toStrictEqual([3]);
    expect(changed.reply).toStrictEqual(assigned.reply);
    expect(changed.after[0].drawPositions).toStrictEqual([1, 3]);
    expect(changed.after).toStrictEqual(assigned.after);
    expect(changed.after).toStrictEqual(fresh.after);
    expect(changed.draw).toStrictEqual(fresh.draw);
  });

  if (!team) {
    it('keeps the linked bye when the correction sends a named loser', () => {
      function correct(previous: boolean) {
        const { enter, target, first, assign } = start(FIRST_MATCH_LOSER_CONSOLATION, false, false);
        assign(1);
        assign(2);
        enter(2, win);
        if (previous) enter(1, double);
        const reply = enter(1, played(2));
        return {
          reply,
          receiver: result(target(1)),
          onward: result(winnerGoesTo(loserGoesTo(first(1))).matchUpId),
          draw: standing(),
        };
      }

      const fresh = correct(false);
      const changed = correct(true);
      expect(fresh.onward.matchUpStatus).toBe(BYE);
      expect(changed).toStrictEqual(fresh);
    });
  }
});
