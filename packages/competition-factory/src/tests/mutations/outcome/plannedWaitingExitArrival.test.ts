import { objectGraph, sortedJson, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { withoutWinnerArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { assertDirectAward } from '@Tests/testHarness/outcome/compareCrossing';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, WALKOVER, RETIRED, TO_BE_PLAYED, COMPLETED } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  SINGLE_ELIMINATION,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A winner arriving opposite a participant whose WALKOVER or DEFAULTED was recorded, awarded to the seat nobody had
 * reached: the exit waits with no winner until the arrival takes it and their position goes on (`waitingExitArrival`).
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedWaitingExitArrival.json`): the same stored record, the same return and the same notices on every
 * topic, compared as object graphs with keys sorted. The expectation was taken from the same call with the planner
 * withheld, so read off the old writer's run on a copy of the record; that reference run is played when the
 * expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`), and otherwise only for a call whose stored record is not the
 * saved one, which is then checked on its own as a direct award. The planned call makes no recording.
 *
 * Where the awarded matchUp sends its loser across a link, the old writer reserves the seat with a BYE, takes it back
 * out and places the loser there. The planned call only places the loser (FEED_IN_CHAMPIONSHIP, COMPASS). That is the
 * one declared difference: the old writer stamps and announces the matchUps and structures its BYE passed through,
 * though it leaves them as they were, and leaves `score` and `winningSide` keys holding undefined on them.
 *
 * Where the call's own loser carries an exit across their link, the planned call sends the same notices on every
 * topic with each batch in another order, which no subscriber is promised: those calls are compared by topic and value.
 *
 * An exit recorded with nobody awarded opens again when the second player arrives. Neither player advances.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    waitingExitArrival: (...args: any[]) => (planner.withheld ? undefined : actual.waitingExitArrival(...args)),
    // the admission asks both awards inside the module: withheld, it is left with the other one alone
    awardedArrival: (...args: any[]) =>
      planner.withheld ? !!actual.pendingProducedArrival(args[0], args[1]) : actual.awardedArrival(...args),
  };
});

// counts the calls read off the old writer's run on a copy
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (...args) => {
    const recording = actual.recordWholeCall(...args);
    if (recording) planner.recordings += 1;
    return recording;
  };
  return { ...actual, recordWholeCall };
});

