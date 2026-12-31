import {
  attempt,
  clear,
  enter,
  generate,
  generateTeams,
  lines,
  loserGoesTo,
  matches,
  played,
  players,
  standing,
  win,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

import { COMPASS, OLYMPIC, PLAYOFF, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import {
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  NOT_PLAYED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { SINGLES, DOUBLES } from '@Constants/eventConstants';
import { MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  vi.useRealTimers();
  engine.reset();
});

function submit(source: Parameters<typeof attempt>[0], affected: string, outcome: object = clear) {
  const recordBefore = JSON.stringify(storedRecord());
  const changed: string[] = [];
  const notices: string[] = [];
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (batch) => batch.forEach(({ matchUp }) => changed.push(matchUp.matchUpId)),
      [UPDATE_INCONTEXT_MATCHUP]: (batch) =>
        batch.forEach((item) => notices.push(UPDATE_INCONTEXT_MATCHUP + ' ' + JSON.stringify(item))),
    },
  });
  const result = attempt(source, outcome);
  setSubscriptions({ subscriptions: {} });
  expect(result).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
  expect(changed).toContain(affected);
  assertResultNotices({ recordBefore, record: JSON.stringify(storedRecord()), notices });
}

// The director awarded the match against the one player already there.
// The other feeder then sent a BYE. Clearing the first feeder takes that
// player's receipt back, including each copy carried through a BYE.
const loserPairs = [
  ...[COMPASS, OLYMPIC, PLAYOFF].flatMap((drawType) => [
    { drawType, drawSize: 8, participantsCount: 8, eventType: SINGLES, round: 1, position: 1 },
    { drawType, drawSize: 8, participantsCount: 8, eventType: SINGLES, round: 1, position: 3 },
    ...[SINGLES, DOUBLES].map((eventType) => ({
      drawType,
      drawSize: 16,
      participantsCount: 13,
      eventType,
      round: 1,
      position: 5,
    })),
  ]),
  ...[COMPASS, PLAYOFF].map((drawType) => ({
    drawType,
    drawSize: 16,
    participantsCount: 9,
    eventType: SINGLES,
    round: 2,
    position: 1,
  })),
  {
    drawType: FIRST_ROUND_LOSER_CONSOLATION,
    drawSize: 8,
    participantsCount: 8,
    eventType: SINGLES,
    round: 1,
    position: 1,
  },
];
const exits = [
  { matchUpStatus: WALKOVER, params: {} },
  { matchUpStatus: WALKOVER, params: { propagateExitStatus: true } },
  { matchUpStatus: WALKOVER, params: { propagateExitStatus: false } },
  { matchUpStatus: DEFAULTED, params: {} },
];
for (const others of [false, true])
  for (const reverse of [false, true])
    it.each(loserPairs)(
      `$drawType $eventType $drawSize/$participantsCount R$round P$position releases the exit with its player (reverse ${reverse}, others ${others})`,
      ({ round, position, ...profile }) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(frozenInstant));
        generate(profile);
        const ready = matches().filter(
          (m) => m.matchUpStatus === TO_BE_PLAYED && players(m).filter(Boolean).length === 2,
        );
        const one = defined(
          ready.find((m) => m.roundNumber === round && m.roundPosition === position && m.loserMatchUpId),
        );
        const two = defined(
          ready.find(
            (m) =>
              m.structureId === one.structureId &&
              m.matchUpId !== one.matchUpId &&
              m.loserMatchUpId === one.loserMatchUpId,
          ),
        );
        const [holder, other] = reverse ? [two, one] : [one, two];
        if (others) for (const m of ready) if (m !== one && m !== two) enter(m, played(1));
        const empty = structuredClone(storedRecord());
        const restore = () => expect(engine.setState(structuredClone(empty)).success).toBe(true);
        const rec = vi.spyOn(recording, 'recordWholeCall');
        const old = vi.spyOn(writer, 'setMatchUpState');
        for (const { matchUpStatus, params } of exits) {
          const double = { matchUpStatus: matchUpStatus === WALKOVER ? DOUBLE_WALKOVER : DOUBLE_DEFAULT };
          restore();
          enter(other, double);
          const fresh = snapshot().record;
          const positions = standing();
          for (const winningSide of [1, 2]) {
            restore();
            enter(holder, played(winningSide));
            const target = loserGoesTo(holder);
            const side = 1 + players(target).findIndex((p) => !p);
            enter(target, { matchUpStatus, winningSide: side }, params);
            const pending = snapshot().record;
            const receipt = structuredClone(stored(target.matchUpId).sideExitProvenance);
            expect(receipt).toBeDefined();
            enter(other, double);
            const waiting = stored(target.matchUpId);
            expect(waiting.matchUpStatus).toBe(BYE);
            expect(waiting.sideExitProvenance).toStrictEqual(receipt);
            const onward = winnerGoesTo(target);
            expect(stored(onward.matchUpId).sideExitProvenance).toBeDefined();
            // If only the other feeder is cleared the player is still there.
            const both = structuredClone(storedRecord());
            submit(other, target.matchUpId);
            expect(snapshot().record).toStrictEqual(pending);
            expect(engine.setState(both).success).toBe(true);
            rec.mockClear();
            old.mockClear();
            submit(holder, onward.matchUpId);
            expect(stored(target.matchUpId)).not.toHaveProperty('sideExitProvenance');
            expect(stored(onward.matchUpId)).not.toHaveProperty('sideExitProvenance');
            expect(rec.mock.calls).toHaveLength(0);
            expect(old.mock.calls).toHaveLength(0);
            expect(standing()).toStrictEqual(positions);
            expect(snapshot().record).toStrictEqual(fresh);
          }
        }
      },
    );

