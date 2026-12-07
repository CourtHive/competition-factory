import type { DeleteNoticeArgs } from '@Global/state/globalState';
import type { TournamentRecords } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  modifiedTournamentId,
  noticeModifies,
  preserveNoticeIdentity,
  UNANNOUNCED_WRITE,
  UNNAMED_TOURNAMENT,
} from '@Global/state/noticeIdentity';
import {
  CallListenerArgs,
  GetPayloadsArgs,
  HandleCaughtErrorArgs,
  ImplemtationGlobalStateTypes,
  Notice,
} from '@Global/state/globalState';

// constants
import {
  INVALID_TOURNAMENT_RECORD,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
  NOT_FOUND,
} from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * Per-async-context "global" state, so concurrent requests each mutate their own
 * factory engine state instead of sharing one.
 *
 * DECISION: AsyncLocalStorage, not `createHook` + `executionAsyncId()` + Map.
 * WHY: the previous implementation keyed state by `executionAsyncId()` and relied on an
 * `init` hook copying the parent's entry to each new async resource. That propagation is
 * call-shape dependent — reproducible plain-Node harnesses using identical await shapes
 * disagree: one isolates cleanly, another loses state after `await null` AND lets a second
 * context read the first's state. A per-request boundary that holds in one call shape and
 * silently leaks in another is the worst failure mode, because it passes tests and leaks in
 * production. AsyncLocalStorage propagates deterministically across every await shape.
 * See competition-factory#4564.
 */

const asyncLocalStorage = new AsyncLocalStorage<ImplemtationGlobalStateTypes>();

function newInstanceState(): ImplemtationGlobalStateTypes {
  return {
    disableNotifications: false,
    tournamentId: undefined,
    tournamentRecords: {},
    subscriptions: {},
    modified: false,
    modifiedTournamentIds: new Set(),
    modifiedTopics: new Set(),
    notices: [],
    methods: {},
  };
}

/**
 * Run `fn` with a fresh instance state bound to it and every async context it spawns.
 * PREFERRED entry point: the store is scoped to the callback, so it cannot outlive the
 * request or bleed into a sibling. Wrap each request/mutation in this.
 */
function runWithInstanceState<T>(fn: () => T): T {
  return asyncLocalStorage.run(newInstanceState(), fn);
}

/**
 * Bind a fresh instance state to the CURRENT execution context and its descendants.
 * Back-compat shim for callers that seed and then continue inline rather than inside a
 * callback. Prefer `runWithInstanceState` — `enterWith` has no scope end, so the store
 * persists for the remainder of the surrounding context.
 */
function createInstanceState() {
  asyncLocalStorage.enterWith(newInstanceState());
}

/**
 * DECISION: lazily bind a NEW state to the current async context; never share, never throw.
 * WHY: two alternatives were tried and rejected.
 *   - Falling back to one shared default is fail-open — it IS the defect this replaces (a single
 *     process-wide state) and it is invisible.
 *   - Throwing assumes every entry point is statically enumerable. It is not. An earlier revision
 *     of this file threw, and wiring it into competition-factory-server produced 56 failures
 *     across 15 suites: `governors.mocksGovernor.generateTournamentRecord()` dispatches notices,
 *     so a DIRECT governor call touches instance state without going near an engine. Governors are
 *     not uniformly pure. A strict throw trades a silent correctness bug for a loud outage on a
 *     call graph that cannot be fully swept.
 * Lazy creation binds via `enterWith`, so the new state covers the current context AND its
 * descendants — `setState` → `await` → `getState` stays coherent — while remaining separate from
 * other context subtrees. The warning keeps it fail-soft rather than silent (A2).
 *
 * ⚠️ LIMIT: this is a safety net, NOT isolation. Unwrapped siblings launched from a COMMON parent
 * context still share, because the first access binds a store to that shared parent which the
 * sibling then inherits. Wrap every entry point in `runWithInstanceState` — do not rely on the net.
 * See competition-factory#4564.
 */
let implicitContextCount = 0;

