import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import {
  attempt,
  at,
  byId,
  clear,
  drawId,
  enter,
  generate,
  loserGoesTo,
  matches,
  played,
  players,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

import {
  COMPASS,
  OLYMPIC,
  PLAYOFF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import {
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  CANNOT_CHANGE_WINNING_SIDE,
  INCOMPATIBLE_MATCHUP_STATUS,
  INVALID_MATCHUP_STATUS,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import { SINGLES, DOUBLES } from '@Constants/eventConstants';
import { EXIT } from '@Constants/matchUpActionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  vi.useRealTimers();
});

function offer(matchUpId: string) {
  const result = engine.matchUpActions({ drawId, matchUpId });
  expect(result.error).toBeUndefined();
  return result.validActions?.find((action) => action.type === EXIT);
}

function announced(id: string, send: () => ReturnType<typeof attempt>) {
  const listener = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: listener } });
  const result = send();
  setSubscriptions({ subscriptions: {} });
  expect(result.error, JSON.stringify(result)).toBeUndefined();
  expect(result).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
  const ids = listener.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId);
  expect(ids).toContain(id);
  return ids;
}

const profiles = [FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION].flatMap((drawType) =>
  [SINGLES, DOUBLES].flatMap((eventType) => [1, 2].map((first) => ({ drawType, eventType, first }))),
);
for (const matchUpStatus of [WALKOVER, DEFAULTED] as const)
  it.each(profiles)(
    matchUpStatus + ' for an awaited loser, $drawType $eventType, feeder $first first',
    ({ drawType, eventType, first }) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(frozenInstant));
      generate({ drawType, eventType });
      const source = at('Main', 1, first);
      const other = at('Main', 1, 3 - first);
      enter(source, played(1));
      const target = loserGoesTo(source);
      const { matchUpId } = target;
      expect(loserGoesTo(other).matchUpId).toBe(matchUpId);
      const positions = players(target);
      const winningSide = 1 + positions.findIndex((id) => !id);
      expect(positions.filter(Boolean)).toHaveLength(1);
      const outcome = { matchUpStatus, winningSide };
      const before = structuredClone(storedRecord());
      const pending = offer(matchUpId);
      announced(matchUpId, () => attempt(target, outcome));
      expect(pending).toMatchObject({
        payload: { outcome: { winningSide }, matchUpStatuses: expect.arrayContaining([matchUpStatus]) },
      });
      const receipt = {
        [feederReceiptKey('loser', defined(source.structureId), source.matchUpId)]: {
          matchUpStatus,
          previousMatchUpStatus: matchUpStatus,
          sourceMatchUpId: matchUpId,
        },
      };
      expect(stored(matchUpId).sideExitProvenance).toStrictEqual(receipt);
      expect(stored(matchUpId).matchUpStatus).toBe(matchUpStatus);
      expect(stored(matchUpId)).not.toHaveProperty('winningSide');
      expect(players(byId(matchUpId))).toStrictEqual(positions);
      expect(players(winnerGoesTo(target)).filter(Boolean)).toHaveLength(0);
      const waiting = structuredClone(storedRecord());
      announced(matchUpId, () => attempt(target, clear));
      expect(stored(matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(stored(matchUpId)).not.toHaveProperty('score');
      expect(stored(matchUpId)).not.toHaveProperty('sideExitProvenance');
      expect(offer(matchUpId)).toBeDefined();
      expect(engine.setState(waiting).success).toBe(true);
      const changes = announced(other.matchUpId, () => attempt(other, played(1)));
      expect(changes).toContain(matchUpId);
      const arrived = players(other)[1];
      expect(players(winnerGoesTo(target))).toContain(arrived);
      expect(stored(matchUpId)).toMatchObject({ matchUpStatus, winningSide });
      const settled = snapshot();
      expect(stored(matchUpId).sideExitProvenance).toStrictEqual(receipt);
      generate({ drawType, eventType });
      enter(at('Main', 1, first), played(1));
      enter(loserGoesTo(at('Main', 1, first)), outcome);
      enter(at('Main', 1, 3 - first), played(1));
      expect(settled.record).toStrictEqual(snapshot().record);
      expect(engine.setState(before).success).toBe(true);
      enter(other, played(1));
      enter(target, outcome);
      // An award entered while waiting records its origin. The same award
      // entered last needs no receipt. Everything else must agree.
      expect(stored(matchUpId)).not.toHaveProperty('sideExitProvenance');
      const early = defined(settled.entities.get('match ' + matchUpId)).content;
      if ('sideExitProvenance' in early) delete early.sideExitProvenance;
      expect(settled.record).toStrictEqual(snapshot().record);
    },
  );

