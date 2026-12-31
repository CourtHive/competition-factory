import { attachTeamLineUps } from '@Tests/testHarness/outcome/fixtureResult';
import {
  clear,
  drawId,
  enter,
  loserGoesTo,
  matches,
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
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import {
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import { COMPASS, DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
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

function open(drawType: string, eventType: string) {
  engine.reset();
  const tieFormat = {
    collectionDefinitions: [
      { collectionId: 'singles', collectionName: 'Singles', matchUpType: SINGLES, matchUpCount: 3, matchUpValue: 1 },
    ],
    winCriteria: { valueGoal: 2 },
  };
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [
      { drawSize: 16, participantsCount: 13, drawType, drawId, eventType, ...(eventType === TEAM && { tieFormat }) },
    ],
    nonRandom: 15,
    setState: true,
  });
  expect(generated.success).toBe(true);
  if (eventType === TEAM) attachTeamLineUps(drawId);
  const first = (position: number) =>
    defined(
      matches().find(
        (m) => m.roundNumber === 1 && m.roundPosition === position && m.sides?.every((s) => s.participantId),
      ),
    );
  const match = first(4);
  const source = first(7);
  const bye = loserGoesTo(source);
  const receiver = winnerGoesTo(bye);
  const swap = () =>
    expect(
      engine.swapDrawPositionAssignments({ drawId, structureId: match.structureId, drawPositions: [16, 15] }).success,
    ).toBe(true);
  const send = () => enter(source, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: true });
  return { match, source, bye, receiver, swap, send, opposite: first(2) };
}

function announced(receiverId: string, run: () => ReturnType<typeof enter>, untouched: string[] = []) {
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
  const result = captureReturn(run());
  setSubscriptions({ subscriptions: {} });
  assertResultNotices({ recordBefore, record: JSON.stringify(storedRecord()), notices });
  expect(changed).toContain(receiverId);
  for (const id of untouched) expect(changed).not.toContain(id);
  return result;
}

for (const [drawType, eventType] of [
  [COMPASS, SINGLES],
  [FEED_IN_CHAMPIONSHIP, DOUBLES],
]) {
  for (const propagateExitStatus of [false, true]) {
    for (const status of [WALKOVER, DEFAULTED, RETIRED]) {
      it(`${drawType} ${eventType} restores the earlier exit past a BYE on a change to ${status}, carry ${propagateExitStatus}`, () => {
        const { match, source, bye, receiver, swap, send } = open(drawType, eventType);
        enter(match, played(1));
        send();
        const held = structuredClone(stored(bye.matchUpId).sideExitProvenance);
        expect(stored(bye.matchUpId).matchUpStatus).toBe(BYE);
        expect(Object.values(held ?? {})).toMatchObject([
          { sourceMatchUpId: source.matchUpId, matchUpStatus: WALKOVER },
        ]);
        expect(stored(receiver.matchUpId).matchUpStatus).toBe(WALKOVER);
        swap();

        // The swap still drops the receipt one round on. The next result owes it.
        const waiting = stored(receiver.matchUpId);
        expect(stored(bye.matchUpId).sideExitProvenance).toStrictEqual(held);
        expect(waiting.matchUpStatus).toBe(TO_BE_PLAYED);
        expect(Object.hasOwn(waiting, 'sideExitProvenance')).toBe(false);
        expect(waiting.schedule?.scoredTime).toBeDefined();
        const params = { propagateExitStatus, propagateRetirementAsExit: true };
        const outcome = {
          matchUpStatus: status,
          winningSide: 1,
          ...(status !== WALKOVER && { score: played(1, '1-0').score }),
        };
        const rec = vi.spyOn(recording, 'recordWholeCall');
        const old = vi.spyOn(writer, 'setMatchUpState');
        const result = announced(receiver.matchUpId, () => enter(match, outcome, params));
        const final = snapshot().record;
        const standings = standing();
        expect(Object.values(stored(receiver.matchUpId).sideExitProvenance ?? {})).toMatchObject([
          { sourceMatchUpId: source.matchUpId, matchUpStatus: WALKOVER },
        ]);

        // The same swap before either result leaves no outstanding carry.
        const fresh = open(drawType, eventType);
        fresh.swap();
        fresh.send();
        enter(fresh.match, outcome, params);
        expect(standings).toStrictEqual(standing());
        if (status === WALKOVER) expect(Object.hasOwn(stored(fresh.match.matchUpId), 'score')).toBe(false);
        expect(final).toStrictEqual(snapshot().record);

        // The caller gets the same reply as for an ordinary correction.
        const control = open(drawType, eventType);
        control.swap();
        enter(control.match, played(1));
        control.send();
        expect(result).toStrictEqual(captureReturn(enter(control.match, outcome, params)));
        expect(final).toStrictEqual(snapshot().record);
        expect(rec).not.toHaveBeenCalled();
        expect(old).not.toHaveBeenCalled();
      });
    }
  }
}

