import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { teamDraw, CLEAR } from './ruleExamples/teamFreshDraw';
import { frozenInstant, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

import { ABANDONED, CANCELLED, COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  vi.useRealTimers();
});

const cases = [SINGLE_ELIMINATION, ROUND_ROBIN].flatMap((drawType) =>
  ([CANCELLED, ABANDONED] as const).map((matchUpStatus) => ({ drawType, matchUpStatus })),
);

it.each(cases)(
  'calls a decided dual $matchUpStatus, corrects a line and reopens it ($drawType)',
  ({ drawType, matchUpStatus }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const start = () => {
      const draw = teamDraw({ drawType });
      const dual = drawType === ROUND_ROBIN ? draw.groupDual([1, 2]) : draw.dual(1, 1);
      return { draw, dual };
    };
    const { draw, dual } = start();
    const { matchUpId } = dual;
    draw.playLines(dual, [1, 1]);
    const tally = (text: string) => expect(stored(matchUpId).score?.scoreStringSide1 ?? '').toBe(text);
    tally('2-0');
    expect(stored(matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    const lines = structuredClone(stored(matchUpId).tieMatchUps);
    const notified = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
    const result = draw.enter(matchUpId, { matchUpStatus });
    setSubscriptions({ subscriptions: {} });
    expect(result).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
    const changes = notified.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId);
    expect(changes).toContain(matchUpId);
    expect(stored(matchUpId).tieMatchUps).toStrictEqual(lines);
    function calledOff(points: string) {
      expect(stored(matchUpId).matchUpStatus).toBe(matchUpStatus);
      expect(stored(matchUpId).winningSide).toBeUndefined();
      expect(stored(matchUpId)).not.toHaveProperty('sideExitProvenance');
      tally(matchUpStatus === CANCELLED ? '' : points);
      if (matchUpStatus === CANCELLED)
        expect(stored(matchUpId).score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
    }
    calledOff('2-0');
    const second = draw.line(dual, 2);
    draw.enter(second, CLEAR);
    calledOff('1-0');
    draw.enter(second, { winningSide: 2 });
    calledOff('1-0');
    const held = draw.standing();
    draw.enter(matchUpId, CLEAR);
    expect(stored(matchUpId)).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-1' } });
    const settled = draw.standing();
    const fresh = start();
    fresh.draw.playLines(fresh.dual, [1, 2]);
    expect(settled).toStrictEqual(fresh.draw.standing());
    const waiting = start();
    waiting.draw.playLines(waiting.dual, [1]);
    waiting.draw.enter(waiting.dual.matchUpId, { matchUpStatus });
    waiting.draw.playLines(waiting.dual, [0, 2]);
    expect(held).toStrictEqual(waiting.draw.standing());
  },
);