it('does not offer or award a walkover to a vacant position with no feeder', () => {
  generate({ drawType: FIRST_MATCH_LOSER_CONSOLATION });
  enter(at('Main', 1, 1), played(1));
  const target = loserGoesTo(at('Main', 1, 1));
  const record = structuredClone(storedRecord());
  const draw = defined(record.events?.[0].drawDefinitions?.[0]);
  draw.links = [];
  expect(engine.setState(record).success).toBe(true);
  const before = structuredClone(storedRecord());
  expect(offer(target.matchUpId)).toBeUndefined();
  const listener = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: listener } });
  const result = attempt(target, { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(result.error).toStrictEqual(INVALID_MATCHUP_STATUS);
  expect(storedRecord()).toStrictEqual(before);
  expect(listener).not.toHaveBeenCalled();
});

it.each([WALKOVER, DEFAULTED] as const)(
  'also keeps a pending %s receipt in a match fed by winners',
  (matchUpStatus) => {
    generate({ drawType: FIRST_ROUND_LOSER_CONSOLATION });
    const source = at('Main', 1, 1);
    enter(source, played(1));
    const target = winnerGoesTo(source);
    const id = target.matchUpId;
    const before = structuredClone(storedRecord());
    const other = at('Main', 1, 2);
    const outcome = { matchUpStatus, winningSide: 2 };
    enter(target, outcome);
    const receipt = {
      [feederReceiptKey('winner', defined(source.structureId), source.matchUpId)]: {
        matchUpStatus,
        previousMatchUpStatus: matchUpStatus,
        sourceMatchUpId: id,
      },
    };
    expect(stored(id).sideExitProvenance).toStrictEqual(receipt);
    enter(other, played(1));
    expect(stored(id)).toMatchObject(outcome);
    expect(stored(id).sideExitProvenance).toStrictEqual(receipt);
    expect(engine.setState(before).success).toBe(true);
    enter(other, played(1));
    enter(target, outcome);
    expect(stored(id)).toMatchObject(outcome);
    expect(stored(id)).not.toHaveProperty('sideExitProvenance');
  },
);

const feeders = [COMPASS, FIRST_ROUND_LOSER_CONSOLATION].flatMap((drawType) =>
  [SINGLES, DOUBLES].flatMap((eventType) => [WALKOVER, DEFAULTED].map((status) => ({ drawType, eventType, status }))),
);
for (const awardTo of [winnerGoesTo, loserGoesTo]) {
  it.each(feeders)(
    awardTo.name + ' protects only the feeder of an entered $status ($drawType $eventType)',
    ({ drawType, eventType, status }) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(frozenInstant));
      const start = () => {
        generate({ drawType, eventType });
        return defined(
          matches().find(
            (m) =>
              m.roundNumber === 1 &&
              m.roundPosition === 3 &&
              m.loserMatchUpId &&
              players(m).filter(Boolean).length === 2,
          ),
        );
      };
      const source = start();
      enter(source, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: false });
      const target = awardTo(source);
      const id = target.matchUpId;
      const award = { matchUpStatus: status, winningSide: 1 + players(target).findIndex((player) => !player) };
      const carry = { propagateExitStatus: true };
      enter(target, award, carry);
      const held = structuredClone(stored(id));
      expect(held.sideExitProvenance).toBeDefined();
      const before = structuredClone(storedRecord());
      const blocked = [
        [clear, RESULTS_DOWNSTREAM],
        [played(1), CANNOT_CHANGE_WINNING_SIDE],
        [{ matchUpStatus: DOUBLE_WALKOVER }, INCOMPATIBLE_MATCHUP_STATUS],
        [{ matchUpStatus: DOUBLE_DEFAULT }, INCOMPATIBLE_MATCHUP_STATUS],
      ] as const;
      const listener = vi.fn();
      deleteNotices();
      setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: listener } });
      for (const [outcome, error] of blocked) {
        expect(attempt(source, outcome).error?.code).toBe(error.code);
        expect(storedRecord()).toStrictEqual(before);
      }
      setSubscriptions({ subscriptions: {} });
      expect(listener).not.toHaveBeenCalled();
      for (const replacement of [played(2), { matchUpStatus: DEFAULTED, winningSide: 2 }]) {
        expect(engine.setState(structuredClone(before)).success).toBe(true);
        announced(source.matchUpId, () => attempt(source, replacement));
        expect(stored(id)).toStrictEqual(held);
        const after = standing();
        const raw = snapshot().record;
        const fresh = start();
        enter(fresh, replacement);
        enter(awardTo(fresh), award, carry);
        expect(after).toStrictEqual(standing());
        expect(raw).toStrictEqual(snapshot().record);
      }
      expect(engine.setState(structuredClone(before)).success).toBe(true);
      announced(id, () => attempt(target, clear));
      expect(stored(id)).not.toHaveProperty('sideExitProvenance');
      announced(source.matchUpId, () => attempt(source, clear));
      const cleared = standing();
      start();
      expect(cleared).toStrictEqual(standing());
    },
  );
}

