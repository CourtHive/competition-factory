import { deleteNotices, setSubscriptions } from '@Global/state/globalState';

import { v1Writes } from '@Tests/testHarness/outcome/directionCounter';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { captureReturn, expectReturnParity } from './returnParity';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { expect } from 'vitest';

// constants and types

import type { AbstainReason } from '@Mutate/matchUps/outcome/types';
import type { Tournament } from '@Types/tournamentTypes';

/**
 * ONE CALL, PLAYED IN EVERY MODE FROM ONE PREPARED RECORD (the `recorded…Call` tests whose record a `Scenario` cannot
 * build: a competition policy, a tie the format permits, a schedule). `build` makes the record through the engine,
 * under v1 and a fixed clock, and returns the call's parameters; each play then starts from a copy of that record.
 */
export type RecordedCall = { prepared: Tournament; params: Record<string, unknown> };

export function prepareCall(build: () => Record<string, unknown>): RecordedCall {
  setClock('2026-10-25T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  const params = build();
  return { prepared: structuredClone(tournamentEngine.getTournament().tournamentRecord), params };
}

/** the call on a fresh copy of the prepared record, every topic subscribed and the clock fixed */
export function playCall(
  { prepared, params }: RecordedCall,
  /** hand the parameters over as they are: for those that cannot be copied (a function among them) */
  asGiven = false,
) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${canonicalJson(payload)}`)),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');

  v1Writes.count = 0;
  const { result, arrayStack } = captureReturn(
    tournamentEngine.setMatchUpStatus(asGiven ? params : structuredClone(params)),
  );

  return {
    result,
    arrayStack,
    notices,
    v1Writes: v1Writes.count,
    record: canonicalJson(tournamentEngine.getTournament().tournamentRecord),
    // the stored record object for object, the call's result among it (it can hold objects of the record)
    graph: storedGraph(result),
  };
}

const playAsGivenOrCopied = playCall;

/**
 * A CALL THE PLANNERS ABSTAIN FROM FOR `reason` IS RECORDED WHOLE. First with no recording (CONTROL, `refuse`): v2
 * leaves the call to v1's writers, which write the stored record. Then recorded: v1 is not asked to write the stored
 * record, which is left as v1's writers leave it object for object, with their notices and their result.
 */
export function expectRecordedWhole(
  call: RecordedCall,
  _reason: AbstainReason,
  recorder: { refuse: boolean },
  /** hand the parameters over as they are, in every play (`playCall`) */
  asGiven = false,
) {
  const playCall = (played: RecordedCall) => playAsGivenOrCopied(played, asGiven);
  recorder.refuse = true;
  const unrecorded = playCall(call);
  recorder.refuse = false;
  expect(unrecorded.result.success, JSON.stringify(unrecorded.result)).toEqual(true);
  expect(unrecorded.v1Writes).toBeGreaterThan(0);

  const v2 = playCall(call);
  expect(v2.v1Writes).toEqual(0);
  expectPlayedParity(v2, unrecorded);
  return unrecorded;
}

/** a return as it is compared strictly: a key holding undefined is kept, so it is told from a key that is absent */
export const strictReturn = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_key, held) => (held === undefined ? { undefined: true } : held)) ?? 'null');

const STAMPED_VERSIONS = new Set(['version', 'createdVersion', 'defaultsHash']);

/** an object graph without the versions a factory stamp carries, which move with a release and not with a write */
export function withoutStampedVersions(node: unknown): unknown {
  if (!Array.isArray(node)) return node;
  return node.map(([key, held]: [string, unknown]) => [
    key,
    key === 'factory' && Array.isArray(held)
      ? held.filter(([stamped]: [string, unknown]) => !STAMPED_VERSIONS.has(stamped))
      : withoutStampedVersions(held),
  ]);
}

/** a notice (`topic payload`) without those versions in its payload */
export function unversionedNotice(notice: string) {
  const at = notice.indexOf(' ');
  const payload = JSON.parse(notice.slice(at + 1), (key, value) => {
    if (key !== 'factory' || !value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([stamped]) => !STAMPED_VERSIONS.has(stamped)));
  });
  return `${notice.slice(0, at)} ${JSON.stringify(payload)}`;
}

/**
 * A played call as `expectPlayedParity` compares it, for a saved expectation (`savedExpectations`): the return,
 * strictly, with the stored graph object for object; the stored record; the notices. The stack's shape is not among
 * them: that parity runs one way, so the reference's is kept as a fact (`expectStackParity`).
 */
export function playedObserved(run: Pick<ReturnType<typeof playCall>, 'result' | 'graph' | 'record' | 'notices'>) {
  return {
    results: { result: strictReturn(run.result), graph: withoutStampedVersions(run.graph) },
    record: run.record,
    notices: run.notices.map(unversionedNotice),
  };
}

/** the stack parity of `expectReturnParity`, against the reference's stack shape as it was saved */
export function expectStackParity(actual: { arrayStack: boolean }, reference: { arrayStack?: boolean }) {
  if (reference.arrayStack) expect(actual.arrayStack).toBe(true);
}

export function expectPlayedParity(actual: ReturnType<typeof playCall>, v1: ReturnType<typeof playCall>) {
  expectReturnParity(actual, v1);
  expect(actual.record).toEqual(v1.record);
  expect(actual.notices).toStrictEqual(v1.notices);
  expect(actual.graph).toStrictEqual(v1.graph);
}