afterEach(() => {
  planner.withheld = false;
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'waiting-exit-arrival';
const counts = { planned: 0, relayed: 0, restamped: 0 };
// beside the digests: the reference run's recordings, what it restamped, and the matchUps whose blank score it reset
const saved = savedExpectations<{ recordings?: number; restamped?: number; blanks?: string[] }>(
  'plannedWaitingExitArrival',
);

/** a copy of a value in which objects that were one object are still one object; anything not plain data is kept */
function copyGraph<T>(root: T): T {
  const copies = new Map<object, unknown>();
  const copy = (held: any): any => {
    if (!held || typeof held !== 'object') return held;
    if (copies.has(held)) return copies.get(held);
    const made: any = Array.isArray(held) ? [] : {};
    copies.set(held, made);
    for (const [key, inner] of Object.entries(held)) made[key] = copy(inner);
    return made;
  };
  return copy(root);
}

/** what a record stores under the named arrays, by id: its matchUps (a tie's own included) or its structures */
function storedBy(record: unknown, arrays: string[], id: string) {
  const found = new Map<string, any>();
  const visit = (held: unknown, key?: string) => {
    if (Array.isArray(held)) {
      if (key && arrays.includes(key)) held.forEach((entity) => found.set(entity[id], entity));
      held.forEach((inner) => visit(inner));
    } else if (held && typeof held === 'object') Object.entries(held).forEach(([name, inner]) => visit(inner, name));
  };
  visit(record);
  return found;
}
const storedMatchUps = (record: unknown) => storedBy(record, ['matchUps', 'tieMatchUps'], 'matchUpId');
const storedStructures = (record: unknown) => storedBy(record, ['structures'], 'structureId');

const unstamped = ({ updatedAt, ...entity }: any) => sortedJson(entity);

/** the entities a call left as it found them and stamped all the same */
function restampedOf(now: Map<string, any>, before: Map<string, any>) {
  const restamped = new Map<string, any>();
  for (const [id, entity] of now) {
    const was = before.get(id);
    if (was && entity.updatedAt !== was.updatedAt && unstamped(entity) === unstamped(was)) restamped.set(id, was);
  }
  return restamped;
}

const restamp = (held: any, was: any) => {
  if (was.updatedAt === undefined) delete held.updatedAt;
  else held.updatedAt = was.updatedAt;
};

/**
 * Every copy of a matchUp under a value, relieved of the keys a writer left holding undefined (the old writer leaves
 * `score` and `winningSide` so where it took a BYE back out), and a restamped one given back the stamp it had.
 */
function restoreMatchUps(held: any, restamped: Map<string, any>, before: Map<string, any>, blanks: Set<string>) {
  if (!held || typeof held !== 'object') return;
  const was = Array.isArray(held) ? undefined : before.get(held.matchUpId);
  if (was && 'matchUpStatus' in held) {
    for (const key of Object.keys(held)) if (held[key] === undefined && !(key in was)) delete held[key];
    if (blanks.has(held.matchUpId) && Object.hasOwn(held, 'score')) {
      const expected = 'abbreviatedRoundName' in held ? {} : { scoreStringSide1: '', scoreStringSide2: '' };
      expect(held.score).toStrictEqual(expected);
      delete held.score;
    }
    if (restamped.has(held.matchUpId)) restamp(held, was);
  }
  Object.values(held).forEach((inner) => restoreMatchUps(inner, restamped, before, blanks));
}

/** every copy of a restamped structure under a value, given back the stamp it had */
function restoreStructures(held: any, restamped: Map<string, any>) {
  if (!held || typeof held !== 'object') return;
  const was = Array.isArray(held) || 'matchUpId' in held ? undefined : restamped.get(held.structureId);
  if (was && 'updatedAt' in held && ('matchUps' in held || 'structures' in held)) restamp(held, was);
  Object.values(held).forEach((inner) => restoreStructures(inner, restamped));
}

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const announced: [string, any[]][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [topic, (payloads: any[]) => announced.push([topic, payloads])]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  // DECLARED DIFFERENCE: a matchUp or a structure the call leaves as it found it. The old writer stamps and announces
  // one where it places a BYE and takes it back out; the planned call does neither. Its stamp is given back and its
  // notice dropped, on a copy: neither the record nor a payload is written.
  const before = storedMatchUps(prepared);
  const restamped = restampedOf(storedMatchUps(storedRecord()), before);
  const [fixture, record, returned] = copyGraph([toBePlayed.score, storedRecord(), result]);
  // The old writer resets a newly carried walkover to a blank score. Check that exact
  // difference on copies of the reference only. The native record must omit the key.
  const blanks = new Set<string>();
  if (withheld && params.propagateExitStatus && prepared.events[0].drawDefinitions[0].drawType === COMPASS) {
    for (const [id, match] of storedMatchUps(record)) {
      const was = before.get(id);
      if (was?.matchUpStatus !== TO_BE_PLAYED || Object.hasOwn(was, 'score')) continue;
      if (match.matchUpStatus === WALKOVER && match.sideExitProvenance && match.score) blanks.add(id);
    }
  }
  restoreMatchUps(record, restamped, before, blanks);
  const structures = restampedOf(storedStructures(record), storedStructures(prepared));
  const restore = (held: unknown) => {
    restoreMatchUps(held, restamped, before, blanks);
    restoreStructures(held, structures);
  };
  restore(record);
  restore(returned);
  const unchanged = (topic: string, payload: any) =>
    (topic === topicConstants.MODIFY_MATCHUP && restamped.has(payload?.matchUp?.matchUpId)) ||
    (topic === topicConstants.MODIFY_POSITION_ASSIGNMENTS && structures.has(payload?.structureId));
  const notices = announced.flatMap(([topic, payloads]): [string, unknown, string][] => {
    const kept = copyGraph(payloads.filter((payload) => !unchanged(topic, payload)));
    restore(kept);
    // the draw's notice lists the structures the call stamped: a restamped one is not among those it changed
    for (const payload of kept)
      if (topic === topicConstants.MODIFY_DRAW_DEFINITION && Array.isArray(payload?.structureIds)) {
        payload.structureIds = payload.structureIds.filter((structureId: string) => !structures.has(structureId));
        // COMPASS can reach West and North in either order. Compare all affected
        // structures and require the representative to be one of them.
        if (payload.drawDefinition?.drawType === COMPASS && payload.structureIds.length > 1) {
          expect(payload.structureIds).toContain(payload.structureId);
          payload.structureIds.sort();
          payload.structureId = payload.structureIds[0];
        }
      }
    return kept.length ? [[topic, objectGraph(kept), sortedJson(kept)]] : [];
  });
  return {
    blanks,
    restamped: restamped.size + structures.size,
    record: sortedJson(record),
    graph: objectGraph([fixture, record, returned]),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    notices,
    result: returned,
  };
}

const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const retired = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 2-1', matchUpStatus: RETIRED, winningSide }).outcome;
const RESULTS: [string, (winningSide: number) => any][] = [
  ['a scored result', scored],
  ['a WALKOVER', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide })],
  ['a DEFAULTED', (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide })],
  ['a RETIRED', retired],
];