// A seat can run to the end of the structure or stop at an open match
// that has further winner and loser links.
const passages = [
  { drawSize: 16, participantsCount: 13, doubles: 5, singles: 5, byes: 2 },
  { drawSize: 32, participantsCount: 27, doubles: 9, singles: 3, byes: 1 },
  { drawSize: 32, participantsCount: 27, doubles: 7, singles: 13, byes: 2 },
  { drawSize: 64, participantsCount: 51, doubles: 7, singles: 7, byes: 2 },
  { drawSize: 64, participantsCount: 50, doubles: 15, singles: 29, byes: 3 },
  { drawSize: 64, participantsCount: 49, doubles: 15, singles: 29, byes: 4 },
];
for (const { drawSize, participantsCount, singles, doubles, byes } of passages)
  for (const drawType of [COMPASS, OLYMPIC, PLAYOFF])
    for (const eventType of [SINGLES, DOUBLES])
      it.each([WALKOVER, DEFAULTED] as const)(
        `${drawType} ${drawSize}/${participantsCount} ${eventType} restores a pending %s through ${byes} ${byes === 1 ? 'BYE' : 'BYEs'}`,
        (matchUpStatus) => {
          vi.useFakeTimers({ toFake: ['Date'] });
          vi.setSystemTime(new Date(frozenInstant));
          const start = () => {
            const position = eventType === DOUBLES ? doubles : singles;
            generate({ drawType, drawSize, participantsCount, eventType });
            const first = defined(
              matches().find((m) => m.roundNumber === 1 && m.roundPosition === position && players(m).every(Boolean)),
            );
            const feeder = at(defined(first.structureName), 1, position + 1);
            enter(first, played(1));
            const target = loserGoesTo(first);
            expect(loserGoesTo(feeder).matchUpId).toBe(target.matchUpId);
            const winningSide = 1 + players(target).findIndex((p) => !p);
            enter(target, { matchUpStatus, winningSide });
            return { id: target.matchUpId, feeder };
          };
          const { id, feeder } = start();
          let below = loserGoesTo(byId(id));
          for (let i = 0; i < byes; i++) {
            expect(below.matchUpStatus).toBe(BYE);
            if (i + 1 < byes) below = winnerGoesTo(below);
          }
          if (below.winnerMatchUpId) expect(winnerGoesTo(below).matchUpStatus).toBe(TO_BE_PLAYED);
          const receipt = structuredClone(stored(id).sideExitProvenance);
          expect(receipt).toBeDefined();
          enter(feeder, { matchUpStatus, winningSide: 1 }, { propagateExitStatus: true });
          expect(stored(id).matchUpStatus).toBe(matchUpStatus === WALKOVER ? DOUBLE_WALKOVER : DOUBLE_DEFAULT);
          const meeting = standing();
          const both = snapshot().record;
          const rec = vi.spyOn(recording, 'recordWholeCall');
          const old = vi.spyOn(writer, 'setMatchUpState');
          announced(feeder.matchUpId, () => attempt(feeder, clear));
          expect(rec).not.toHaveBeenCalled();
          expect(old).not.toHaveBeenCalled();
          expect(stored(id).matchUpStatus).toBe(matchUpStatus);
          expect(stored(id).sideExitProvenance).toStrictEqual(receipt);
          const after = standing();
          const raw = snapshot().record;
          const fresh = start();
          expect(after).toStrictEqual(standing());
          expect(raw).toStrictEqual(snapshot().record);
          enter(fresh.feeder, { matchUpStatus, winningSide: 1 }, { propagateExitStatus: true });
          expect(meeting).toStrictEqual(standing());
          expect(both).toStrictEqual(snapshot().record);
        },
      );
