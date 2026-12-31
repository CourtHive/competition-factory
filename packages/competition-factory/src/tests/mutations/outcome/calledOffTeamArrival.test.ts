import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { captureReturn } from '@Tests/testHarness/outcome/returnParity';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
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
import { DOUBLES } from '@Constants/eventConstants';
import { CANCELLED, ABANDONED, WALKOVER, DEFAULTED, RETIRED, COMPLETED } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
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

const doubles = {
  collectionDefinitions: [
    {
      collectionId: 'doubles',
      collectionName: 'Doubles',
      matchUpType: DOUBLES,
      matchUpCount: 3,
      matchUpValue: 1,
      matchUpFormat: FORMAT_STANDARD,
    },
  ],
  winCriteria: { valueGoal: 2 },
};

const teamCases = [1, 2].flatMap((first) =>
  [CANCELLED, ABANDONED].flatMap((matchUpStatus) =>
    [WALKOVER, DEFAULTED, RETIRED, COMPLETED].flatMap((via) =>
      [false, true].map((carry) => ({ first, matchUpStatus, via, carry })),
    ),
  ),
);
it.each(teamCases)(
  'seats the winner of a team $via on a $matchUpStatus receiver (feeder $first first, carry $carry)',
  ({ first, matchUpStatus, via, carry }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const decision = { matchUpStatus, matchUpStatusCode: 'OA' };
    const arriving = () => at('Main', 1, 3 - first);
    const start = () => {
      generateTeams({ drawSize: 4, drawType: SINGLE_ELIMINATION, ...(first === 2 && { tieFormat: doubles }) });
      win(at('Main', 1, first), 1);
      return winnerGoesTo(arriving).matchUpId;
    };
    const send = () =>
      enter(
        arriving,
        { matchUpStatus: via, winningSide: 1 },
        {
          propagateExitStatus: carry,
          ...(via === COMPLETED && { disableAutoCalc: true }),
        },
      );
    const id = start();
    enter(byId(id), decision);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(1);
    const waiting = snapshot().record;
    start();
    enter(byId(id), decision);
    expect(snapshot().record).toStrictEqual(waiting);
    const changed: string[] = [];
    const notices: string[] = [];
    const recordBefore = JSON.stringify(storedRecord());
    const rec = vi.spyOn(recording, 'recordWholeCall');
    const old = vi.spyOn(writer, 'setMatchUpState');
    deleteNotices();
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (batch) => batch.forEach(({ matchUp }) => changed.push(matchUp.matchUpId)),
        [UPDATE_INCONTEXT_MATCHUP]: (batch) =>
          batch.forEach((item) => notices.push(UPDATE_INCONTEXT_MATCHUP + ' ' + JSON.stringify(item))),
      },
    });
    const result = captureReturn(send());
    setSubscriptions({ subscriptions: {} });
    assertResultNotices({ recordBefore, record: JSON.stringify(storedRecord()), notices });
    expect(changed).toContain(arriving().matchUpId);
    expect(changed).toContain(id);
    expect(rec).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
    expect(stored(id)).toMatchObject(decision);
    expect(players(byId(id)).filter(Boolean)).toHaveLength(2);
    const final = snapshot().record;
    expectSameAsNewDraw(() => {
      start();
      expect(captureReturn(send())).toStrictEqual(result);
      enter(byId(id), decision);
    });
    expect(stored(id).sides).toMatchObject([
      { sideNumber: 1, drawPosition: 1, displaySideNumber: 1 },
      { sideNumber: 2, drawPosition: 3, displaySideNumber: 2 },
    ]);
    for (const side of stored(id).sides ?? []) expect(side.lineUp?.length).toBeGreaterThan(0);
    expect(final).toStrictEqual(snapshot().record);
  },
);

// A direct caller has no engine clock for a partial result projection.
it.each([WALKOVER, DEFAULTED, RETIRED, COMPLETED, 'line'] as const)(
  'seats the second team on a direct %s call',
  (via) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(frozenInstant));
    const decision = { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' };
    const start = () => {
      generateTeams({ drawSize: 4, drawType: SINGLE_ELIMINATION });
      win(at('Main', 1), 1);
      return at('Main', 2);
    };
    const send = () => {
      const source = at('Main', 1, 2);
      const [first, second] = lines(source);
      if (via === 'line') enter(defined(first), played(1));
      const tournamentRecord = storedRecord();
      const event = defined(tournamentRecord.events?.[0]);
      const drawDefinition = defined(event.drawDefinitions?.[0]);
      return setMatchUpStatus({
        tournamentRecord,
        event,
        drawDefinition,
        matchUpId: via === 'line' ? defined(second).matchUpId : source.matchUpId,
        outcome: via === 'line' ? played(1) : { matchUpStatus: via, winningSide: 1 },
        ...(via === COMPLETED && { disableAutoCalc: true }),
      });
    };
    const receiver = start();
    enter(receiver, decision);
    const rec = vi.spyOn(recording, 'recordWholeCall');
    const old = vi.spyOn(writer, 'setMatchUpState');
    const result = send();
    expect(result.success).toBe(true);
    expect(stored(receiver.matchUpId)).toMatchObject(decision);
    const actual = snapshot().record;
    expectSameAsNewDraw(() => {
      const fresh = start();
      expect(captureReturn(send())).toStrictEqual(captureReturn(result));
      enter(fresh, decision);
    });
    expect(actual).toStrictEqual(snapshot().record);
    expect(rec).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
  },
);