function getInstanceState(): ImplemtationGlobalStateTypes {
  const instanceState = asyncLocalStorage.getStore();
  if (instanceState) return instanceState;

  implicitContextCount += 1;
  if (implicitContextCount === 1 || implicitContextCount % 100 === 0) {
    console.warn(
      `[asyncGlobalState] engine state accessed outside runWithInstanceState() ` +
        `(${implicitContextCount} so far) — an implicit per-context state was created. ` +
        `Wrap the entry point in runWithInstanceState() so the store is scoped to the request.`,
    );
  }

  const created = newInstanceState();
  asyncLocalStorage.enterWith(created);
  return created;
}

/** Diagnostic: how many times state was created implicitly rather than via runWithInstanceState. */
function implicitContextCreations(): number {
  return implicitContextCount;
}

export default {
  addNotice,
  callListener,
  createInstanceState,
  runWithInstanceState,
  implicitContextCreations,
  cycleMutationStatus,
  cycleModifiedTournamentIds,
  cycleModifiedTopics,
  markModified,
  getCapturedClock,
  setCapturedClock,
  getCapturedCompetitionClock,
  setCapturedCompetitionClock,
  getCapturedStamps,
  setCapturedStamps,
  getCallRandomSource,
  setCallRandomSource,
  deleteNotice,
  deleteNotices,
  disableNotifications,
  enableNotifications,
  getMethods,
  getNoticeBuffer,
  getDeliveryScope: getInstanceState,
  notificationsDisabled: () => getInstanceState().disableNotifications,
  getPayloads,
  getTopics,
  getTournamentId,
  getTournamentRecord,
  getTournamentRecords,
  removeTournamentRecord,
  setMethods,
  setNoticeBuffer,
  setMutationStatus,
  setSubscriptions,
  setTournamentId,
  setTournamentRecord,
  setTournamentRecords,
  handleCaughtError,
};

// Per request, like every other field of the instance state: two overlapping requests capture
// their own instants. The read does not create a store, so it cannot trigger the implicit-state net.
export function getCapturedClock(): number | undefined {
  return asyncLocalStorage.getStore()?.capturedClock;
}

export function setCapturedClock(timeStamp?: number) {
  getInstanceState().capturedClock = timeStamp;
}

export function getCapturedCompetitionClock(): number | undefined {
  return asyncLocalStorage.getStore()?.capturedCompetitionClock;
}

export function setCapturedCompetitionClock(timeStamp?: number) {
  getInstanceState().capturedCompetitionClock = timeStamp;
}

// Per request, like the captured clock: one request's stamps must not mark another's entities as stamped.
export function getCapturedStamps(): WeakSet<object> | undefined {
  return asyncLocalStorage.getStore()?.capturedStamps;
}

export function setCapturedStamps(stamps?: WeakSet<object>) {
  getInstanceState().capturedStamps = stamps;
}

// Per request, like the captured clock: a seeded call's stream must not reach a request overlapping it.
export function getCallRandomSource(): (() => number) | undefined {
  return asyncLocalStorage.getStore()?.callRandomSource;
}

export function setCallRandomSource(source?: () => number) {
  getInstanceState().callRandomSource = source;
}

export function disableNotifications() {
  const instanceState = getInstanceState();
  instanceState.disableNotifications = true;
}

export function enableNotifications() {
  const instanceState = getInstanceState();
  instanceState.disableNotifications = false;
}

export function getTournamentId() {
  const instanceState = getInstanceState();
  return instanceState.tournamentId;
}

export function getTournamentRecord(tournamentId: string) {
  const instanceState = getInstanceState();
  return instanceState.tournamentRecords[tournamentId];
}

export function getTournamentRecords() {
  const instanceState = getInstanceState();
  return instanceState.tournamentRecords;
}

export function setTournamentRecord(tournamentRecord: Tournament) {
  const tournamentId = tournamentRecord?.tournamentId;
  // refused like the sync provider: without an ID the record would be stored under the key "undefined"
  if (!tournamentId) return { error: INVALID_TOURNAMENT_RECORD };
  const instanceState = getInstanceState();
  instanceState.tournamentRecords[tournamentId] = tournamentRecord;
  return { ...SUCCESS };
}

