import { drawId, enter, loserGoesTo, matches, played, standing, winnerGoesTo } from './ruleExamples/standingDraw';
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
import { BYE, DEFAULTED, DOUBLE_DEFAULT, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import { COMPASS, DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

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
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, participantsCount: 13, drawType, drawId, eventType }],
    nonRandom: 15,
    setState: true,
  });
  expect(generated.success).toBe(true);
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

function announced(receiverId: string, run: () => ReturnType<typeof enter>) {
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
