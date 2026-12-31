import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import {
  at,
  attempt,
  clear,
  drawId,
  enter,
  loserGoesTo,
  played,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { captureReturn } from '@Tests/testHarness/outcome/returnParity';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { frozenInstant, snapshot, stored } from './clearRecord';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import {
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
});

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  vi.useRealTimers();
  engine.reset();
});

const arrangements = [
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
];
const profiles = arrangements.flatMap((drawType) =>
  [SINGLES, DOUBLES].flatMap((eventType) =>
    [7, 8].map((participantsCount) => ({ drawType, eventType, participantsCount })),
  ),
);
const main = (round: number, position: number) => at('Main', round, position);
const carry = { propagateExitStatus: true };
const stop = { propagateExitStatus: false };
const walkover = { matchUpStatus: WALKOVER, winningSide: 2 };
type Profile = { drawType: string; eventType: string; participantsCount: number };

function start(profile: Profile) {
  engine.reset();
  const tieFormat = {
    collectionDefinitions: [
      { collectionId: 'singles', collectionName: 'Singles', matchUpType: SINGLES, matchUpCount: 3, matchUpValue: 1 },
    ],
    winCriteria: { valueGoal: 2 },
  };
  const made = mocks.generateTournamentRecord({
    drawProfiles: [{ ...profile, drawSize: 8, drawId, ...(profile.eventType === TEAM && { tieFormat }) }],
    nonRandom: 21,
    setState: true,
  });
  expect(made.success).toBe(true);
  if (profile.eventType === TEAM) attachTeamLineUps(drawId);
  enter(main(1, 4), { matchUpStatus: DEFAULTED, winningSide: 1 }, carry);
}

function remove(drawPosition: number) {
  const { structureId } = main(1, 4);
  expect(engine.removeDrawPositionAssignment({ drawId, structureId, drawPosition, replaceWithBye: true }).success).toBe(
    true,
  );
}

function place(profile: Profile) {
  start(profile);
  if (profile.participantsCount === 8) remove(1);
  remove(4);
}

function followMeeting() {
  const meeting = loserGoesTo(main(2, 1));
  const receiver = winnerGoesTo(meeting);
  return { meeting, receiver };
}

function finish(propagateExitStatus: boolean, receiverId?: string, outcome: object = played(1)) {
  const source = main(2, 2);
  const rec = vi.spyOn(recording, 'recordWholeCall');
  const old = vi.spyOn(writer, 'setMatchUpState');
  rec.mockClear();
  old.mockClear();
  const recordBefore = JSON.stringify(storedRecord());
  const notices: string[] = [];
  const changed: string[] = [];
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (batch) => batch.forEach(({ matchUp }) => changed.push(matchUp.matchUpId)),
      [UPDATE_INCONTEXT_MATCHUP]: (batch) =>
        batch.forEach((item) => notices.push(UPDATE_INCONTEXT_MATCHUP + ' ' + JSON.stringify(item))),
    },
  });
  const answer = attempt(source, outcome, { propagateExitStatus });
  setSubscriptions({ subscriptions: {} });
  expect(answer.success).toBe(true);
  expect(changed).toContain(source.matchUpId);
  if (receiverId) expect(changed).toContain(receiverId);
  assertResultNotices({ recordBefore, record: JSON.stringify(storedRecord()), notices });
  expect(rec.mock.calls.length).toBe(0);
  expect(old.mock.calls.length).toBe(0);
  return { answer: captureReturn(answer), record: snapshot().record, positions: standing() };
}

