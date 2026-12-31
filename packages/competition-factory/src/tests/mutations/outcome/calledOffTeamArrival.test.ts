import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import {
  at,
  byId,
  enter,
  generateTeams,
  lines,
  loserGoesTo,
  played,
  players,
  win,
  winnerGoesTo,
  expectSameAsNewDraw,
} from './ruleExamples/standingDraw';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { CANCELLED, ABANDONED } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.useRealTimers();
  engine.reset();
});

const paths = [
  { drawType: SINGLE_ELIMINATION, receive: winnerGoesTo },
  { drawType: FIRST_MATCH_LOSER_CONSOLATION, receive: loserGoesTo },
];
const cases = paths.flatMap((path) =>
  [1, 2].flatMap((first) => [CANCELLED, ABANDONED].map((matchUpStatus) => ({ ...path, first, matchUpStatus }))),
);
it.each(cases)(
  'keeps $matchUpStatus when the second team wins its lines ($drawType, feeder $first first)',
  ({ drawType, receive, first, matchUpStatus }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const second = 3 - first;
    const opening = () => at('Main', 1, first);
    const arriving = () => at('Main', 1, second);
    const decision = { matchUpStatus, matchUpStatusCode: 'OA' };
    const start = () => {
      generateTeams({ drawType });
      win(opening, 1);
      return receive(opening).matchUpId;
    };
    const id = start();
    expect(receive(arriving).matchUpId).toBe(id);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(1);
    expect(enter(byId(id), decision)).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
    expect(stored(id)).toMatchObject(decision);
    const waiting = snapshot().record;
    expectSameAsNewDraw(() => {
      start();
      enter(byId(id), decision);
    });
    expect(snapshot().record).toStrictEqual(waiting);
    const [one, two] = lines(arriving);
    enter(defined(one), played(1));
    expect(stored(id)).toMatchObject(decision);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(1);
    const listener = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: listener } });
    const answer = enter(defined(two), played(1));
    setSubscriptions({ subscriptions: {} });
    expect(stored(id).matchUpStatus).toBe(matchUpStatus);
    expect(answer).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
    const changes = listener.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId);
    expect(changes).toContain(id);
    expect(changes).toContain(arriving().matchUpId);
    expect(changes).toContain(defined(two).matchUpId);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(2);
    expect(stored(id)).toMatchObject(decision);
    expect(stored(id)).not.toHaveProperty('winningSide');
    expect(stored(id)).not.toHaveProperty('sideExitProvenance');
    expect(stored(id).score?.sets).toBeUndefined();
    const final = snapshot().record;
    expectSameAsNewDraw(() => {
      start();
      win(arriving, 1);
      enter(byId(id), decision);
    });
    expect(snapshot().record).toStrictEqual(final);
  },
);
