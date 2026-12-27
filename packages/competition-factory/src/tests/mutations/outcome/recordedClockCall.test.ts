import { orderedAssignments, orderedNotices } from '@Tests/testHarness/outcome/standingOutcomes';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { deleteNotices, setCapturedClock, setSubscriptions } from '@Global/state/globalState';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import * as decision from '@Mutate/matchUps/outcome/decide';

import { findTarget, R1, TOPICS, cleared, walkover, won } from '@Tests/testHarness/outcome/directionFixtures';
import { completeDrawMatchUps } from '@Assemblies/generators/simulation/completeDrawMatchUps';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { v1Writes } from '@Tests/testHarness/outcome/directionCounter';
import { objectGraph } from '@Tests/testHarness/outcome/objectGraph';
import { notifySubscribers } from '@Global/state/notifySubscribers';
import { createSeededRandom, withRandomSource } from '@Tools/prng';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { nowMs, setClock, withCapturedClock } from '@Tools/clock';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { replayedInstants } from '@Tools/replayedInstants';
import { canonicalJson } from '@Tools/canonicalJson';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';

// constants and types
import type { Step, Target } from '@Tests/testHarness/outcome/directionFixtures';
import { DOUBLE_WALKOVER, IN_PROGRESS } from '@Constants/matchUpStatusConstants';

import type { Tournament } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  AD_HOC,
  FIRST_MATCH_LOSER_CONSOLATION,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

const { DOMINANT_DUO } = tieFormatConstants;

// counts v1's matchUp writes on the stored record (`directionCounter.ts`: a write to a recorded call's copy is not one)
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { v1Writes } = await import('@Tests/testHarness/outcome/directionCounter');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      v1Writes.count += 1;
      return actual.setMatchUpState(...args);
    },
  };
});

/** Outside an engine a native write may share one instant across all of its stamps.
 * The same rule applies when the planner reads missing target IDs from the structure. */
const EPOCH = Date.parse('2026-11-17T00:00:00.000Z');
const clockResults = savedExpectations('savedClock');
afterAll(() => clockResults.close());
const FIXED = '2026-11-01T00:00:00.000Z';

type Scope = 'held' | 'draw-only' | 'no-ledger' | 'generator';
type Row = {
  drawProfile: Record<string, unknown>;
  setup?: Step[];
  step: Step;
  scope?: Scope;
  /** a TEAM draw's line-ups are generated, so its lines can be scored */
  lineUps?: boolean;
  /** the draw is stored without its optional target IDs */
  edgeless?: boolean;
};

const RR = (nth: number): Target => ({ roundNumber: 1, nth });
const SE_8 = { drawType: SINGLE_ELIMINATION, drawSize: 8 };
const partial = {
  matchUpStatus: IN_PROGRESS,
  score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] },
};

const ROWS: [string, Row][] = [
  // the planners' own `clock`: a group's tally and its result stamp the same entities, and there is no ledger
  [
    'a round robin result',
    { drawProfile: { drawType: ROUND_ROBIN, drawSize: 4 }, step: { target: RR(0), outcome: won(1) } },
  ],
  [
    'a round robin result, a captured instant with no stamp ledger',
    {
      drawProfile: { drawType: ROUND_ROBIN, drawSize: 4 },
      step: { target: RR(0), outcome: won(1) },
      scope: 'no-ledger',
    },
  ],
  [
    'an ad hoc result',
    {
      drawProfile: { drawType: AD_HOC, drawSize: 8, automated: true, roundsCount: 2 },
      step: { target: RR(0), outcome: won(1) },
    },
  ],
  // programs the ordered temporal executor does not certify
  ['a partial score', { drawProfile: SE_8, step: { target: R1(1), outcome: partial } }],
  [
    'a partial score, the draw alone',
    { drawProfile: SE_8, step: { target: R1(1), outcome: partial }, scope: 'draw-only' },
  ],
  [
    'a result cleared, its winner taken back',
    { drawProfile: SE_8, setup: [{ target: R1(1), outcome: won(1) }], step: { target: R1(1), outcome: cleared } },
  ],
  [
    'a winner changed',
    { drawProfile: SE_8, setup: [{ target: R1(1), outcome: won(1) }], step: { target: R1(1), outcome: won(2) } },
  ],
  [
    'a result on a draw stored without its edges',
    { drawProfile: SE_8, step: { target: R1(1), outcome: won(1) }, edgeless: true },
  ],
  ['a walkover', { drawProfile: SE_8, step: { target: R1(1), outcome: walkover(1) } }],
  ['a double walkover', { drawProfile: SE_8, step: { target: R1(1), outcome: { matchUpStatus: DOUBLE_WALKOVER } } }],
  [
    'a result whose loser is directed',
    {
      drawProfile: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 },
      step: { target: R1(1, 'Main'), outcome: won(1) },
    },
  ],
  [
    'a TEAM line',
    {
      drawProfile: {
        drawType: SINGLE_ELIMINATION,
        drawSize: 4,
        eventType: TEAM,
        tieFormat: resolveTieFormat(DOMINANT_DUO),
      },
      step: { target: { roundNumber: 1, roundPosition: 1, singlesLine: 0 }, outcome: won(1) },
      lineUps: true,
    },
  ],
];

