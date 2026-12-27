import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { notifySubscribers } from '@Global/state/notifySubscribers';
import { setClock, withCapturedClock } from '@Tools/clock';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import {
  deleteNotices,
  getCapturedClock,
  getCapturedStamps,
  getNoticeBuffer,
  setSubscriptions,
} from '@Global/state/globalState';

// constants and types

import { COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import {
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';

const observed = vi.hoisted(() => ({ v1: 0, fault: false, noNoticeSnapshot: false, plans: [] as any[] }));
vi.mock('@Global/state/globalState', async (load) => {
  const original = await load<typeof import('@Global/state/globalState')>();
  return { ...original, getNoticeState: () => (observed.noNoticeSnapshot ? undefined : original.getNoticeState()) };
});
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (load) => {
  const original: any = await load();
  const { inDraftWrites } = await import('@Global/state/withDraftWrites');
  return {
    ...original,
    setMatchUpState: (...args: any[]) => {
      // a write to a copy of the record is a recorded call's reading of v1 (`plan/recordedCall.ts`): v1 was not asked
      if (!inDraftWrites()) observed.v1++;
      return original.setMatchUpState(...args);
    },
  };
});
vi.mock('@Mutate/matchUps/outcome/plan', async (load) => {
  const original: any = await load();
  return {
    ...original,
    planOutcome: (...args: any[]) => {
      const plan = original.planOutcome(...args);
      observed.plans.push(plan);
      return plan;
    },
  };
});
vi.mock('@Mutate/matchUps/outcome/ops', async (load) => {
  const original: any = await load();
  return {
    ...original,
    applyOutcomeOps: (draw: any, ops: any[], ...rest: any[]) => {
      const result = original.applyOutcomeOps(draw, ops, ...rest);
      if (observed.fault) draw.drawName = 'wrong shadow draw';
      return result;
    },
  };
});

const TOPICS = [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS, UPDATE_INCONTEXT_MATCHUP];
const SCOPES = [
  'draw-only',
  'event-only',
  'detached-record',
  'detached-event',
  'record-only',
  'held-draw-detached-event',
  'held',
] as const;
type Scope = (typeof SCOPES)[number];
const epoch = Date.parse('2026-01-01T00:00:00.000Z');
const outcome = (complete: boolean) => {
  const { outcome: result } = generateOutcomeFromScoreString({
    scoreString: complete ? '6-1 6-2' : '3-2',
    matchUpFormat: 'SET3-S:6/TB7',
    matchUpStatus: complete ? COMPLETED : IN_PROGRESS,
  });
  return complete ? result : { ...result, winningSide: undefined };
};

afterEach(() => {
  observed.fault = false;
  observed.noNoticeSnapshot = false;

  setSubscriptions({ subscriptions: {} });
  deleteNotices();
  setClock();
});

function fixture(scope: Scope): { args: any; record: any } {
  setSubscriptions({ subscriptions: {} });
  setClock(epoch - 86400000);
  const generated = mocksEngine.generateTournamentRecord({
    nonRandom: 1,
    drawProfiles: [{ drawSize: 4, drawId: 'd' }],
    setState: true,
  });
  const record = generated.tournamentRecord;
  const event = defined(record.events, 'events')[0];
  const heldDraw = defined(event.drawDefinitions, 'drawDefinitions')[0];
  const drawDefinition = ['held', 'record-only', 'held-draw-detached-event'].includes(scope)
    ? heldDraw
    : structuredClone(heldDraw);
  const contextEvent =
    scope === 'detached-record' || scope === 'held'
      ? event
      : { ...structuredClone(event), drawDefinitions: [drawDefinition] };
  const suppliedEvent = ['draw-only', 'record-only'].includes(scope) ? undefined : contextEvent;
  const tournamentRecord = [
    'detached-record',
    'detached-event',
    'record-only',
    'held-draw-detached-event',
    'held',
  ].includes(scope)
    ? record
    : undefined;
  const matchUpId = defined(
    defined(matchUpsOf(defined(drawDefinition.structures, 'structures')[0]), 'matchUps').find(
      (matchUp: any) => matchUp.roundNumber === 1,
    ),
    'value',
  ).matchUpId;
  deleteNotices();
  return { args: { drawDefinition, event: suppliedEvent, tournamentRecord, matchUpId }, record };
}

function topicsOf(notices: string[]) {
  return notices.map((entry) => entry.split(' ', 1)[0]);
}

function modifiedMatches(notices: string[]) {
  return notices.filter((n) => n.startsWith(MODIFY_MATCHUP + ' ')).map((n) => payloadOf(n).matchUp);
}

function payloadOf(entry: string) {
  return JSON.parse(entry.slice(entry.indexOf(' ') + 1));
}

function play(scope: Scope, complete = true, captured = true) {
  const { args, record } = fixture(scope);
  const untouched = !['held', 'record-only', 'held-draw-detached-event'].includes(scope)
    ? canonicalJson(record)
    : undefined;
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => {
          for (const payload of payloads) notices.push(`${topic} ${canonicalJson(payload)}`);
        },
      ]),
    ),
  });
  let reads = 0;
  setClock(() => epoch + ++reads * 100);

  observed.v1 = 0;
  observed.plans = [];
  const run = () => {
    let result: any = setMatchUpStatus({ ...args, outcome: outcome(complete) });
    notifySubscribers();
    const { stack: _stack, ...returned } = result;
    return returned;
  };
  const result = captured ? withCapturedClock(run) : run();
  if (untouched) expect(canonicalJson(record)).toEqual(untouched);
  expect(result.success).toBe(true);
  expect(observed.v1).toBe(0);
  expect(observed.plans[0]?.ops?.length).toBeGreaterThan(0);
  const matches = args.drawDefinition.structures[0].matchUps;
  const played = matches.find((m: any) => m.matchUpId === args.matchUpId);
  expect(played.matchUpStatus).toBe(complete ? COMPLETED : IN_PROGRESS);
  expect(played.winningSide).toBe(complete ? 1 : undefined);
  expect(played.score).toEqual(outcome(complete).score);
  const final = matches.find((m: any) => m.roundNumber === 2);
  expect(final.drawPositions.filter(Boolean)).toEqual(complete ? [played.drawPositions[0]] : []);
  expect(topicsOf(notices)).toEqual(expect.arrayContaining([MODIFY_DRAW_DEFINITION, UPDATE_INCONTEXT_MATCHUP]));
  const modified = modifiedMatches(notices);
  expect(modified).toContainEqual(
    expect.objectContaining({
      matchUpId: args.matchUpId,
      matchUpStatus: played.matchUpStatus,
      score: played.score,
    }),
  );
  if (complete) expect(modified).toContainEqual(expect.objectContaining({ matchUpId: final.matchUpId }));
  expect(getCapturedClock()).toBeUndefined();
  expect(getCapturedStamps()).toBeUndefined();
  return {
    result,
    notices,
    reads,
    roots: canonicalJson({
      drawDefinition: args.drawDefinition,
      event: args.event,
      tournamentRecord: args.tournamentRecord,
    }),
    v1: observed.v1,
    plans: observed.plans,
  };
}

