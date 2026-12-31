import { enter, matchUpAt, matchUps, newDraw, standing, storedAt } from './callExamples';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { frozenInstant, snapshot } from '../clearRecord';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { threeSingles } from './teamFreshDraw';
import engine from '@Engines/syncEngine';

import { ABANDONED, BYE, CANCELLED, DOUBLE_WALKOVER, SUSPENDED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import { SINGLES, DOUBLES, TEAM } from '@Constants/eventConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';

const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };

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

const links = [FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS, DOUBLE_ELIMINATION];
const cancelled = { matchUpStatus: CANCELLED };
const exit = { matchUpStatus: DOUBLE_WALKOVER };

function linkedDraw(drawType: string, eventType: string, doubleExitPropagateBye?: boolean, position = 1) {
  newDraw(
    { drawType, eventType, ...(eventType === TEAM && { tieFormat: threeSingles }) },
    doubleExitPropagateBye === undefined
      ? {}
      : { policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye } } },
  );
  const source = matchUpAt({ roundNumber: 1, roundPosition: position });
  const other = matchUpAt({ roundNumber: 1, roundPosition: position === 1 ? 2 : 1 });
  expect(other.loserMatchUpId).toBe(source.loserMatchUpId);
  const receiver = matchUps().find((m) => m.matchUpId === source.loserMatchUpId);
  expect(receiver).toBeDefined();
  return { source, other, receiver };
}

function replaceSuspension(
  drawType: string,
  eventType: string,
  matchUpStatus: string,
  doubleExitPropagateBye?: boolean,
  position = 1,
) {
  const start = () => linkedDraw(drawType, eventType, doubleExitPropagateBye, position);
  const { source, other, receiver } = start();
  enter(receiver, { matchUpStatus });
  enter(source, { matchUpStatus: SUSPENDED, score: partial });
  enter(other, cancelled);
  expect(storedAt(source).score.sets[0]).toMatchObject(partial.sets[0]);
  expect(storedAt(receiver).matchUpStatus).toBe(matchUpStatus);
  const result = announced(source.matchUpId, () => enter(source, exit));
  expect(storedAt(source).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(storedAt(source)).not.toHaveProperty('score');
  expect(storedAt(receiver).matchUpStatus).toBe(doubleExitPropagateBye === false ? matchUpStatus : BYE);
  const after = standing();
  const raw = snapshot().record;

  const fresh = start();
  if (doubleExitPropagateBye === false) enter(fresh.receiver, { matchUpStatus });
  enter(fresh.other, cancelled);
  expect(result).toStrictEqual(enter(fresh.source, exit));
  expect(after).toStrictEqual(standing());
  expect(raw).toStrictEqual(snapshot().record);
}

for (const eventType of [SINGLES, DOUBLES])
  it.each([ABANDONED, CANCELLED])(
    eventType + ' replaces a suspension with a double walkover beside a consolation match marked %s',
    (matchUpStatus) => replaceSuspension(FIRST_ROUND_LOSER_CONSOLATION, eventType, matchUpStatus, undefined, 2),
  );

for (const drawType of links) {
  for (const doubleExitPropagateBye of [undefined, true, false]) {
    it(`${drawType} keeps team sides when planning teams as players, doubleExitPropagateBye ${doubleExitPropagateBye}`, () => {
      const { source, other, receiver } = linkedDraw(drawType, TEAM, doubleExitPropagateBye);
      enter(receiver, cancelled);
      enter(other, cancelled);
      const sides = storedAt(receiver).sides;
      expect(storedAt(receiver).matchUpStatus).toBe(CANCELLED);
      announced(source.matchUpId, () => enter(source, exit));
      const after = storedAt(receiver);
      expect(after.matchUpStatus).toBe(doubleExitPropagateBye === false ? CANCELLED : BYE);
      expect(after.sides).toStrictEqual(
        doubleExitPropagateBye === false ? sides : [{ sideNumber: 1 }, { sideNumber: 2 }],
      );
    });
  }
  for (const eventType of [SINGLES, DOUBLES]) {
    for (const doubleExitPropagateBye of [true, false]) {
      it(`${drawType} ${eventType} replaces a suspension, doubleExitPropagateBye ${doubleExitPropagateBye}`, () => {
        replaceSuspension(drawType, eventType, CANCELLED, doubleExitPropagateBye);
      });
    }
  }
}
