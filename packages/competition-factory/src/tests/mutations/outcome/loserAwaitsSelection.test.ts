import {
  at,
  clear,
  drawId,
  enter,
  generate,
  generateTeams,
  lines,
  win,
  loserGoesTo,
  loserOf,
  played,
  players,
  standing,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import { DEFAULTED, DOUBLE_WALKOVER, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { ADAPTIVE } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const now = '2026-10-25T00:01:00.000Z';
const first = () => at('East', 1);
const receiver = () => loserGoesTo(first);

function open(eventType: string) {
  setClock(now);
  generate({ drawType: ADAPTIVE, drawSize: 6, eventType });
  const scoring = { requireParticipantsForScoring: true, propagateExitStatus: false };
  expect(engine.attachPolicies({ policyDefinitions: { scoring }, allowReplacement: true }).success).toBe(true);
}

function choose(keep: boolean) {
  const { structureId } = first();
  const loser = defined(loserOf(first));
  const { rounds } = engine.getLuckyDrawRoundStatus({ drawId, structureId });
  const round = defined(rounds?.find((r) => r.roundNumber === 1));
  const participantId = defined(round.eligibleLosers.find((l) => (l.participantId === loser) === keep)?.participantId);
  expect(engine.luckyDrawAdvancement({ drawId, structureId, roundNumber: 1, participantId }).success).toBe(true);
}

const initial = played(1, '6-1 6-2');
function submit(matchUpId: string, outcome: object, copies: number) {
  const prepared = structuredClone(storedRecord());
  const copy = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const oldWrite = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  expect(call.arrayStack).toBe(true);
  expect.soft(copy).toHaveBeenCalledTimes(copies);
  expect.soft(oldWrite).toHaveBeenCalledTimes(copies);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  return call;
}

const corrections = [
  ['clear', clear, { success: true, connectedStructures: undefined }],
  ['correct the score', played(1), { success: true, context: {} }],
] as const;

for (const eventType of [SINGLES, DOUBLES]) {
  it.each(corrections)(`${eventType} can %s before a loser is chosen`, (_, outcome, reply) => {
    open(eventType);
    if (outcome !== clear) enter(first, outcome);
    const fresh = snapshot().record;
    // A first write stamps the draw. The untouched draw for the clear has no such stamp.
    if (outcome === clear) {
      defined(fresh.events?.[0]?.drawDefinitions?.[0]).factory = {
        timeStamp: Date.parse(now),
        version: engine.version(),
      };
    }
    const expected = standing();

    open(eventType);
    enter(first, initial);
    const { matchUpId } = first();
    expect(players(receiver).filter(Boolean)).toHaveLength(0);
    const waiting = structuredClone(stored(receiver().matchUpId));
    const { result, notices } = submit(matchUpId, outcome, 0);
    expect(result).toStrictEqual(reply);
    expect(notices.map((notice) => notice.split(' ')[0])).toStrictEqual([
      'modifyDrawDefinition',
      'modifyMatchUp',
      'updateInContextMatchUp',
    ]);
    for (const notice of notices.slice(1)) expect(notice).toContain(matchUpId);
    expect(stored(receiver().matchUpId)).toStrictEqual(waiting);
    expect(standing()).toStrictEqual(expected);
    expect(snapshot().record).toStrictEqual(fresh);
  });

  it.each([true, false])(`${eventType} clears a result after advancement (selected %s)`, (keep) => {
    open(eventType);
    enter(first, initial);
    const loser = defined(loserOf(first));
    const next = () => at('East', 2, 2);
    for (const n of [2, 3]) enter(at('East', 1, n), played(1));
    expect(players(receiver).filter(Boolean)).toHaveLength(0);
    expect(players(next)).not.toContain(loser);
    choose(keep);
    expect(players(keep ? next : receiver)).toContain(loser);
    expect(players(keep ? receiver : next)).not.toContain(loser);

    // When the loser went on with the winners, another player holds the
    // linked seat. The ordinary pre-selection clear cannot take it back.
    const { matchUpId } = first();
    const occupied = players(receiver);
    const { result } = submit(matchUpId, clear, keep ? 1 : 0);
    expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
    expect(stored(matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(stored(matchUpId)).not.toHaveProperty('winningSide');
    if (keep) expect(players(receiver)).toStrictEqual(occupied);
    else expect(players(receiver)).not.toContain(loser);
  });
}

function waitingBesideBye() {
  setClock(now);
  generate({ drawType: ADAPTIVE, drawSize: 6, eventType: SINGLES });
  enter(first, { matchUpStatus: DOUBLE_WALKOVER });
  return at('East', 1, 2);
}

it.each([WALKOVER, DEFAULTED, RETIRED])(
  'the same winner by %s before selection has no blank score',
  (matchUpStatus) => {
    const outcome = { matchUpStatus, winningSide: 1, score: { scoreStringSide1: '', scoreStringSide2: '' } };
    const fresh = waitingBesideBye();
    enter(fresh, outcome);
    expect(stored(fresh.matchUpId)).not.toHaveProperty('score');
    const expected = snapshot().record;
    const positions = standing();

    const target = waitingBesideBye();
    enter(target, initial);
    expect(stored(target.matchUpId).score).toStrictEqual(initial.score);
    const { result, notices } = submit(target.matchUpId, outcome, 0);
    expect(result).toStrictEqual({ success: true, context: {} });
    expect(stored(target.matchUpId)).not.toHaveProperty('score');
    expect(stored(target.matchUpId)).toMatchObject({ matchUpStatus, winningSide: 1 });
    expect(notices.map((item) => item.split(' ')[0])).toStrictEqual([
      'modifyDrawDefinition',
      'modifyMatchUp',
      'updateInContextMatchUp',
    ]);
    expect(standing()).toStrictEqual(positions);
    expect(snapshot().record).toStrictEqual(expected);
  },
);

it('repeating only the winner before selection keeps the score', () => {
  open(SINGLES);
  enter(first, initial);
  const before = snapshot().record;
  const { result } = submit(first().matchUpId, { winningSide: 1 }, 0);
  expect(result).toStrictEqual({ success: true, context: {} });
  expect(snapshot().record).toStrictEqual(before);
});

it('the private clear of a changed winner beside a bye has to wait for the whole replacement', () => {
  const fresh = waitingBesideBye();
  enter(fresh, played(2));
  const expected = standing();
  const target = waitingBesideBye();
  enter(target, initial);
  const { result } = submit(target.matchUpId, played(2), 1);
  expect(result).toStrictEqual({ success: true, context: {} });
  expect(standing()).toStrictEqual(expected);
});

it('a team clear before selection must also clear its lines', () => {
  setClock(now);
  generateTeams({ drawType: ADAPTIVE, drawSize: 6 });
  const expected = standing();
  win(first, 1);
  const { result } = submit(first().matchUpId, clear, 1);
  expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
  for (const line of lines(first)) expect(stored(line.matchUpId)).not.toHaveProperty('winningSide');
  expect(standing()).toStrictEqual(expected);
});
