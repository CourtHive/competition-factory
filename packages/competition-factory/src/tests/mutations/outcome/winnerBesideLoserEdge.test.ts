import {
  at,
  clear,
  drawId,
  generate,
  generateTeams,
  matches,
  played,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { draw, snapshot, stored } from './clearRecord';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPLETED, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import {
  ADAPTIVE,
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  PAGE_PLAYOFF,
} from '@Constants/drawDefinitionConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

const kinds = [
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
];
const fields = ['drawPositions', 'winningSide', 'score', 'matchUpStatus', 'sideExitProvenance', 'matchUpStatusCodes'];
function mainResults(structureId: string) {
  const read = (m: object) => Object.fromEntries(Object.entries(m).filter(([key]) => fields.includes(key)));
  return structuredClone(
    matches()
      .filter((m) => m.structureId === structureId)
      .map(({ matchUpId }) => {
        const m = stored(matchUpId);
        return { matchUpId, ...read(m), lines: m.tieMatchUps?.map(read) };
      }),
  );
}
function otherStructures() {
  return snapshot().record.events?.[0].drawDefinitions?.[0].structures?.slice(1);
}
describe.each([SINGLES, DOUBLES, TEAM])('a winner beside a loser link, %s', (eventType) => {
  function open(drawType: string, assignments: number[] = [], bye?: number, doubleExitPropagateBye?: boolean) {
    setSubscriptions({ subscriptions: {} });
    setClock('2026-10-25T00:01:00.000Z');
    generate(
      { drawType, drawSize: 8, automated: false, eventType, ...(eventType === TEAM && { tieFormat: threeSingles }) },
      {
        scoring: { requireParticipantsForScoring: false },
        ...(doubleExitPropagateBye === undefined ? {} : { progression: { doubleExitPropagateBye } }),
      },
    );
    const main = defined(draw().structures?.[0]);
    const structureId = defined(main.structureId);
    if (bye) expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: bye }).success).toBe(true);
    const entries = defined(engine.getEvent({ drawId }).event?.entries);
    for (const drawPosition of assignments) {
      const participantId = defined(entries[drawPosition - 1]).participantId;
      expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
    }
    const first = (position = 1) =>
      defined(
        matches().find((m) => m.structureId === structureId && m.roundNumber === 1 && m.roundPosition === position),
      );
    const source = first(bye ? 2 : 1);
    const target = winnerGoesTo(source);
    expect(target.structureId).toBe(structureId);
    expect(source.loserMatchUpId).toBeTruthy();
    function submit(outcome: MatchUpOutcome | typeof clear, position = 1, propagateExitStatus?: boolean) {
      const prepared = structuredClone(storedRecord());
      const manual = eventType === TEAM ? { disableAutoCalc: true } : {};
      const call = playCall({
        prepared,
        params: {
          drawId,
          matchUpId: first(position).matchUpId,
          outcome,
          ...manual,
          ...(propagateExitStatus !== undefined && { propagateExitStatus }),
        },
      });
      expect(call.result.success, JSON.stringify(call.result)).toBe(true);
      expect(call.arrayStack).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      return { reply: call.result, main: mainResults(structureId) };
    }
    return { submit, target, initial: mainResults(structureId) };
  }

  const completed: MatchUpOutcome =
    eventType === TEAM
      ? {
          winningSide: 2,
          matchUpStatus: COMPLETED,
          score: { sets: [{ setNumber: 1, winningSide: 2, side1Score: 0, side2Score: 2 }] },
        }
      : played(2);
  for (const matchUpStatus of [DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const) {
    it.each([FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP])(
      `%s keeps a bye's award when restoring ${matchUpStatus}`,
      (type) => {
        const exit = { matchUpStatus };
        const named = open(type, [1, 3, 4, 5, 6, 7, 8], 2);
        const first = named.submit(exit, 2);
        const win = named.submit(completed, 2);
        const last = named.submit(exit, 2);
        const { submit, target } = open(type, [], 2);
        const fresh = submit(exit, 2);
        expect(fresh.main).toStrictEqual(first.main);
        const held = structuredClone(stored(target.matchUpId));
        expect(submit(completed, 2).main).toStrictEqual(win.main);
        expect(submit(exit, 2).main).toStrictEqual(last.main);
        expect(stored(target.matchUpId).winningSide).toBe(1);
        expect(stored(target.matchUpId).sideExitProvenance).toStrictEqual(held.sideExitProvenance);
      },
    );
    it(`gives the place its award on replacing one of two ${matchUpStatus} results`, () => {
      const exit = { matchUpStatus };
      const named = open(FEED_IN_CHAMPIONSHIP, [1, 2, 3, 4, 5, 6, 7, 8]);
      named.submit(exit);
      named.submit(exit, 2);
      const expected = named.submit(completed);
      const { submit, target } = open(FEED_IN_CHAMPIONSHIP);
      submit(exit);
      submit(exit, 2);
      expect(submit(completed).main).toStrictEqual(expected.main);
      expect(stored(target.matchUpId).winningSide).toBe(1);
    });
  }

  it('restores the linked byes when only one of two double walkovers still stands', () => {
    const exit: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
    const fresh = open(COMPASS, [], undefined, false);
    fresh.submit(exit, 2);
    fresh.submit(completed);
    const expected = standing();
    const across = otherStructures();
    const { submit } = open(COMPASS, [], undefined, false);
    submit(exit);
    submit(exit, 2);
    submit(completed);
    expect(otherStructures()).toStrictEqual(across);
    expect(standing()).toStrictEqual(expected);
  });

  it('sends the former winner across the link when an unnamed position wins instead', () => {
    const other = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
    open(COMPASS, [1]).submit(other);
    const expected = standing();
    const across = otherStructures();
    const { submit, target } = open(COMPASS, [1]);
    submit({ matchUpStatus: DEFAULTED, winningSide: 1 });
    submit(other);
    expect(stored(target.matchUpId).drawPositions).toStrictEqual([2]);
    expect(otherStructures()).toStrictEqual(across);
    expect(standing()).toStrictEqual(expected);
  });

  it.each([true, false])('advances an unnamed winner with propagateExitStatus %s', (propagateExitStatus) => {
    const result: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
    const { submit: assigned } = open(COMPASS, [1, 2, 3, 4, 5, 6, 7, 8]);
    const expected = assigned(result, 1, propagateExitStatus);
    const { submit, initial, target } = open(COMPASS);
    const untouched = otherStructures();
    expect(submit(result, 1, propagateExitStatus).main).toStrictEqual(expected.main);
    expect(stored(target.matchUpId).drawPositions).toStrictEqual([1]);
    expect(otherStructures()).toStrictEqual(untouched);
    expect(submit(clear).main).toStrictEqual(initial);
    expect(otherStructures()).toStrictEqual(untouched);
  });

  it.each(kinds)('%s advances a numbered winner without sending anyone down the loser link', (drawType) => {
    const win: MatchUpOutcome = { matchUpStatus: DEFAULTED, winningSide: 1 };
    const other: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 2 };
    const assigned = open(drawType, [1, 2, 3, 4, 5, 6, 7, 8]).submit(win);
    const changed = open(drawType).submit(other);
    const fresh = standing();
    const { submit, target, initial } = open(drawType);
    const untouched = otherStructures();
    const first = submit(win);
    expect(stored(target.matchUpId).drawPositions).toStrictEqual([1]);
    expect(first.main).toStrictEqual(assigned.main);
    expect(otherStructures()).toStrictEqual(untouched);
    expect(submit(win).main).toStrictEqual(first.main);
    expect(submit(other).main).toStrictEqual(changed.main);
    expect(stored(target.matchUpId).drawPositions).toStrictEqual([2]);
    expect(standing()).toStrictEqual(fresh);
    expect(submit(clear).main).toStrictEqual(initial);
    expect(otherStructures()).toStrictEqual(untouched);
  });

  it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
    '%s is awarded when the other winner arrives',
    (matchUpStatus) => {
      const outcome: MatchUpOutcome = eventType === TEAM ? { matchUpStatus: DEFAULTED, winningSide: 1 } : played(1);
      const { submit: named } = open(COMPASS, [1, 2, 3, 4, 5, 6, 7, 8]);
      named({ matchUpStatus });
      const awarded = named(outcome, 2).main;
      const { submit, target } = open(COMPASS);
      const pending = submit({ matchUpStatus });
      const afterExit = otherStructures();
      expect(submit(outcome, 2).main).toStrictEqual(awarded);
      expect(stored(target.matchUpId).winningSide).toBe(2);
      expect(otherStructures()).toStrictEqual(afterExit);
      expect(submit(clear, 2).main).toStrictEqual(pending.main);
    },
  );
});

