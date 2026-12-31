import { enter, matchUpAt, newDraw, standing, storedAt } from './callExamples';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { frozenInstant, snapshot } from '../clearRecord';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

import { ABANDONED, BYE, CANCELLED, DOUBLE_WALKOVER, SUSPENDED } from '@Constants/matchUpStatusConstants';
import { FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { SINGLES, DOUBLES } from '@Constants/eventConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';

const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
const main = (roundNumber: number, roundPosition: number) => ({ structureName: 'Main', roundNumber, roundPosition });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
});
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  vi.useRealTimers();
});

function announced(id: string, submit: () => ReturnType<typeof enter>) {
  const listener = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: listener } });
  const result = submit();
  expect(result.success).toBe(true);
  expect(result.stack).toContain('setMatchUpStatus');
  setSubscriptions({ subscriptions: {} });
  const ids = listener.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId);
  expect(ids).toContain(id);
  return result;
}

for (const eventType of [SINGLES, DOUBLES])
  it.each([ABANDONED, CANCELLED])(
    eventType + ' replaces a suspension with a double walkover beside a consolation match marked %s',
    (matchUpStatus) => {
      const source = main(1, 2);
      const consolation = { structureName: 'Consolation', roundNumber: 1, roundPosition: 1 };
      const start = () => {
        newDraw({ drawType: FIRST_ROUND_LOSER_CONSOLATION, eventType });
        enter(consolation, { matchUpStatus });
      };
      const exit = { matchUpStatus: DOUBLE_WALKOVER };
      start();
      enter(source, { matchUpStatus: SUSPENDED, score: partial });
      enter(main(1, 1), { matchUpStatus: CANCELLED });
      expect(storedAt(source).score.sets[0]).toMatchObject(partial.sets[0]);
      expect(storedAt(consolation).matchUpStatus).toBe(matchUpStatus);
      const result = announced(matchUpAt(source).matchUpId, () => enter(source, exit));
      expect(storedAt(source).matchUpStatus).toBe(DOUBLE_WALKOVER);
      expect(storedAt(source)).not.toHaveProperty('score');
      expect(storedAt(consolation).matchUpStatus).toBe(BYE);
      const after = standing();
      const raw = snapshot().record;
      start();
      enter(main(1, 1), { matchUpStatus: CANCELLED });
      expect(result).toStrictEqual(enter(source, exit));
      expect(after).toStrictEqual(standing());
      expect(raw).toStrictEqual(snapshot().record);
    },
  );