function prepare({ drawProfile, setup = [], step, lineUps, edgeless }: Row) {
  setClock(FIXED);
  setSubscriptions({ subscriptions: {} });
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...drawProfile, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success, JSON.stringify(generated)).toEqual(true);
  if (lineUps)
    expect(generateAndAttachLineUps(tournamentEngine, { drawId: 'd', useDefaultEventRanking: true }).success).toEqual(
      true,
    );
  for (const { target, outcome, params } of setup) {
    const result = tournamentEngine.setMatchUpStatus({
      outcome: structuredClone(outcome),
      matchUpId: findTarget(target),
      drawId: 'd',
      ...params,
    });
    expect(result.success, JSON.stringify(result)).toEqual(true);
  }
  const matchUpId = findTarget(step.target);
  const prepared: Tournament = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  if (edgeless)
    for (const structure of prepared.events?.[0].drawDefinitions?.[0].structures ?? [])
      for (const matchUp of matchUpsOf(structure) ?? []) {
        delete matchUp.winnerMatchUpId;
        delete matchUp.loserMatchUpId;
      }
  return { prepared, matchUpId, step };
}

/**
 * the call made directly, outside every engine, on a fresh copy of the prepared record: the source advances 100 ms at
 * each read (so no two reads give one instant), and fails at read `failAt`, by throwing or with an invalid instant
 */