it.each(SCOPES)('%s: a captured result uses one instant for the write and propagation', (scope) => {
  expect(play(scope).reads).toBe(1);
});

it.each(SCOPES)('%s: an uncaptured result uses the seven direct clock reads', (scope) => {
  expect(play(scope, true, false).reads).toBe(7);
});

it('a captured partial score leaves the final empty', () => {
  expect(play('draw-only', false).reads).toBe(1);
});

function throwPrefix(throwAt: number) {
  const { args } = fixture('draw-only');
  const first = defined(defined(args.drawDefinition.structures, 'structures')[0].matchUps, 'matchUps')[0];
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => {
          payloads.forEach((payload) => notices.push(`${topic} ${canonicalJson(payload)}`));
        },
      ]),
    ),
  });
  let reads = 0;
  setClock(() => {
    if (++reads === throwAt) throw new Error('direct clock failure');
    return epoch + reads * 100;
  });

  observed.plans = [];
  let thrown: string | undefined;
  try {
    setMatchUpStatus({ ...args, outcome: outcome(true) });
  } catch (error) {
    thrown = String(error);
  }
  expect(first).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1, score: outcome(true).score });
  const buffered = getNoticeBuffer()?.map(({ topic, key }) => ({ topic, key }));
  // Observe the surviving prefix after the call has thrown, without changing the caller's clock reads.
  setClock(epoch);
  notifySubscribers();
  expect(defined(defined(args.drawDefinition.structures, 'structures')[0].matchUps, 'matchUps')[0]).toBe(first);
  expect(getCapturedClock()).toBeUndefined();
  expect(getCapturedStamps()).toBeUndefined();
  return { buffered, notices, reads, thrown, plans: observed.plans };
}

it('a direct clock failure delivers only notices buffered before the failing read', () => {
  for (let read = 1; read <= 7; read++) {
    const played = throwPrefix(read);
    expect(played.thrown).toContain('direct clock failure');
    expect(played.reads).toEqual(read);
    expect(played.plans[0]?.ops?.length).toBeGreaterThan(0);
    const topics = [
      ...(read >= 3 ? [MODIFY_DRAW_DEFINITION] : []),
      ...(read >= 4 ? [MODIFY_MATCHUP] : []),
      ...(read === 7 ? [MODIFY_MATCHUP] : []),
      UPDATE_INCONTEXT_MATCHUP,
    ];
    expect(played.buffered?.map((item) => item.topic).sort()).toEqual([...topics].sort());
    expect(topicsOf(played.notices).sort()).toEqual(topics.sort());
  }
});