// The local award travels with the player through a BYE. Its source is
// now a BYE, but the receipt still belongs to the same player.
const arrivals = [COMPASS, FIRST_ROUND_LOSER_CONSOLATION].flatMap((drawType) =>
  [SINGLES, DOUBLES].flatMap((eventType) =>
    [8, 16].map((drawSize) => ({ drawType, eventType, drawSize, participantsCount: drawSize === 8 ? 8 : 13 })),
  ),
);

function feeder(position: number) {
  return defined(
    matches().find(
      (m) =>
        m.roundNumber === 1 &&
        m.roundPosition === position &&
        m.loserMatchUpId &&
        players(m).filter(Boolean).length === 2,
    ),
  );
}

function award(first: ReturnType<typeof feeder>, status: string) {
  enter(first, played(1));
  const receiver = loserGoesTo(first);
  expect(players(receiver).filter(Boolean)).toHaveLength(1);
  const winningSide = players(receiver).findIndex((id) => !id) + 1;
  enter(receiver, { matchUpStatus: status, winningSide });
  const pending = stored(receiver.matchUpId);
  expect(pending.matchUpStatus).toBe(status);
  expect(pending).not.toHaveProperty('winningSide');
  expect(Object.values(pending.sideExitProvenance ?? {})).toStrictEqual([
    { matchUpStatus: status, previousMatchUpStatus: status, sourceMatchUpId: receiver.matchUpId },
  ]);
  return receiver;
}

for (const matchUpStatus of [WALKOVER, DEFAULTED]) {
  const double = { matchUpStatus: matchUpStatus === WALKOVER ? DOUBLE_WALKOVER : DOUBLE_DEFAULT };
  it.each(arrivals)(
    `$drawType $eventType $drawSize/$participantsCount meets a ${matchUpStatus} carried through a BYE`,
    (profile) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(frozenInstant));
      const start = profile.drawSize === 8 ? 1 : 5;
      const twoAwards = profile.drawSize === 8;
      generate(profile);
      const first = award(feeder(start), matchUpStatus);
      enter(feeder(start + 1), double);
      expect(stored(first.matchUpId).matchUpStatus).toBe(BYE);
      const meeting = winnerGoesTo(first);
      const waiting = stored(meeting.matchUpId);
      expect(waiting.matchUpStatus).toBe(matchUpStatus);
      expect(waiting).not.toHaveProperty('winningSide');
      const next = feeder(start + 2);
      const second = twoAwards ? award(next, matchUpStatus) : loserGoesTo(next);
      expect(winnerGoesTo(second).matchUpId).toBe(meeting.matchUpId);
      const rec = vi.spyOn(recording, 'recordWholeCall');
      const old = vi.spyOn(writer, 'setMatchUpState');
      if (twoAwards) submit(feeder(start + 3), meeting.matchUpId, double);
      else submit(next, meeting.matchUpId, played(1));
      expect(rec).not.toHaveBeenCalled();
      expect(old).not.toHaveBeenCalled();
      const result = stored(meeting.matchUpId);
      expect(result.matchUpStatus).toBe(twoAwards ? double.matchUpStatus : matchUpStatus);
      if (twoAwards) expect(result).not.toHaveProperty('winningSide');
      else expect(result.winningSide).toBe(2);
      const raw = snapshot().record;
      const positions = standing();

      // Build the other side first so the last result comes from the opposite feeder.
      generate(profile);
      if (twoAwards) {
        award(feeder(start + 2), matchUpStatus);
        enter(feeder(start + 3), double);
      } else enter(feeder(start + 2), played(1));
      award(feeder(start), matchUpStatus);
      enter(feeder(start + 1), double);
      expect(standing()).toStrictEqual(positions);
      expect(snapshot().record).toStrictEqual(raw);
    },
  );

  it.each(arrivals)(
    `$drawType $eventType $drawSize/$participantsCount withdraws a pending ${matchUpStatus} with NOT_PLAYED`,
    (profile) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(frozenInstant));
      const start = profile.drawSize === 8 ? 1 : 5;
      generate(profile);
      const receiver = award(feeder(start), matchUpStatus);
      const rec = vi.spyOn(recording, 'recordWholeCall');
      const old = vi.spyOn(writer, 'setMatchUpState');
      submit(receiver, receiver.matchUpId, { matchUpStatus: NOT_PLAYED });
      expect(rec).not.toHaveBeenCalled();
      expect(old).not.toHaveBeenCalled();
      expect(stored(receiver.matchUpId)).not.toHaveProperty('sideExitProvenance');
      const raw = snapshot().record;
      const positions = standing();

      generate(profile);
      const first = feeder(start);
      enter(first, played(1));
      enter(loserGoesTo(first), { matchUpStatus: NOT_PLAYED });
      expect(standing()).toStrictEqual(positions);
      expect(snapshot().record).toStrictEqual(raw);
    },
  );
}