// A new result suffices to expose the loss. No earlier score on this match is needed.
for (const throughTwo of [false, true]) {
  it(`restores the carry through ${throughTwo ? 'two BYEs' : 'one BYE'} on the next result`, () => {
    const setup = () => {
      const draw = open(throughTwo ? DOUBLE_ELIMINATION : COMPASS, SINGLES);
      if (throughTwo) enter(draw.opposite, { matchUpStatus: DOUBLE_DEFAULT }, { propagateExitStatus: true });
      return draw;
    };
    const { match, receiver, send, swap } = setup();
    send();
    const last = throughTwo ? winnerGoesTo(receiver) : receiver;
    if (throughTwo) expect(stored(receiver.matchUpId).matchUpStatus).toBe(BYE);
    expect(stored(last.matchUpId).matchUpStatus).toBe(WALKOVER);
    swap();
    expect(stored(last.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    const rec = vi.spyOn(recording, 'recordWholeCall');
    const old = vi.spyOn(writer, 'setMatchUpState');
    const outcome = { matchUpStatus: WALKOVER, winningSide: 1 };
    const result = announced(last.matchUpId, () => enter(match, outcome));
    const actual = snapshot().record;
    const fresh = setup();
    fresh.swap();
    fresh.send();
    expect(result).toStrictEqual(captureReturn(enter(fresh.match, outcome)));
    expect(actual).toStrictEqual(snapshot().record);
    expect(rec).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
  });
}

// An exit can be withdrawn before or after the swap. The next unrelated
// correction must leave those players alone, even with retirement propagation.
function carryExample(two: boolean, eventType: string, status: string) {
  const drawType = two ? DOUBLE_ELIMINATION : COMPASS;
  const { match, source, opposite, bye, receiver, swap } = open(drawType, eventType);
  if (two) enter(opposite, { matchUpStatus: DOUBLE_DEFAULT }, { propagateExitStatus: true });
  const destination = two ? winnerGoesTo(receiver) : receiver;
  const path = two ? [bye, receiver, destination] : [bye, destination];
  const send = (propagateExitStatus: boolean) =>
    enter(
      source,
      {
        matchUpStatus: status,
        winningSide: 2,
        ...(status === RETIRED && { score: played(2, '0-1').score }),
      },
      { propagateExitStatus, propagateRetirementAsExit: true },
    );
  const correct = () => enter(match, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: false });
  return { match, source, path, destination, swap, send, correct };
}

for (const eventType of [SINGLES, DOUBLES]) {
  for (const two of [false, true]) {
    for (const status of [WALKOVER, DEFAULTED, RETIRED]) {
      for (const when of ['from the start', 'before', 'after', 'both']) {
        it(`${two ? 'two BYEs' : 'one BYE'} ${eventType} leaves ${status} withdrawn with carry off ${when}`, () => {
          const setup = () => carryExample(two, eventType, status);
          const { match, path, send, swap, correct } = setup();
          enter(match, played(1));
          send(when !== 'from the start');
          if (when !== 'from the start') {
            for (const m of path) expect(stored(m.matchUpId).sideExitProvenance).toBeDefined();
          }
          if (when === 'before' || when === 'both') send(false);
          swap();
          if (when === 'after' || when === 'both') send(false);
          for (const m of path) expect(Object.hasOwn(stored(m.matchUpId), 'sideExitProvenance')).toBe(false);

          const rec = vi.spyOn(recording, 'recordWholeCall');
          const old = vi.spyOn(writer, 'setMatchUpState');
          const result = announced(
            match.matchUpId,
            correct,
            path.map((m) => m.matchUpId),
          );
          const actual = snapshot().record;
          const standings = standing();
          const fresh = setup();
          fresh.swap();
          fresh.send(false);
          expect(result).toStrictEqual(captureReturn(fresh.correct()));
          expect(standings).toStrictEqual(standing());
          expect(actual).toStrictEqual(snapshot().record);
          expect(rec).not.toHaveBeenCalled();
          expect(old).not.toHaveBeenCalled();
        });
      }
    }
  }

  it(`${eventType} keeps the original retirement on both BYEs and the next match`, () => {
    const setup = () => carryExample(true, eventType, RETIRED);
    const { match, source, path, destination, send, swap, correct } = setup();
    enter(match, played(1));
    send(true);
    swap();
    expect(stored(source.matchUpId).matchUpStatus).toBe(RETIRED);
    for (const m of path.slice(0, 2)) expect(stored(m.matchUpId).matchUpStatus).toBe(BYE);
    expect(stored(destination.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(Object.hasOwn(stored(destination.matchUpId), 'sideExitProvenance')).toBe(false);

    const rec = vi.spyOn(recording, 'recordWholeCall');
    const old = vi.spyOn(writer, 'setMatchUpState');
    const result = announced(destination.matchUpId, correct);
    const actual = snapshot().record;
    const standings = standing();
    const fresh = setup();
    fresh.swap();
    fresh.send(true);
    expect(result).toStrictEqual(captureReturn(fresh.correct()));
    for (const m of fresh.path) {
      expect(Object.values(stored(m.matchUpId).sideExitProvenance ?? {})).toMatchObject([
        { sourceMatchUpId: fresh.source.matchUpId, previousMatchUpStatus: RETIRED, matchUpStatus: WALKOVER },
      ]);
    }
    expect(Object.hasOwn(stored(fresh.match.matchUpId), 'score')).toBe(false);
    expect(standings).toStrictEqual(standing());
    expect(actual).toStrictEqual(snapshot().record);
    expect(rec).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
  });
}

// A team result can be planned first as a result between players.
// The line-ups still belong to the teams on the match they played.
function teamSwap(drawType: string, donor: string, first: boolean) {
  const { match, swap, source, opposite } = open(drawType, TEAM);
  if (first) swap();
  const carry = { propagateExitStatus: true };
  if (drawType === DOUBLE_ELIMINATION) enter(opposite, { matchUpStatus: DOUBLE_DEFAULT }, carry);
  enter(source, { matchUpStatus: donor, winningSide: 2 }, carry);
  if (!first) swap();
  return { match, source };
}

for (const drawType of [COMPASS, DOUBLE_ELIMINATION])
  for (const donor of [WALKOVER, DEFAULTED])
    for (const propagateExitStatus of [false, true])
      it.each([WALKOVER, DEFAULTED, DOUBLE_WALKOVER] as const)(
        `team line-ups after ${drawType} ${donor} and a swap, then %s with carry ${propagateExitStatus}`,
        (matchUpStatus) => {
          const run = (swapFirst: boolean) => {
            const { match, source } = teamSwap(drawType, donor, swapFirst);
            const next = winnerGoesTo(loserGoesTo(source));
            const held = next.matchUpStatus === BYE ? winnerGoesTo(next) : next;
            const waiting = stored(held.matchUpId);
            expect(waiting.matchUpStatus).toBe(swapFirst ? donor : TO_BE_PLAYED);
            if (!swapFirst) {
              expect(waiting).not.toHaveProperty('sideExitProvenance');
              expect(waiting).not.toHaveProperty('sides');
            }
            const state = () => {
              const { record, entities } = snapshot();
              // The swap itself drops the receiver's sides and a line-up on the
              // intervening BYE. Compare all fields written by this result.
              const owed = defined(entities.get('match ' + held.matchUpId)).content;
              if ('sides' in owed) delete owed.sides;
              if (next.matchUpStatus === BYE) {
                const bye = defined(entities.get('match ' + next.matchUpId)).content;
                if ('sides' in bye && bye.sides?.[1]) delete bye.sides[1].lineUp;
              }
              return { record, teams: standing() };
            };
            const receiver = winnerGoesTo(match);
            const copy = vi.spyOn(recording, 'recordWholeCall').mockClear();
            const older = vi.spyOn(writer, 'setMatchUpState').mockClear();
            const result = announced(match.matchUpId, () =>
              enter(
                match,
                { matchUpStatus, ...(matchUpStatus === DOUBLE_WALKOVER ? {} : { winningSide: 1 }) },
                { propagateExitStatus },
              ),
            );
            expect(copy.mock.calls.length).toBe(0);
            expect(older.mock.calls.length).toBe(0);
            expect(stored(held.matchUpId).matchUpStatus).toBe(donor);
            expect(Object.values(stored(held.matchUpId).sideExitProvenance ?? {})).toMatchObject([
              { sourceMatchUpId: source.matchUpId, matchUpStatus: donor },
            ]);
            const after = {
              result,
              ...state(),
              played: structuredClone(stored(match.matchUpId)),
              receiver: structuredClone(stored(receiver.matchUpId)),
            };
            const cleared = announced(match.matchUpId, () => enter(match, clear));
            return { ...after, cleared, afterClear: state() };
          };
          const actual = run(false);
          const fresh = run(true);
          expect(fresh.played.sides).toMatchObject([{ drawPosition: 7 }, { drawPosition: 8 }]);
          expect(fresh.played.sides?.map((s) => s.lineUp?.length)).toStrictEqual([3, 3]);
          expect(fresh.receiver).not.toHaveProperty('sides');
          expect(actual).toStrictEqual(fresh);
        },
      );

it.each([WALKOVER, DEFAULTED] as const)(
  'keeps the carried team line-up when a later result completes a %s',
  (donor) => {
    const run = (swapFirst: boolean) => {
      const { opposite: source, match } = open(COMPASS, TEAM);
      const swap = () =>
        expect(
          engine.swapDrawPositionAssignments({ drawId, structureId: source.structureId, drawPositions: [1, 2] })
            .success,
        ).toBe(true);
      if (swapFirst) swap();
      enter(source, { matchUpStatus: donor, winningSide: 2 }, { propagateExitStatus: true });
      if (!swapFirst) swap();
      const held = winnerGoesTo(loserGoesTo(source));
      const receiver = loserGoesTo(held);
      const onward = winnerGoesTo(held);
      const prior = structuredClone(stored(held.matchUpId).sides?.[0]);
      const state = (entered: boolean) => {
        const { record, entities } = snapshot();
        const meeting = defined(entities.get('match ' + held.matchUpId)).content;
        // The swap already dropped this line-up. Neither call changes that side.
        if ('sides' in meeting) {
          expect(meeting.sides?.[0]).toStrictEqual(prior);
          if (meeting.sides?.[0]) delete meeting.sides[0].lineUp;
        }
        // The advancing opponent's next line-up is a separate, open case.
        const next = defined(entities.get('match ' + onward.matchUpId)).content;
        if (entered && 'sides' in next) delete next.sides;
        return { record, teams: standing() };
      };
      const id = receiver.matchUpId;
      expect(receiver).toMatchObject({ structureName: 'Southwest', roundNumber: 1, roundPosition: 1 });
      expect(stored(id)).not.toHaveProperty('sides');
      const copy = vi.spyOn(recording, 'recordWholeCall').mockClear();
      const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
      const result = announced(id, () =>
        enter(match, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: false }),
      );
      expect(copy).not.toHaveBeenCalled();
      expect(old).not.toHaveBeenCalled();
      const after = { result, ...state(true), receiver: structuredClone(stored(id)) };
      const cleared = announced(match.matchUpId, () => enter(match, clear));
      return { after, cleared, ...state(false) };
    };
    const actual = run(false);
    const fresh = run(true);
    expect(fresh.after.receiver).toMatchObject({
      matchUpStatus: donor,
      sides: [{ sideNumber: 1, lineUp: expect.any(Array) }, { sideNumber: 2 }],
    });
    expect(fresh.after.receiver.sides?.[0].lineUp).toHaveLength(3);
    expect(actual.after.receiver).toStrictEqual(fresh.after.receiver);
    expect(actual).toStrictEqual(fresh);
  },
);