export function setTournamentId(tournamentId?: string) {
  const instanceState = getInstanceState();
  if (!tournamentId) {
    instanceState.tournamentId = undefined;
    return { ...SUCCESS };
  }
  if (instanceState.tournamentRecords[tournamentId]) {
    instanceState.tournamentId = tournamentId;
    return { ...SUCCESS };
  } else {
    return { error: MISSING_TOURNAMENT_RECORD };
  }
}

export function setTournamentRecords(tournamentRecords: TournamentRecords) {
  const instanceState = getInstanceState();
  instanceState.tournamentRecords = tournamentRecords;
  instanceState.tournamentId = activeTournamentId(instanceState.tournamentId, tournamentRecords);
}

export function removeTournamentRecord(tournamentId: unknown) {
  const instanceState = getInstanceState();
  if (typeof tournamentId !== 'string') return { error: INVALID_VALUES };
  if (!instanceState.tournamentRecords[tournamentId]) return { error: NOT_FOUND };

  delete instanceState.tournamentRecords[tournamentId];
  instanceState.tournamentId = activeTournamentId(instanceState.tournamentId, instanceState.tournamentRecords);
  return { ...SUCCESS };
}

// as the sync provider: an empty (or null) subscription map clears every listener
function setSubscriptions(params: { subscriptions: Record<string, unknown> | null }) {
  const instanceState = getInstanceState();
  if (params?.subscriptions === null || (params?.subscriptions && !Object.keys(params.subscriptions).length)) {
    instanceState.subscriptions = {};
    return { ...SUCCESS };
  }
  const subscriptions = params?.subscriptions;
  if (typeof subscriptions !== 'object' || !subscriptions) return { error: INVALID_VALUES };

  Object.keys(subscriptions).forEach((subscription) => {
    if (typeof subscriptions[subscription] === 'function') {
      instanceState.subscriptions[subscription] = subscriptions[subscription];
    } else {
      delete instanceState.subscriptions[subscription];
    }
  });
  return { ...SUCCESS };
}

function setMethods(params: Record<string, unknown>) {
  if (typeof params !== 'object') return { error: INVALID_VALUES };
  const instanceState = getInstanceState();

  Object.keys(params).forEach((methodName) => {
    if (typeof params[methodName] !== 'function') return;
    instanceState.methods[methodName] = params[methodName];
  });
  return { ...SUCCESS };
}

function cycleMutationStatus() {
  const instanceState = getInstanceState();
  const status = instanceState.modified;
  instanceState.modified = false;
  return status;
}

// optional: the tournaments the call modified, cleared as they are read (see getMutationStatus)
function cycleModifiedTournamentIds(): Set<string> {
  const instanceState = getInstanceState();
  const tournamentIds = instanceState.modifiedTournamentIds ?? new Set<string>();
  instanceState.modifiedTournamentIds = new Set();
  return tournamentIds;
}

// optional: marks a write modified without announcing it, the tournament named, or every loaded record when none is
function markModified(tournamentId?: string, topic?: string) {
  const instanceState = getInstanceState();
  instanceState.modified = true;
  instanceState.modifiedTournamentIds ??= new Set();
  instanceState.modifiedTournamentIds.add(tournamentId || UNNAMED_TOURNAMENT);
  instanceState.modifiedTopics ??= new Set();
  instanceState.modifiedTopics.add(topic || UNANNOUNCED_WRITE);
}

// optional: the topics of the call's modifying notices, cleared as they are read (see getMutationStatus)
function cycleModifiedTopics(): Set<string> {
  const instanceState = getInstanceState();
  const topics = instanceState.modifiedTopics ?? new Set<string>();
  instanceState.modifiedTopics = new Set();
  return topics;
}

// optional: sets the flag back to a value `cycleMutationStatus` returned (see globalState.readMutationStatus)
function setMutationStatus(status: boolean) {
  getInstanceState().modified = status;
}