const feeders = () => {
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const first = matchUps.find((matchUp: any) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1);
  const pair = matchUps
    .filter((matchUp: any) => matchUp.structureId === first?.structureId && matchUp.roundNumber === 1)
    .sort((a: any, b: any) => a.roundPosition - b.roundPosition)
    .slice(0, 2);
  return { pair, nextId: pair[0].winnerMatchUpId };
};

/** a call's notices by topic and by value, whatever order each batch came in: what a subscriber is promised */
const byTopicAndValue = (notices: [string, unknown, string][]) =>
  notices.map(([topic, , json]) => [topic, (JSON.parse(json) as unknown[]).map((item) => sortedJson(item)).sort()]);

/**
 * A run as it is compared: the return with its stack shape and object graph, the stored record, the notices. An exit
 * the call's own loser carries across their link: the old writer announces the same notices, each batch in another
 * order, so those are compared by topic and value.
 */
const observed = (run: ReturnType<typeof play>, reordered: boolean) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: reordered ? byTopicAndValue(run.notices) : run.notices,
});

/**
 * A planned call whose stored record is not the saved one: the reference run is played after all, and the planned call
 * is checked against it as a direct award. A record that is the reference's own leaves the saved expectation unmet.
 */
function compareDirectAward(prepared: any, params: any, context: string, differing: string[]) {
  const read = withoutWinnerArrivals(() => play(prepared, params, true));
  const previous = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const own = play(prepared, params, false);
  expect(own.record === read.record ? differing : [], context).toEqual([]);
  expect(own.result, context).toEqual(read.result);
  expect(own.arrayStack, context).toEqual(read.arrayStack);
  expect(read.recordings, context).toBe(1);
  assertDirectAward(prepared, previous, own, context);
}

function compareCall(prepared: any, params: any, context: string, label: string, reopenId?: string, reordered = false) {
  // the reference run, played only when the expectations are saved: the planner withheld, so the call is read off the
  // old writer's run on a copy of the record
  const expected = saved.expectation(label, () => {
    const read = withoutWinnerArrivals(() => play(prepared, params, true));
    return {
      observed: observed(read, reordered),
      facts: {
        ...(read.recordings ? { recordings: read.recordings } : {}),
        ...(read.restamped ? { restamped: read.restamped } : {}),
        ...(read.blanks.size ? { blanks: [...read.blanks].sort() } : {}),
      },
    };
  });
  expect(expected, context).toBeDefined();
  const facts = expected!.facts;
  const own = play(prepared, params, false);
  if (facts.blanks?.length) {
    const actual = storedMatchUps(storedRecord());
    for (const id of facts.blanks) expect(actual.get(id), context).not.toHaveProperty('score');
  }
  // CONTROL: the planned call stamps nothing it leaves unchanged
  if (!own.recordings) expect(own.restamped, context).toEqual(0);
  counts.restamped += facts.restamped ?? 0;
  const differing = saved.differing(expected!, observed(own, reordered));
  if (!reopenId && differing.includes('record')) compareDirectAward(prepared, params, context, differing);
  else expect(differing, context).toEqual([]);
  if (reopenId) {
    expect(facts.recordings, context).toBe(1);
    expect(own.recordings, context).toBe(0);
    const matches = storedMatchUps(storedRecord());
    const reopened = matches.get(reopenId);
    expect(reopened.matchUpStatus, context).toBe(TO_BE_PLAYED);
    expect(reopened.drawPositions.filter(Boolean), context).toHaveLength(2);
    expect(reopened, context).not.toHaveProperty('winningSide');
    expect(Object.values(reopened.sideExitProvenance), context).toStrictEqual([
      { sourceMatchUpId: params.matchUpId, previousMatchUpStatus: params.outcome.matchUpStatus ?? COMPLETED },
    ]);
    expect(reopened.schedule?.scoredTime, context).toBeUndefined();
    const next = matches.get(reopened.winnerMatchUpId);
    expect(next.drawPositions?.filter(Boolean) ?? [], context).toEqual([]);
  }
  if (!facts.recordings) return;
  if (own.recordings) counts.relayed += 1;
  else counts.planned += 1;
}

