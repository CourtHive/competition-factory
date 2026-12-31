import {
  attempt,
  clear,
  enter,
  generate,
  loserGoesTo,
  matches,
  played,
  players,
  standing,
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

function clearFeeder(source: Parameters<typeof attempt>[0], affected: string) {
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
  const result = attempt(source, clear);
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
            clearFeeder(other, target.matchUpId);
            expect(snapshot().record).toStrictEqual(pending);
            expect(engine.setState(both).success).toBe(true);
            rec.mockClear();
            old.mockClear();
            clearFeeder(holder, onward.matchUpId);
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