it('a rejected captured boundary never enters either outcome writer', () => {
  const { args } = fixture('draw-only');
  const before = canonicalJson(args.drawDefinition);
  observed.v1 = 0;
  observed.plans = [];

  setClock(() => {
    throw new Error('boundary clock failure');
  });
  const entered = vi.fn(() => setMatchUpStatus({ ...args, outcome: outcome(true) }));
  let result: any = withCapturedClock(entered);
  expect(result.error.code).toEqual('ERR_INVALID_DATE');
  expect(entered).not.toHaveBeenCalled();
  expect(observed.v1).toEqual(0);
  expect(observed.plans).toEqual([]);
  expect(canonicalJson(args.drawDefinition)).toEqual(before);
  expect(getNoticeBuffer() ?? []).toEqual([]);
  expect(getCapturedClock()).toBeUndefined();
  expect(getCapturedStamps()).toBeUndefined();
});

function nestedWrites(omitLaterEvent = false) {
  const { args } = fixture(omitLaterEvent ? 'event-only' : 'draw-only');
  const earlierEventId = args.event?.eventId;
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => {
          payloads.forEach((payload) => notices.push(`${topic} ${canonicalJson(payload)}`));
        },
      ]),
    ),
  });
  let reads = 0;
  setClock(() => epoch + ++reads * 100);

  observed.v1 = 0;
  const results: any[] = [];
  withCapturedClock(() => {
    for (const scoreString of ['3-2', '4-2']) {
      if (omitLaterEvent && scoreString === '4-2') args.event = undefined;
      const score = generateOutcomeFromScoreString({ scoreString }).outcome.score;
      withCapturedClock(() => {
        const { stack: _stack, ...result }: any = setMatchUpStatus({
          ...args,
          outcome: { matchUpStatus: IN_PROGRESS, score },
        });
        results.push(result);
      });
    }
    // Both calls share the existing buffer: the second overwrites notices and deferred payloads from the first.
    notifySubscribers();
  });
  expect(getCapturedClock()).toBeUndefined();
  expect(getCapturedStamps()).toBeUndefined();
  expect(results.map((result) => result.success)).toEqual([true, true]);
  expect(reads).toBe(1);
  expect(observed.v1).toBe(0);
  const played = args.drawDefinition.structures[0].matchUps.find((m: any) => m.matchUpId === args.matchUpId);
  expect(played).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '4-2' } });
  expect(played.winningSide).toBeUndefined();
  expect(topicsOf(notices).sort()).toEqual([MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP].sort());
  expect(modifiedMatches(notices)[0]).toMatchObject({ matchUpId: args.matchUpId, score: played.score });
  if (omitLaterEvent) {
    expect(earlierEventId).toBeTruthy();
    expect(
      notices.filter((n) => !n.startsWith(UPDATE_INCONTEXT_MATCHUP + ' ')).map((entry) => payloadOf(entry).eventId),
    ).toEqual([earlierEventId, earlierEventId]);
  }
}

it('nested capture reuses the instant and delivers the last score once', () => nestedWrites());
it('an eventless later call retains the earlier buffered event identity', () => nestedWrites(true));

it('an uncaptured partial score uses one instant without a recording', () => {
  const captured = play('draw-only', false, true);
  const uncaptured = play('draw-only', false, false);
  expect(uncaptured.v1).toBe(0);
  expect(uncaptured.plans[0].recordedResult).toBeUndefined();
  expect(captured.reads).toBe(1);
  expect(uncaptured.reads).toBe(captured.reads);
  expect(uncaptured.result).toEqual(captured.result);
  expect(uncaptured.roots).toEqual(captured.roots);
  expect(uncaptured.notices.sort()).toEqual(captured.notices.sort());
});

it('an uncaptured provider without notice snapshots can use the native writer', () => {
  observed.noNoticeSnapshot = true;
  const captured = play('draw-only', true, true);
  const uncaptured = play('draw-only', true, false);
  expect(uncaptured.v1).toBe(0);
  expect(uncaptured.plans[0].recordedResult).toBeUndefined();
  expect(uncaptured.reads).toBe(captured.reads);
  expect(uncaptured.result).toEqual(captured.result);
  expect(uncaptured.roots).toEqual(captured.roots);
  expect(uncaptured.notices.sort()).toEqual(captured.notices.sort());
});