// A pending selection can leave the direction empty even when both sides have players.
it.each([DEFAULTED, WALKOVER])('keeps the named team re-entry before selection, %s', (matchUpStatus) => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawSize: 10, drawType: ADAPTIVE });
  const scoring = { requireParticipantsForScoring: true, propagateExitStatus: false };
  expect(engine.attachPolicies({ policyDefinitions: { scoring }, allowReplacement: true }).success).toBe(true);
  const { matchUpId } = at('East', 1, 4);
  const repeat = matchUpStatus === DEFAULTED;
  const previous = repeat
    ? { matchUpStatus, winningSide: 1, score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] } }
    : { matchUpStatus: COMPLETED, winningSide: 2, score: { scoreStringSide1: '1-6 2-6', scoreStringSide2: '6-1 6-2' } };
  function submit(outcome: object, options = {}) {
    const prepared = structuredClone(storedRecord());
    const params = { drawId, matchUpId, outcome: structuredClone(outcome), ...options };
    const call = playCall({ prepared, params });
    expect(call.result.success).toBe(true);
    expect(call.arrayStack).toBe(true);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    return call.result;
  }
  submit(previous, { disableAutoCalc: true });
  const before = snapshot().record;
  const result = submit(repeat ? previous : { matchUpStatus, winningSide: 2 });
  if (repeat) {
    expect(result).toStrictEqual({ success: true });
    expect(snapshot().record).toStrictEqual(before);
  } else {
    expect(result).toStrictEqual({ success: true, context: {} });
    expect(stored(matchUpId).score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
  }
});

