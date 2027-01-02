import { buildOutcomeView } from '@Mutate/matchUps/outcome/view';
import { calledOffArrival, openSource, openWinnerTarget } from '@Mutate/matchUps/outcome/plan/planShared';
import { waitingOnSameFeeder } from '@Mutate/matchUps/outcome/plan/withdrawal';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { drawId, matches, played } from './ruleExamples/standingDraw';
import { main, read, start } from './openReceiver';
import { afterEach, expect, it } from 'vitest';
import { draw, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { CANNOT_CHANGE_OUTCOME, INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { LUCKY_DRAW, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { WALKOVER, DOUBLE_WALKOVER, COMPLETED } from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});
function inspect(matchUpId: string, winningSide: 1 | 2) {
  const tournamentRecord = storedRecord();
  const request = { matchUpId, winningSide, flags: { propagateRetirementAsExit: false } };
  const view = buildOutcomeView({
    tournamentRecord,
    event: tournamentRecord.events?.[0],
    drawDefinition: draw(),
    inContextDrawMatchUps: matches(),
    request,
  });
  return { request, view };
}

for (const eventType of [SINGLES, DOUBLES, TEAM]) {
  for (const required of [true, false]) {
    for (const named of [false, true]) {
      it(`${eventType}, participants ${required ? 'required' : 'optional'}, ${named ? 'both assigned' : 'one assigned'} at a walkover`, () => {
        const { put } = start({ drawType: SINGLE_ELIMINATION, eventType, required, named });
        const source = main(1);
        const { view } = inspect(source, 1);
        expect(view.participants.requireForScoring).toBe(required);
        expect(view.targets.sideParticipantIds[1]).toBeTruthy();
        expect(!!view.targets.sideParticipantIds[2]).toBe(named);
        expect(openSource(view)).toBe(!required && !named);
        const prepared = structuredClone(storedRecord());
        const outcome = { matchUpStatus: WALKOVER, winningSide: 1 };
        if (required && !named) {
          const call = playCall({
            prepared,
            params: { drawId, matchUpId: source, outcome, ...(eventType === TEAM && { disableAutoCalc: true }) },
          });
          expect(call.result.error).toStrictEqual(INVALID_MATCHUP_STATUS);
          expect(storedRecord()).toStrictEqual(prepared);
          expect(call.notices).toStrictEqual([]);
          return;
        }
        put(source, outcome);
        expect(stored(main(2)).drawPositions).toStrictEqual([1]);
      });
    }
  }
  it(eventType + ' identifies the unnamed winner entering a played match', () => {
    const { put, score } = start({
      drawType: LUCKY_DRAW,
      drawSize: 11,
      byes: [12],
      doubleExitPropagateBye: false,
      eventType,
      keep: (n) => n % 2 === 0,
    });
    const source = main(1, 2),
      target = main(2);
    score(main(1), 2);
    put(source, { matchUpStatus: DOUBLE_WALKOVER });
    const inspectNow = () => {
      const { view, request } = inspect(source, 1);
      expect(view.isTeam).toBe(eventType === TEAM);
      expect(openWinnerTarget(view, request)?.matchUpId).toBe(target);
    };
    inspectNow();
    score(target, 1);
    inspectNow();
    const outcome =
      eventType === TEAM
        ? {
            matchUpStatus: COMPLETED,
            winningSide: 1,
            score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 0, winningSide: 1 }] },
          }
        : played(1);
    const prepared = structuredClone(storedRecord());
    const call = playCall({
      prepared,
      params: {
        drawId,
        matchUpId: source,
        outcome,
        allowChangePropagation: true,
        ...(eventType === TEAM && { disableAutoCalc: true }),
      },
    });
    expect(call.result.error).toStrictEqual(CANNOT_CHANGE_OUTCOME);
    expect(call.result.context?.blockingMatchUpId).toBe(target);
    expect(storedRecord()).toStrictEqual(prepared);
    expect(call.notices).toStrictEqual([]);
  });
}
// A temporary withdrawal is part of the same loss. A different winner
// can leave a genuine vacancy, even if a new position is written later.
it.each([
  ['loser', true, true, 'wait'],
  ['loser', false, false, 'wait'],
  ['loser', false, true, 'release'],
  ['winner', true, false, 'keep'],
  ['winner', false, false, 'release'],
  [undefined, false, false, 'wait'],
  [undefined, false, true, 'release'],
] as const)('called off, carry %s, same winner %s, departure %s', (carry, sameWinner, leaves, action) => {
  expect(calledOffArrival({ carry, sameWinner, leaves, occupied: true })).toBe(action);
});

it('the waiting walkover needs both the old claim and a confirmed incoming position', () => {
  const profile = { drawType: SINGLE_ELIMINATION, byes: [2] };
  const { score, put } = start(profile);
  const source = main(1, 3),
    receiver = main(2, 2);
  const award = { matchUpStatus: WALKOVER, winningSide: 2 };
  const carry = { propagateExitStatus: true };
  score(source, 1);
  const arriving = [{ op: 'setMatchUpDrawPositions' as const, matchUpId: receiver, drawPositions: [6] }];
  expect(waitingOnSameFeeder(inspect(source, 2).view, arriving, 2)).toBeUndefined();
  put(receiver, award, carry);
  const { view } = inspect(source, 2);
  expect(waitingOnSameFeeder(view, [], 2)).toBeUndefined();
  expect(waitingOnSameFeeder(view, arriving, 2)).toBe(receiver);
  score(source, 2, { allowChangePropagation: true });
  expect(stored(receiver).matchUpStatus).toBe(WALKOVER);
  expect(stored(receiver).drawPositions).toEqual([6]);
  score(source, 1, {}, '7-5 7-5');
  const actual = read();
  const fresh = start(profile);
  fresh.score(main(1, 3), 1, {}, '7-5 7-5');
  fresh.put(main(2, 2), award, carry);
  expect(actual).toStrictEqual(read());
});