// Removing a player sends a BYE. Two carried exits then meet, but the
// next match still lacks their result. The next public call must settle it.
for (const matchUpStatus of [WALKOVER, DEFAULTED])
  for (const propagateExitStatus of [false, true])
    it.each(profiles)(
      `$drawType $eventType 8/$participantsCount settles ${matchUpStatus} after a removal, carry ${propagateExitStatus}`,
      (profile) => {
        const run = (removeFirst: boolean) => {
          place(profile);
          if (removeFirst) remove(6);
          enter(main(2, 1), { matchUpStatus, winningSide: 2 }, carry);
          if (!removeFirst) remove(6);
          const { meeting, receiver } = followMeeting();
          expect(meeting.matchUpStatus).toBe(matchUpStatus === WALKOVER ? DOUBLE_WALKOVER : DOUBLE_DEFAULT);
          expect(Object.keys(stored(meeting.matchUpId).sideExitProvenance ?? {})).toHaveLength(2);
          if (!removeFirst) {
            expect(receiver.matchUpStatus).toBe(TO_BE_PLAYED);
            expect(stored(receiver.matchUpId)).not.toHaveProperty('sideExitProvenance');
          }
          const after = finish(propagateExitStatus, removeFirst ? undefined : receiver.matchUpId);
          const received = stored(receiver.matchUpId);
          expect(received.matchUpStatus).toBe(matchUpStatus);
          expect(Object.values(received.sideExitProvenance ?? {})).toContainEqual(
            expect.objectContaining({ sourceMatchUpId: meeting.matchUpId, matchUpStatus }),
          );
          return after;
        };
        expect(run(false)).toStrictEqual(run(true));
      },
    );

for (const timing of ['before', 'after'] as const)
  it.each(profiles)(
    `$drawType $eventType 8/$participantsCount honours a withdrawal ${timing} the last removal`,
    (profile) => {
      const run = (withdraw: boolean) => {
        place(profile);
        if (withdraw) enter(main(2, 1), walkover, carry);
        if (timing === 'after') remove(6);
        enter(main(2, 1), walkover, stop);
        if (timing === 'before') remove(6);
        const after = finish(true);
        const { meeting, receiver } = followMeeting();
        expect(meeting.matchUpStatus).toBe(DEFAULTED);
        expect(receiver.matchUpStatus).toBe(TO_BE_PLAYED);
        expect(stored(receiver.matchUpId)).not.toHaveProperty('sideExitProvenance');
        return after;
      };
      expect(run(true)).toStrictEqual(run(false));
    },
  );

it.each(arrangements)('%s keeps the carried result when no position was removed', (drawType) => {
  start({ drawType, eventType: SINGLES, participantsCount: 8 });
  for (const p of [1, 2, 3]) enter(main(1, p), played(1), stop);
  enter(main(2, 1), walkover, carry);
  finish(false);
  const { meeting, receiver } = followMeeting();
  expect(meeting.matchUpStatus).toBe(WALKOVER);
  expect(receiver.matchUpStatus).toBe(TO_BE_PLAYED);
});

for (const propagateExitStatus of [false, true])
  it.each(arrangements)(
    `%s preserves both stored team line-ups after a removal, carry ${propagateExitStatus}`,
    (drawType) => {
      const run = (removeFirst: boolean) => {
        place({ drawType, eventType: TEAM, participantsCount: 8 });
        if (removeFirst) remove(6);
        enter(main(2, 1), walkover, carry);
        if (!removeFirst) remove(6);
        const match = main(2, 2);
        const { meeting, receiver } = followMeeting();
        expect(meeting.matchUpStatus).toBe(DOUBLE_WALKOVER);
        expect(Object.keys(stored(meeting.matchUpId).sideExitProvenance ?? {})).toHaveLength(2);
        if (!removeFirst) {
          expect(receiver.matchUpStatus).toBe(TO_BE_PLAYED);
          expect(stored(receiver.matchUpId)).not.toHaveProperty('sideExitProvenance');
        }
        const result = finish(propagateExitStatus, removeFirst ? undefined : receiver.matchUpId, {
          matchUpStatus: WALKOVER,
          winningSide: 1,
        });
        expect(Object.values(stored(receiver.matchUpId).sideExitProvenance ?? {})).toContainEqual(
          expect.objectContaining({ sourceMatchUpId: meeting.matchUpId, matchUpStatus: WALKOVER }),
        );
        const seats = [match, winnerGoesTo(match), meeting, receiver].map(({ matchUpId }) => {
          const raw = stored(matchUpId);
          return Object.hasOwn(raw, 'sides') ? { sides: structuredClone(raw.sides) } : {};
        });
        const cleared = captureReturn(enter(match, clear));
        return { ...result, seats, cleared, afterClear: snapshot().record, positionsAfterClear: standing() };
      };
      const actual = run(false);
      expect(actual.seats[0].sides?.map((s) => s.lineUp?.length)).toStrictEqual([3, 3]);
      expect(actual).toStrictEqual(run(true));
    },
  );