describe.each([SINGLES, DOUBLES, TEAM])('when the winner also has a link, %s', (eventType) => {
  const final = () => defined(draw().structures?.find((s) => s.structureName === 'Final'));
  function start(missing: number) {
    setClock('2026-10-25T00:01:00.000Z');
    const team = eventType === TEAM;
    generate(
      { drawType: PAGE_PLAYOFF, drawSize: 4, eventType, ...(team && { tieFormat: threeSingles }) },
      { scoring: { requireParticipantsForScoring: false } },
    );
    const { structureId, matchUpId } = at('Qualifier 1', 1);
    const remove = { drawId, structureId, drawPosition: missing };
    expect(engine.removeDrawPositionAssignment(remove).success).toBe(true);
    const outcome = { matchUpStatus: WALKOVER, winningSide: 2 };
    return () => {
      const prepared = structuredClone(storedRecord());
      const params = {
        drawId,
        matchUpId,
        outcome: { ...outcome },
        propagateExitStatus: false,
        ...(team && { disableAutoCalc: true }),
      };
      const call = playCall({ prepared, params });
      expect(call.arrayStack).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      return call;
    };
  }

  it('keeps the final untouched when the winner has no name', () => {
    const enter = start(2);
    const before = structuredClone(final());
    const call = enter();
    if (eventType === TEAM) {
      expect(call.result.error).toEqual(INVALID_VALUES);
      expect(call.notices).toStrictEqual([]);
    } else {
      expect(call.result).toStrictEqual({ success: true, context: {} });
      expect(at('Qualifier 2', 1).sides?.filter((side) => side.participantId)).toHaveLength(1);
    }
    expect(final()).toStrictEqual(before);
  });

  it('keeps the named winner in the final on a repeat without notifying the final', () => {
    const enter = start(1);
    expect(enter().result.success).toBe(true);
    const before = structuredClone(final());
    expect(at('Final', 1).sides?.filter((side) => side.participantId)).toHaveLength(1);
    const call = enter();
    expect(call.result).toStrictEqual({ success: true, context: {} });
    expect(call.notices.map((n) => n.split(' ')[0])).toStrictEqual(['modifyDrawDefinition', 'modifyMatchUp']);
    expect(final()).toStrictEqual(before);
  });
});