function direct(
  { prepared, matchUpId, step }: ReturnType<typeof prepare>,
  {
    scope = 'held',
    failAt,
    invalid,
    constant = false,
    epoch = EPOCH,
    referenceDouble = false,
    subscribed = true,
  }: {
    scope?: Scope;
    referenceDouble?: boolean;
    constant?: boolean;
    epoch?: number;
    failAt?: number;
    invalid?: boolean;
    subscribed?: boolean;
  } = {},
) {
  const roots: Tournament = structuredClone(prepared);
  const event = roots.events?.[0] as NonNullable<Tournament['events']>[number];
  const drawDefinition = event.drawDefinitions?.[0] as any;
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      (subscribed ? TOPICS : []).map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${canonicalJson(payload)}`)),
      ]),
    ),
  });
  let reads = 0;
  setClock(() => {
    reads += 1;
    if (reads === failAt && invalid) return Number.NaN;
    if (reads === failAt) throw new Error(`the source failed at read ${reads}`);
    return epoch + (constant ? 0 : reads * 100);
  });

  v1Writes.count = 0;
  let returned: any;
  let thrown: string | undefined;
  try {
    if (scope === 'no-ledger') setCapturedClock(EPOCH);
    returned = setMatchUpStatus({
      tournamentRecord: scope === 'draw-only' ? undefined : roots,
      event: scope === 'draw-only' ? undefined : event,
      outcome: structuredClone(step.outcome),
      drawDefinition,
      matchUpId,
      ...step.params,
    } as any);
  } catch (error) {
    thrown = String(error);
  } finally {
    setCapturedClock(undefined);
  }
  // The source and receiver stay unscored on both writers. Compare the entire graph.
  if (referenceDouble) {
    const matches = matchUpsOf(roots.events![0].drawDefinitions![0].structures![0])!;
    const source = matches.find((match) => match.matchUpId === matchUpId)!;
    const receiver = matches.find((match) => match.matchUpId === source.winnerMatchUpId)!;
    expect(Object.hasOwn(source, 'score')).toBe(false);
    expect(Object.hasOwn(receiver, 'score')).toBe(false);
  }
  const taken = reads;
  setClock(FIXED);
  notifySubscribers();
  const { stack: _stack, ...result } = returned ?? {};
  return {
    result,
    thrown,
    notices,
    reads: taken,
    v1Writes: v1Writes.count,
    record: canonicalJson(roots),
    // which objects are one object, the call's result among them (it can hold objects of the record)
    graph: objectGraph(withoutStamps([toBePlayed.score, roots, result])),
    roots,
  };
}

afterEach(() => {
  vi.restoreAllMocks();

  setSubscriptions({ subscriptions: {} });
  setCapturedClock(undefined);
  deleteNotices();
  setClock();
});

// Stamp coverage and the number of instants are allowed to change. Compare the
// record as an object graph so an absent score key is different from undefined.
function withoutStamps<T>(record: T): T {
  const copy = structuredClone(record);
  const seen = new WeakSet<object>();
  function visit(item: unknown) {
    if (!item || typeof item !== 'object' || seen.has(item)) return;
    seen.add(item);
    Reflect.deleteProperty(item, 'updatedAt');
    Object.values(item).forEach(visit);
  }
  visit(copy);
  return copy;
}

describe('an uncaptured clock is independent of native admission', () => {
  it.each(ROWS)('%s', (_label, row) => {
    const fixture = prepare(row);
    const scope = row.scope;
    const ordinary = row.edgeless ? prepare({ ...row, edgeless: false }) : undefined;
    const live = ordinary ? undefined : vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const referenceDouble = row.step.outcome?.matchUpStatus === DOUBLE_WALKOVER;
    const reference = direct(ordinary ?? fixture, { scope, constant: true, referenceDouble });
    live?.mockRestore();
    expect(reference.result.success).toBe(true);
    if (ordinary) expect(reference.v1Writes).toBe(0);
    else expect(reference.v1Writes).toBeGreaterThan(0);

    const record = vi.spyOn(recording, 'recordWholeCall');
    const native = direct(fixture, { scope, constant: true });
    expect(native.thrown).toBeUndefined();
    expect(native.v1Writes).toBe(0);
    expect(native.result).toEqual(reference.result);
    // Compare the intact drawing without its optional target IDs.
    const expected = withoutStamps([toBePlayed.score, reference.roots, reference.result] as const);
    if (row.edgeless) {
      for (const structure of expected[1].events![0].drawDefinitions![0].structures!) {
        for (const match of matchUpsOf(structure) ?? []) {
          delete match.winnerMatchUpId;
          delete match.loserMatchUpId;
        }
      }
    }
    expect(withoutStamps(JSON.parse(native.record))).toEqual(JSON.parse(canonicalJson(expected[1])));
    expect(native.graph).toEqual(objectGraph(expected));
    expect(record).not.toHaveBeenCalled();
    const ticking = direct(fixture, { scope });
    expect(ticking.result).toEqual(native.result);
    expect(ticking.v1Writes).toBe(0);
    if (scope === 'no-ledger') expect(ticking.reads).toBe(0);
    else if (ordinary) expect(ticking.reads).toBe(reference.reads);
    else expect(ticking.reads).toBe(1);

    const roots = orderedAssignments([toBePlayed.score, ticking.roots, ticking.result] as const);
    const observed = {
      results: { result: roots[2], graph: objectGraph(withoutStamps(roots)), reads: ticking.reads },
      record: canonicalJson(roots[1]),
      notices: orderedNotices(ticking.notices),
    };
    const saved = defined(
      clockResults.expectation(_label, () => {
        // The standing winner (including a correction) scored at the first entry's time.
        // The cleared match has no standing result at all.
        const fresh = prepare({ ...row, setup: [] });
        const base =
          row.step.outcome === cleared
            ? fresh.prepared
            : direct(fresh, {
                scope,
                constant: !!row.setup?.length,
                epoch: row.setup?.length ? Date.parse(FIXED) : EPOCH,
              }).roots;
        // Only setup used the engine, which stamped its draw at the fixed instant.
        if (row.setup?.length)
          defined(base.events?.[0].drawDefinitions?.[0]).factory = {
            timeStamp: Date.parse(FIXED),
            version: tournamentEngine.version(),
          };
        expect(withoutStamps(roots[1])).toStrictEqual(orderedAssignments(withoutStamps(base)));
        expect(record).not.toHaveBeenCalled();
        return { observed, facts: {} };
      }),
    );
    expect(clockResults.differing(saved, observed)).toEqual([]);
  });
});

it('records the same group assignment stamps with and without subscribers', () => {
  const fixture = prepare(ROWS[0][1]);
  const subscribed = direct(fixture);
  const silent = direct(fixture, { subscribed: false });
  expect(silent.result.success).toBe(true);
  expect(silent.reads).toBe(subscribed.reads);
  expect(silent.record).toBe(subscribed.record);
  expect(silent.notices).toEqual([]);
});

describe('a failed clock capture throws before a native write', () => {
  const FAILING = ROWS.filter(([label]) =>
    ['a round robin result', 'a result cleared, its winner taken back', 'a result whose loser is directed'].includes(
      label,
    ),
  );
  it.each(FAILING.flatMap(([label, row]) => [false, true].map((invalid) => [label, invalid, row] as const)))(
    '%s (an invalid instant: %s)',
    (_label, invalid, row) => {
      const fixture = prepare(row);
      const first = direct(fixture, { failAt: 1, invalid });
      expect(first.thrown).toContain('the configured clock');
      expect(first.reads).toBe(1);
      expect(first.v1Writes).toBe(0);
      expect(first.record).toEqual(canonicalJson(fixture.prepared));
      expect(first.notices).toEqual([]);
      const second = direct(fixture, { failAt: 2, invalid });
      expect(second.result.success).toBe(true);
      expect(second.reads).toBe(1);
      expect(second.v1Writes).toBe(0);
    },
  );
});

describe('the generator called as a bare function, with no engine around it', () => {
  it.each([ROUND_ROBIN, SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION])(
    '%s: every completion is v2’s, and the draw is the one v1 leaves',
    (drawType) => {
      const run = () => {
        setClock(FIXED);
        setSubscriptions({ subscriptions: {} });
        const { tournamentRecord } = mocksEngine.generateTournamentRecord({
          drawProfiles: [{ drawType, drawSize: 8, drawId: 'd' }],
          nonRandom: 1,
        });
        const drawDefinition = defined(
          defined(tournamentRecord.events, 'events')[0].drawDefinitions,
          'drawDefinitions',
        )[0];
        let reads = 0;
        setClock(() => {
          reads++;
          return EPOCH;
        });

        v1Writes.count = 0;
        // the scores it draws are the seed's, whatever ran before
        const result = withRandomSource(createSeededRandom(11), () =>
          completeDrawMatchUps({ drawDefinition, randomWinningSide: false } as any),
        );

        setClock(FIXED);
        expect(result.success, JSON.stringify(result)).toEqual(true);
        return {
          reads,
          v1Writes: v1Writes.count,
          draw: canonicalJson(drawDefinition),
          graph: objectGraph(withoutStamps(drawDefinition)),
        };
      };
      const live = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
      const v1 = run();
      live.mockRestore();
      expect(v1.reads).toBeGreaterThan(0);
      const compared = run();

      expect(compared.v1Writes).toEqual(0);
      expect(withoutStamps(JSON.parse(compared.draw))).toEqual(withoutStamps(JSON.parse(v1.draw)));
      expect(compared.graph).toEqual(v1.graph);
      const observed = {
        record: compared.draw,
        results: { reads: compared.reads, graph: compared.graph },
        notices: [],
      };
      const saved = defined(
        clockResults.expectation('completion ' + drawType, () => {
          // Only completions, no withdrawals. Rebuild from an empty draw and the fixed seed.
          const fresh = run();
          expect(fresh.v1Writes).toBe(0);
          expect(fresh.graph).toStrictEqual(compared.graph);
          return { observed, facts: {} };
        }),
      );
      expect(clockResults.differing(saved, observed)).toEqual([]);
    },
  );
});

describe('replayedInstants: one call’s clock readings, read once and replayed to every run', () => {
  const ticking = () => {
    let reads = 0;
    setClock(() => EPOCH + ++reads);
    return () => reads;
  };

  it('hands a later run the readings an earlier one took, and reads the source only past their end', () => {
    const reads = ticking();
    const instants = replayedInstants();
    expect(instants.record(() => [nowMs(), nowMs()])).toEqual([EPOCH + 1, EPOCH + 2]);
    expect(instants.exact()).toEqual(false);
    expect(instants.replay(() => [nowMs(), nowMs()])).toEqual([EPOCH + 1, EPOCH + 2]);
    expect(reads()).toEqual(2);
    expect(instants.exact()).toEqual(true);
    // a longer run reads on, a shorter one leaves readings unread: neither is exact
    expect(instants.replay(() => [nowMs(), nowMs(), nowMs()])).toEqual([EPOCH + 1, EPOCH + 2, EPOCH + 3]);
    expect(reads()).toEqual(3);
    expect(instants.exact()).toEqual(false);
    expect(instants.replay(() => nowMs())).toEqual(EPOCH + 1);
    expect(instants.exact()).toEqual(false);
    // outside a run the source is read as ever
    expect(nowMs()).toEqual(EPOCH + 4);
  });

  it('with no recorded run, a replay reads the source as it always did', () => {
    const reads = ticking();
    const instants = replayedInstants();
    expect(instants.replay(() => nowMs())).toEqual(EPOCH + 1);
    expect(instants.replay(() => nowMs())).toEqual(EPOCH + 2);
    expect(reads()).toEqual(2);
  });

  it('refuses again, at the same read, a reading the source refused', () => {
    let reads = 0;
    setClock(() => {
      if (++reads === 2) throw new Error('no time');
      return EPOCH + reads;
    });
    const instants = replayedInstants();
    const run = () => {
      const first = nowMs();
      try {
        nowMs();
      } catch (error) {
        return [first, String(error)];
      }
      return [first];
    };
    const recorded = instants.record(run);
    expect(recorded).toEqual([EPOCH + 1, 'Error: the configured clock threw: no time']);
    expect(instants.replay(run)).toEqual(recorded);
    expect(reads).toEqual(2);
  });

  it('keeps nothing inside a captured instant, and keeps the read that captures one', () => {
    const reads = ticking();
    const captured = replayedInstants();
    withCapturedClock(() => {
      expect(captured.record(() => nowMs())).toEqual(EPOCH + 1);
      expect(captured.replay(() => nowMs())).toEqual(EPOCH + 1);
    });
    expect(reads()).toEqual(1);
    expect(captured.exact()).toEqual(true);
    const capturing = replayedInstants();
    expect(capturing.record(() => withCapturedClock((instant) => [instant, nowMs()]))).toEqual([EPOCH + 2, EPOCH + 2]);
    expect(capturing.replay(() => withCapturedClock((instant) => [instant, nowMs()]))).toEqual([EPOCH + 2, EPOCH + 2]);
    expect(reads()).toEqual(2);
  });

  it('nests: an inner call’s readings are the outer run’s, in its order', () => {
    const reads = ticking();
    const outer = replayedInstants();
    const call = () => {
      const inner = replayedInstants();
      const first = nowMs();
      const copied = inner.record(() => nowMs());
      return [first, copied, inner.replay(() => nowMs()), nowMs()];
    };
    const recorded = outer.record(call);
    expect(recorded).toEqual([EPOCH + 1, EPOCH + 2, EPOCH + 2, EPOCH + 3]);
    expect(outer.replay(call)).toEqual(recorded);
    expect(reads()).toEqual(3);
  });
});