// An award against the one team present leaves with that team.
// Clearing the opposite feeder leaves the award in place.
for (const double of [false, true])
  it.each([COMPASS, OLYMPIC, PLAYOFF])(
    `%s TEAM 16/13 keeps the award only with the team it belongs to (double ${double})`,
    (drawType) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(frozenInstant));
      const start = () => generateTeams({ drawType, drawSize: 16, participantsCount: 13 });
      const awardFirst = () => {
        const first = feeder(3);
        win(first, 1);
        const receiver = loserGoesTo(first);
        const winningSide = players(receiver).findIndex((id) => !id) + 1;
        enter(receiver, { matchUpStatus: WALKOVER, winningSide });
        return { first, receiver };
      };
      start();
      const { first, receiver } = awardFirst();
      const other = feeder(4);
      const onward = winnerGoesTo(receiver);
      expect(loserGoesTo(other).matchUpId).toBe(receiver.matchUpId);
      if (double) enter(other, { matchUpStatus: DOUBLE_WALKOVER });
      else enter(other, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
      const target = stored(receiver.matchUpId);
      expect(target.matchUpStatus).toBe(double ? BYE : DOUBLE_WALKOVER);
      expect(Object.keys(target.sideExitProvenance ?? {})).toHaveLength(double ? 1 : 2);
      const source = double ? first : other;
      const decided = lines(source).filter((m) => m.matchUpStatus !== TO_BE_PLAYED);
      if (double) expect(decided).toHaveLength(2);
      // Neither feeder loses a team. Check both sets of sides against
      // their stored values before the clear, including any line-ups.
      // The other order can prepare these sides differently on entry.
      const feederSides = () => [first, other].map(({ matchUpId }) => structuredClone(stored(matchUpId).sides));
      const held = feederSides();
      const state = () => {
        const { record, entities } = snapshot();
        for (const { matchUpId } of [first, other]) {
          const feeder = defined(entities.get('match ' + matchUpId)).content;
          if ('sides' in feeder) delete feeder.sides;
        }
        return { record, positions: standing() };
      };
      const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
      const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
      submit(source, receiver.matchUpId);
      expect(feederSides()).toStrictEqual(held);
      const after = state();
      const current = stored(receiver.matchUpId);
      expect(current.matchUpStatus).toBe(double ? BYE : WALKOVER);
      if (double) {
        expect(current).not.toHaveProperty('sideExitProvenance');
        expect(current).not.toHaveProperty('sides');
        expect(lines(receiver).map((m) => m.matchUpStatus)).toStrictEqual([BYE, BYE, BYE]);
      } else {
        expect(Object.values(current.sideExitProvenance ?? {})).toMatchObject([
          { sourceMatchUpId: receiver.matchUpId, matchUpStatus: WALKOVER },
        ]);
      }
      expect(stored(onward.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(stored(onward.matchUpId)).not.toHaveProperty('sideExitProvenance');
      for (const match of [current, stored(onward.matchUpId)]) {
        expect(match.tieMatchUps?.map((m) => m.matchUpStatus)).toStrictEqual([
          TO_BE_PLAYED,
          TO_BE_PLAYED,
          TO_BE_PLAYED,
        ]);
      }
      for (const line of decided) enter(line, clear);
      expect(state()).toStrictEqual(after);
      expect(feederSides()).toStrictEqual(held);
      expect(rec.mock.calls.length).toBe(0);
      expect(old.mock.calls.length).toBe(0);
      start();
      if (double) enter(feeder(4), { matchUpStatus: DOUBLE_WALKOVER });
      else awardFirst();
      expect(after).toStrictEqual(state());
    },
  );
