import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { createSeededRandom } from '@Tools/prng';
import { snapshot, drawId, stored } from '@Tests/mutations/outcome/clearRecord';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { objectGraph, storedRecord } from './objectGraph';
import { assertResultNotices } from './assertResultNotices';
import { playedObserved } from './recordedCallHarness';
import { SAVING, savedExpectations } from './savedExpectations';
import { TOPICS } from './directionFixtures';
import { captureReturn } from './returnParity';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterAll, afterEach, expect, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { TEAM } from '@Constants/matchUpTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUp } from '@Types/tournamentTypes';

// A player's collection assignments have no sequence. Sort a single clone of the
// whole graph so repeated references still point at the same objects. Keep every
// other array in order, including sides, line-ups, sets and events.
export function orderedAssignments<T>(value: T): T {
  const copy = structuredClone(value);
  const seen = new Set<object>();
  function visit(item: unknown) {
    if (!item || typeof item !== 'object' || seen.has(item)) return;
    seen.add(item);
    if ('collectionAssignments' in item && Array.isArray(item.collectionAssignments)) {
      item.collectionAssignments.sort(
        (a, b) => a.collectionId.localeCompare(b.collectionId) || a.collectionPosition - b.collectionPosition,
      );
    }
    for (const child of Object.values(item)) visit(child);
  }
  visit(copy);
  return copy;
}

export function orderedNotices(notices: string[]) {
  return notices.map((notice) => {
    const split = notice.indexOf(' ') + 1;
    return notice.slice(0, split) + canonicalJson(orderedAssignments(JSON.parse(notice.slice(split))));
  });
}

type Options = {
  profile?: Record<string, unknown>;
  seed?: number;
  policyDefinitions?: Record<string, unknown>;
  lineUps?: boolean;
  setup?: () => void;
};
type Action = {
  target: () => MatchUp;
  outcome: object;
  params?: Record<string, unknown>;
  time?: string;
  before?: () => void;
  unchanged?: boolean;
};
const instant = '2026-09-12T11:00:00.000Z';

export function match(roundNumber: number, roundPosition = 1, name?: string) {
  return () => {
    const matches: HydratedMatchUp[] = engine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const selected = defined(
      matches.find(
        (m) =>
          !m.matchUpTieId &&
          m.roundNumber === roundNumber &&
          (m.roundPosition ?? 1) === roundPosition &&
          (!name || m.structureName === name || m.stage === name),
      ),
      [name, roundNumber, roundPosition].join('/'),
    );
    return stored(selected.matchUpId);
  };
}

export function entry(target: Action['target'], outcome: object, params?: Action['params'], time?: string): Action {
  return { target, outcome, params, time };
}

function start({ profile, seed, policyDefinitions, lineUps, setup }: Options) {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock('2026-09-12T09:00:00.000Z');
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, ...structuredClone(profile), drawId }],
    policyDefinitions: structuredClone(policyDefinitions),
    nonRandom: seed ?? 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
  if (lineUps) {
    expect(profile?.eventType).toBe(TEAM);
    expect(
      generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId, eventId: generated.eventIds[0] })
        .success,
    ).toBe(true);
  }
  setup?.();
}

function enter({ target, outcome, params, time }: Action) {
  setClock(time ?? instant);
  const matchUpId = target().matchUpId;
  return engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome), ...structuredClone(params) });
}

function play(options: Options, entries: Action[]) {
  // Placement can pick from several open qualifier positions.
  const rng = vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(options.seed ?? 1));
  try {
    start(options);
    for (const action of entries) {
      action.before?.();
      const result = enter(action);
      expect(result.success, JSON.stringify(result.error)).toBe(true);
    }
  } finally {
    rng.mockRestore();
  }
}

/**
 * The two sequences have different jobs. Only the history includes the result being
 * withdrawn or corrected. The new draw gets the surviving results directly. Never
 * compare their notices: the changes announced by the two calls need not be alike.
 */
export function standingOutcomes(name: string) {
  const file = savedExpectations<{ arrayStack: boolean }>(name);
  afterAll(() => file.close());
  afterEach(() => {
    setSubscriptions({ subscriptions: {} });
    engine.reset();
    setClock();
  });

  return function check(
    label: string,
    options: Options,
    history: Action[],
    change: Action,
    standing: Action[],
    error?: object,
  ) {
    if (SAVING) play(options, standing);
    const expected = SAVING && snapshot().record;
    play(options, history);
    change.before?.();
    const before = structuredClone(storedRecord());
    const notices: string[] = [];
    deleteNotices();
    setSubscriptions({
      subscriptions: Object.fromEntries(
        TOPICS.map((topic) => [
          topic,
          (items: unknown[]) => items.forEach((item) => notices.push(topic + ' ' + canonicalJson(item))),
        ]),
      ),
    });
    const { result, arrayStack } = captureReturn(enter(change));
    setSubscriptions({ subscriptions: {} });
    if (error) {
      expect(result.error).toStrictEqual(error);
    } else {
      expect(result.success, JSON.stringify(result.error)).toBe(true);
    }
    if (error || change.unchanged) {
      expect(storedRecord()).toStrictEqual(before);
      expect(notices).toEqual([]);
    }
    const record = canonicalJson(storedRecord());
    assertResultNotices({ recordBefore: canonicalJson(before), record, notices });
    const roots = orderedAssignments([toBePlayed.score, storedRecord(), result] as const);
    const observed = playedObserved({
      result: roots[2],
      record: canonicalJson(roots[1]),
      notices: orderedNotices(notices),
      graph: objectGraph(roots),
    });
    const saved = defined(
      file.expectation(label, () => {
        const actual = snapshot().record;
        // The last write stamps the draw even if the last standing result went away.
        if (!expected) throw new Error('Missing fresh draw');
        const fresh = defined(expected.events?.[0].drawDefinitions?.[0]);
        const factory = { version: engine.version(), timeStamp: Date.parse(change.time ?? instant) };
        if (!error && !change.unchanged) fresh.factory = { ...fresh.factory, ...factory };
        expect(orderedAssignments(actual), label).toStrictEqual(orderedAssignments(expected));
        return { observed, facts: { arrayStack } };
      }),
    );
    expect(file.differing(saved, observed), label).toEqual([]);
    expect(arrayStack).toBe(saved.facts.arrayStack);
    return { result, notices };
  };
}