/** the label a call's saved expectation is kept under */
const labelled = (drawn: string, at: number, winningSide: number, propagateExitStatus?: boolean) =>
  `${drawn} result ${at} side ${winningSide}${propagateExitStatus ? ' carried' : ''}`;

function checkUnawardedEntry(awarded: boolean, nextId: string, exit: string, beforeExit: number) {
  if (awarded) return;
  expect(planner.recordings).toBe(beforeExit);
  const waiting = storedMatchUps(storedRecord()).get(nextId);
  expect(waiting?.matchUpStatus).toBe(exit);
  expect(waiting?.winningSide).toBeUndefined();
  expect(waiting?.sideExitProvenance).toBeUndefined();
}

function compare(drawType: string, drawSize: number, awarded: boolean) {
  const draw = `${drawType} ${drawSize} ${awarded ? 'awarded' : 'nobody awarded'}`;
  for (const exit of [WALKOVER, DEFAULTED])
    for (const first of [0, 1]) {
      setClock('2026-10-25T00:00:00.000Z');
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType, drawSize, drawId }],
        nonRandom: 400102,
        setState: true,
      });
      const { pair, nextId } = feeders();
      const reached = tournamentEngine.setMatchUpStatus({
        matchUpId: pair[first].matchUpId,
        outcome: scored(1),
        drawId,
      });
      expect(reached.success).toEqual(true);
      const beforeExit = planner.recordings;
      // the side nobody has reached takes the exit: side 2 when the first feeder was played, side 1 otherwise
      const entered = tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: exit, winningSide: awarded ? 2 - first : undefined },
        propagateExitStatus: !awarded || undefined,
        matchUpId: nextId,
        drawId,
      });
      // an exit with nobody awarded is accepted only where the engine offers it
      if (!awarded && !entered.success) continue;
      expect(entered.success).toEqual(true);
      checkUnawardedEntry(awarded, nextId, exit, beforeExit);
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      for (const [at, [label, outcome]] of RESULTS.entries())
        for (const propagateExitStatus of [undefined, true])
          for (const winningSide of [1, 2]) {
            const params = {
              matchUpId: pair[1 - first].matchUpId,
              outcome: outcome(winningSide),
              propagateExitStatus,
              drawId,
            };
            const context = `${exit}, then ${label} won by side ${winningSide}, propagateExitStatus ${propagateExitStatus}`;
            const carried = !!propagateExitStatus && [WALKOVER, DEFAULTED].includes(params.outcome.matchUpStatus);
            const saving = labelled(`${draw} ${exit} first ${first}`, at, winningSide, propagateExitStatus);
            const reopenId = awarded ? undefined : nextId;
            compareCall(prepared, params, context, saving, reopenId, carried || drawType === COMPASS);
          }
    }
}

describe.each([
  [SINGLE_ELIMINATION, 8],
  [SINGLE_ELIMINATION, 16],
  [SINGLE_ELIMINATION, 32],
])('%s of %s', (drawType, drawSize) => {
  it('the waiting exit awarded to the arriving winner is planned as the recorded call writes it', () =>
    compare(drawType, drawSize, true));

  it('reopens an unawarded exit without advancing either player', () => compare(drawType, drawSize, false));
});

it.each([
  [FEED_IN_CHAMPIONSHIP, 16],
  [FEED_IN_CHAMPIONSHIP, 32],
])('%s of %s: the exit awarded and its loser sent across the link are planned', (drawType, drawSize) => {
  const before = counts.planned;
  compare(drawType, drawSize, true);
  // under propagateExitStatus the loser carries the exit across with them, written where they land
  expect(counts.planned - before).toBeGreaterThanOrEqual(48);
});

// eight structures, each call compared on a copy of the whole record: its own timeout under coverage
it.each([16, 32])(
  'COMPASS of %s, where the seat the loser crosses to has a loser link of its own, is planned as one placement',
  (drawSize) => {
    const before = counts.planned;
    compare(COMPASS, drawSize, true);
    expect(counts.planned - before).toBeGreaterThanOrEqual(24);
  },
  120_000,
);

it('FIRST_ROUND_LOSER_CONSOLATION is planned, an exit its own loser carries across the link included', () => {
  compare(FIRST_ROUND_LOSER_CONSOLATION, 16, true);
});

it('reaches the planned shape and the controls', () => {
  saved.close();
  expect(counts.planned).toBeGreaterThanOrEqual(580);
  expect(counts.relayed).toBe(0);
  // CONTROL: the declared difference is met
  expect(counts.restamped).toBeGreaterThan(48);
});
