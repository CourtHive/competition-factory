import { callAccessFor, rootCallState } from '@Tools/runtime';
import { appendNotice, UNANNOUNCED_WRITE, UNNAMED_TOURNAMENT } from './noticeIdentity';
import {
  CallListenerArgs,
  DeleteNoticeArgs,
  GetPayloadsArgs,
  HandleCaughtErrorArgs,
  ImplemtationGlobalStateTypes,
  Notice,
} from './globalState';

// constants and types
import { SUCCESS } from '@Constants/resultConstants';
import { Tournament } from '@Types/tournamentTypes';
import {
  INVALID_TOURNAMENT_RECORD,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
  NOT_FOUND,
} from '@Constants/errorConditionConstants';

const newInstanceState = (): ImplemtationGlobalStateTypes => ({
  disableNotifications: false,
  tournamentId: undefined,
  tournamentRecords: {},
  subscriptions: {},
  modified: false,
  modifiedTournamentIds: new Set(),
  modifiedTopics: new Set(),
  methods: {},
  notices: [],
});

let syncGlobalState: ImplemtationGlobalStateTypes = Object.assign(rootCallState, newInstanceState());

// Synchronous governors complete before this stack frame exits. Async previews require a request provider.
function runWithInstanceState<T>(run: () => T): T {
  const parent = syncGlobalState;
  syncGlobalState = newInstanceState();
  try {
    return run();
  } finally {
    syncGlobalState = parent;
  }
}

export const {
  getCapturedClock,
  setCapturedClock,
  getCapturedCompetitionClock,
  setCapturedCompetitionClock,
  getCapturedStamps,
  setCapturedStamps,
  getCallRandomSource,
  setCallRandomSource,
} = callAccessFor(() => syncGlobalState);

