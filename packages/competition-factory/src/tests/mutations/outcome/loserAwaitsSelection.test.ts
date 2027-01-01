import {
  at,
  clear,
  drawId,
  enter,
  generate,
  loserGoesTo,
  loserOf,
  played,
  players,
  standing,
} from './ruleExamples/standingDraw';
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
const corrections = [
  ['clear', clear, { success: true, connectedStructures: undefined }],
  ['correct the score', played(1), { success: true, context: {} }],
  ['change the winner', played(2), { success: true, context: {} }],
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
    const copy = vi.spyOn(recording, 'recordWholeCall');
    const oldWrite = vi.spyOn(writer, 'setMatchUpState');
    const { result, arrayStack, notices } = playCall({
      prepared: structuredClone(storedRecord()),
      params: { drawId, matchUpId, outcome },
    });
    expect(result).toStrictEqual(reply);
    expect(arrayStack).toBe(true);
    expect(notices.map((notice) => notice.split(' ')[0])).toStrictEqual([
      'modifyDrawDefinition',
      'modifyMatchUp',
      'updateInContextMatchUp',
    ]);
    for (const notice of notices.slice(1)) expect(notice).toContain(matchUpId);
    expect(stored(receiver().matchUpId)).toStrictEqual(waiting);
    expect(standing()).toStrictEqual(expected);
    expect(snapshot().record).toStrictEqual(fresh);
    expect(copy).not.toHaveBeenCalled();
    expect(oldWrite).not.toHaveBeenCalled();
  });

  it.each([true, false])(`${eventType} seats the first loser only at advancement (selected %s)`, (keep) => {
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
    if (!keep) {
      enter(first, clear);
      expect(players(receiver)).not.toContain(loser);
    }
  });
}