function addNotice({ topic, payload, key }: Notice, isGlobalSubscription?: boolean) {
  if (typeof topic !== 'string' || typeof payload !== 'object') return;
  const instanceState = getInstanceState();
  // if there is a notice then the state has been modified, regardless of whether there is a subscription: the
  // tournament it names (every loaded record when it names none), unless it only reports
  if (!instanceState.disableNotifications && noticeModifies(topic)) markModified(modifiedTournamentId(payload), topic);
  if (instanceState.disableNotifications || (!instanceState.subscriptions[topic] && !isGlobalSubscription)) return;

  let outgoing = payload;

  if (key) {
    const retained: any[] = [];
    for (const notice of instanceState.notices) {
      if (notice.topic === topic && notice.key === key) {
        // Superseded — but its identity is still true of this key, so do not discard it. A later
        // emission often knows LESS; replacing wholesale used to deliver the only unroutable notice
        // in a batch. Shared helper, never a local copy: this file is the reference an async provider
        // gets copied FROM, so a divergent copy here propagates to every implementation derived from it.
        outgoing = preserveNoticeIdentity(outgoing, notice.payload);
      } else {
        retained.push(notice);
      }
    }
    instanceState.notices = retained;
  }
  // NOTE: when backend does not recognize undefined for updates
  // params = undefinedToNull(params) // => see object.js utils

  instanceState.notices.push({ topic, payload: outgoing, key });

  return { ...SUCCESS };
}

function getMethods() {
  const instanceState = getInstanceState();
  return instanceState.methods ?? {};
}

function getPayloads({ topic }: GetPayloadsArgs) {
  const instanceState = getInstanceState();
  return instanceState.notices.filter((notice) => notice.topic === topic).map((notice) => notice.payload);
}

function deleteNotices() {
  const instanceState = getInstanceState();
  instanceState.notices = [];
}

// Optional provider methods: a rollback restores the buffer it found instead of deleting every
// notice. Without them the engine falls back to deleteNotices (see globalState.setNoticeBuffer).
function getNoticeBuffer() {
  return [...getInstanceState().notices];
}

function setNoticeBuffer(notices: Notice[]) {
  getInstanceState().notices = [...notices];
}

function deleteNotice({ key, topic }: DeleteNoticeArgs) {
  const instanceState = getInstanceState();
  // Delete only notices matching the key AND (when a topic is supplied) that
  // topic. The prior form `(!topic || topic===) && key!==` deleted every notice
  // of OTHER topics whenever a topic was passed. No-topic behaviour (purge by
  // key across all topics) is unchanged. Mirrors syncGlobalState.deleteNotice.
  instanceState.notices = instanceState.notices.filter(
    (notice) => !((!topic || notice.topic === topic) && notice.key === key),
  );
}

function getTopics() {
  const instanceState = getInstanceState();
  const topics = Object.keys(instanceState.subscriptions);
  return { topics };
}

async function callListener({ topic, payloads }: CallListenerArgs, globalSubscriptions?: any) {
  const data = payloads ?? [];
  const instanceState = getInstanceState();
  const method = instanceState.subscriptions[topic];
  if (method && typeof method === 'function') await method(data);
  const globalMethod = globalSubscriptions?.[topic];
  if (globalMethod && typeof globalMethod === 'function') await globalMethod(data);
}

export function handleCaughtError({ engineName, methodName, params, err }: HandleCaughtErrorArgs) {
  let error;
  if (typeof err === 'string') {
    error = err.toUpperCase();
  } else if (err instanceof Error) {
    error = err.message;
  }

  console.log('ERROR', {
    tournamentId: getTournamentId(),
    params: JSON.stringify(params),
    engine: engineName,
    methodName,
    error,
  });

  // the envelope, as the sync provider returns it: a handler that returns nothing turns a throw into `{}`
  return { error };
}

// The active id always names a loaded record: the sole loaded record, else the current id while it is still loaded,
// else undefined. A removed or replaced record never stays active.
function activeTournamentId(currentId: string | undefined, tournamentRecords: { [key: string]: unknown }) {
  const tournamentIds = Object.keys(tournamentRecords);
  if (tournamentIds.length === 1) return tournamentIds[0];
  return currentId && tournamentRecords[currentId] ? currentId : undefined;
}