export default {
  runWithInstanceState,
  getDeliveryScope: () => syncGlobalState,
  addNotice,
  callListener,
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
  getNoticeState,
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

export function disableNotifications(): void {
  syncGlobalState.disableNotifications = true;
}

export function enableNotifications(): void {
  syncGlobalState.disableNotifications = false;
}

export function getTournamentId(): string | undefined {
  return syncGlobalState.tournamentId;
}

// a tournamentId that is not loaded finds no record; an absent one is read as a key the way it always was
export function getTournamentRecord(tournamentId?: string): Tournament | undefined {
  return syncGlobalState.tournamentRecords[String(tournamentId)];
}

export function getTournamentRecords() {
  return syncGlobalState.tournamentRecords;
}

export function setTournamentRecord(tournamentRecord?: Partial<Tournament> | null) {
  const tournamentId = tournamentRecord?.tournamentId;
  if (tournamentId) {
    syncGlobalState.tournamentRecords[tournamentId] = tournamentRecord as Tournament;
    return { success: true };
  } else {
    return { error: INVALID_TOURNAMENT_RECORD };
  }
}

export function setTournamentId(tournamentId?: string) {
  if (!tournamentId) {
    syncGlobalState.tournamentId = undefined;
    return { success: true };
  }
  if (syncGlobalState.tournamentRecords[tournamentId]) {
    syncGlobalState.tournamentId = tournamentId;
    return { success: true };
  } else {
    return { error: MISSING_TOURNAMENT_RECORD };
  }
}

export function setTournamentRecords(tournamentRecords: { [key: string]: Tournament }): void {
  syncGlobalState.tournamentRecords = tournamentRecords;
  syncGlobalState.tournamentId = activeTournamentId(syncGlobalState.tournamentId, tournamentRecords);
}

export function removeTournamentRecord(tournamentId: unknown) {
  if (typeof tournamentId !== 'string') return { error: INVALID_VALUES };
  if (!syncGlobalState.tournamentRecords[tournamentId]) return { error: NOT_FOUND };

  delete syncGlobalState.tournamentRecords[tournamentId];
  syncGlobalState.tournamentId = activeTournamentId(syncGlobalState.tournamentId, syncGlobalState.tournamentRecords);
  return { success: true };
}

export function setSubscriptions(params: any) {
  if (params.subscriptions === null || Object.keys(params.subscriptions).length === 0) {
    syncGlobalState.subscriptions = {};
    return { ...SUCCESS };
  }
  if (typeof params.subscriptions !== 'object') return { error: INVALID_VALUES };

  Object.keys(params.subscriptions).forEach((subscription) => {
    if (typeof params.subscriptions[subscription] === 'function') {
      syncGlobalState.subscriptions[subscription] = params.subscriptions[subscription];
    } else {
      delete syncGlobalState.subscriptions[subscription];
    }
  });

  return { ...SUCCESS };
}

export function setMethods(params: { [key: string]: any }) {
  if (typeof params !== 'object') return { error: INVALID_VALUES };

  Object.keys(params).forEach((methodName) => {
    if (typeof params[methodName] !== 'function') return;
    syncGlobalState.methods[methodName] = params[methodName];
  });
  return { ...SUCCESS };
}

export function cycleMutationStatus() {
  const status = syncGlobalState.modified;
  syncGlobalState.modified = false;
  return status;
}

// optional: the tournaments the call modified, cleared as they are read (see getMutationStatus)
export function cycleModifiedTournamentIds(): Set<string> {
  const tournamentIds = syncGlobalState.modifiedTournamentIds ?? new Set<string>();
  syncGlobalState.modifiedTournamentIds = new Set();
  return tournamentIds;
}

// optional: marks a write modified without announcing it (a write made with suppressNotifications), the tournament
// named, or every loaded record when none is
export function markModified(tournamentId?: string, topic?: string) {
  syncGlobalState.modified = true;
  syncGlobalState.modifiedTournamentIds ??= new Set();
  syncGlobalState.modifiedTournamentIds.add(tournamentId || UNNAMED_TOURNAMENT);
  syncGlobalState.modifiedTopics ??= new Set();
  syncGlobalState.modifiedTopics.add(topic || UNANNOUNCED_WRITE);
}

// optional: the topics of the call's modifying notices, cleared as they are read (see getMutationStatus)
export function cycleModifiedTopics(): Set<string> {
  const topics = syncGlobalState.modifiedTopics ?? new Set<string>();
  syncGlobalState.modifiedTopics = new Set();
  return topics;
}

// optional: sets the flag back to a value `cycleMutationStatus` returned (see globalState.readMutationStatus)
export function setMutationStatus(status: boolean) {
  syncGlobalState.modified = status;
}

export function addNotice(notice: Notice, isGlobalSubscription?: boolean) {
  return appendNotice(syncGlobalState, notice, isGlobalSubscription);
}

/** A snapshot boundary; callers copy the roots and this state together to retain payload aliases. */
export function getNoticeState() {
  const { disableNotifications, subscriptions, notices, modified, modifiedTournamentIds, modifiedTopics } =
    syncGlobalState;
  return { disableNotifications, subscriptions, notices, modified, modifiedTournamentIds, modifiedTopics };
}

export function getMethods() {
  return syncGlobalState.methods ?? {};
}

export function getPayloads({ topic }: GetPayloadsArgs) {
  return syncGlobalState.notices.filter((notice) => notice.topic === topic).map((notice) => notice.payload);
}

export function deleteNotices() {
  syncGlobalState.notices = [];
}

// The whole buffer, for an operation that must restore it on rollback: a refused write's notices
// must not survive it, and an enclosing operation's earlier notices must. Notices are never edited
// in place (a keyed add rebuilds the array), so a shallow copy is a faithful capture.
export function getNoticeBuffer(): Notice[] {
  return [...syncGlobalState.notices];
}

export function setNoticeBuffer(notices: Notice[]) {
  syncGlobalState.notices = [...notices];
}

export function deleteNotice({ topic, key }: DeleteNoticeArgs) {
  // Delete only notices matching the key AND (when a topic is supplied) that
  // topic. The prior form `(!topic || topic===) && key!==` deleted every notice
  // of OTHER topics whenever a topic was passed — a footgun for any caller that
  // scopes a purge by topic. No-topic behaviour (purge by key across all topics)
  // is unchanged.
  syncGlobalState.notices = syncGlobalState.notices.filter(
    (notice) => !((!topic || notice.topic === topic) && notice.key === key),
  );
}

export function getTopics(): { topics: string[] } {
  const topics: string[] = Object.keys(syncGlobalState.subscriptions);
  return { topics };
}

export function callListener({ topic, payloads }: CallListenerArgs, globalSubscriptions?: any) {
  const data = payloads ?? [];
  const method = syncGlobalState.subscriptions[topic];
  if (method && typeof method === 'function') method(data);
  const globalMethod = globalSubscriptions?.[topic];
  if (globalMethod && typeof globalMethod === 'function') globalMethod(data);
}

export function handleCaughtError({ engineName, methodName, params, err }: HandleCaughtErrorArgs) {
  let error;
  if (typeof err === 'string') {
    error = err.toUpperCase();
  } else if (err instanceof Error) {
    error = err.message;
  }

  // Engine-level error sink, like globalState's own. It must NOT route through pushGlobalLog:
  // globalLog imports getDevContext from globalState, and globalState imports THIS module, so that
  // edge closes a cycle (globalState -> syncGlobalState -> globalLog -> globalState) which rollup
  // reports on every build.
  // eslint-disable-next-line no-console
  console.log('ERROR', {
    tournamentId: getTournamentId(),
    params: JSON.stringify(params),
    engine: engineName,
    methodName,
    error,
  });

  return { error };
}

// The active id always names a loaded record: the sole loaded record, else the current id while it is still loaded,
// else undefined. A removed or replaced record never stays active.
function activeTournamentId(currentId: string | undefined, tournamentRecords: { [key: string]: unknown }) {
  const tournamentIds = Object.keys(tournamentRecords);
  if (tournamentIds.length === 1) return tournamentIds[0];
  return currentId && tournamentRecords[currentId] ? currentId : undefined;
}
