import { getRecordLinkedTournamentIds } from '@Acquire/getRecordLinkedTournamentIds';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import {
  getTournamentId,
  getTournamentRecords,
  setTournamentRecords,
  setTournamentRecord as globalSetTournamentRecord,
  getTournamentRecord,
  setTournamentId,
} from '@Global/state/globalState';

// constants and types
import { INVALID_OBJECT, INVALID_RECORDS, INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { ResultType, TournamentRecords } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';

type GetStateArgs = {
  convertExtensions?: boolean;
  removeExtensions?: boolean;
};
export function getState({ convertExtensions, removeExtensions }: GetStateArgs) {
  const tournamentRecords = getTournamentRecords();
  const tournamentId = getTournamentId();
  return {
    tournamentId,
    tournamentRecords: makeDeepCopy(tournamentRecords, convertExtensions, false, removeExtensions),
  };
}

type GetTournamentArgs = {
  convertExtensions?: boolean;
  removeExtensions?: boolean;
  tournamentId: string | undefined;
};

export function getTournament(params?: GetTournamentArgs) {
  const { convertExtensions = false, removeExtensions = false } = params ?? {};
  const tournamentId = params?.tournamentId ?? getTournamentId();
  if (typeof tournamentId !== 'string') return {};
  const tournamentRecord = getTournamentRecord(tournamentId);
  return {
    tournamentRecord: makeDeepCopy(tournamentRecord, convertExtensions, false, removeExtensions),
  };
}

export function removeUnlinkedTournamentRecords(): void {
  const tournamentRecords = getTournamentRecords();

  // CODES: collect linked ids across every record in state (mode-agnostic).
  // The previous `findExtension({discover:true})` pulled the first matching
  // extension only — sufficient because `linkTournaments` writes the same
  // value into every record. The shadow-write equivalent walks each record.
  const tournamentIds = new Set<string>();
  for (const record of Object.values(tournamentRecords)) {
    for (const id of getRecordLinkedTournamentIds(record)) tournamentIds.add(id);
  }

  Object.keys(tournamentRecords).forEach((tournamentId) => {
    if (!tournamentIds.has(tournamentId)) delete tournamentRecords[tournamentId];
  });

  return setTournamentRecords(tournamentRecords);
}

export function setTournamentRecord(record: unknown, deepCopyOption = true): ResultType {
  if (typeof record !== 'object' || Array.isArray(record)) return { error: INVALID_OBJECT };

  if (!record || !('tournamentId' in record) || !record.tournamentId) return { error: INVALID_VALUES };

  // an object carrying a tournamentId is installed as a tournament record; nothing further is checked here
  const tournamentRecord = record as Tournament;
  return globalSetTournamentRecord(deepCopyOption ? makeDeepCopy(tournamentRecord) : tournamentRecord);
}

export function setState(records: unknown, deepCopyOption = true) {
  if (!records || typeof records !== 'object') return { error: INVALID_OBJECT };
  // a list of records, one record, or a map of records keyed by tournamentId: each shape is checked below
  const submitted = records as Tournament | Tournament[] | TournamentRecords;

  // validate BEFORE touching the selection: a refused install must leave the active tournament as it was
  let keyedRecords: TournamentRecords;
  if (Array.isArray(submitted)) {
    const validRecordsArray = submitted.filter((record) => record?.tournamentId).length === submitted.length;

    if (!validRecordsArray) return { error: INVALID_RECORDS };

    // one tournament listed twice would keep only its last record: the array is refused
    if (new Set(submitted.map((record) => record.tournamentId)).size !== submitted.length)
      return { error: INVALID_RECORDS };
    keyedRecords = Object.assign({}, ...submitted.map((record) => ({ [record.tournamentId]: record })));
  } else if (submitted.tournamentId) {
    // a single record is told from a map of records by its own tournamentId
    const record = submitted as Tournament;
    keyedRecords = { [record.tournamentId]: record };
  } else {
    // neither a list nor a single record: a map of records keyed by tournamentId
    const recordsMap = submitted as TournamentRecords;
    const validRecordsObject = Object.keys(recordsMap).every(
      (tournamentId) => recordsMap[tournamentId]?.tournamentId === tournamentId,
    );
    if (!validRecordsObject) return { error: INVALID_RECORDS };
    keyedRecords = recordsMap;
  }

  setTournamentId();
  return setTournamentRecords(deepCopyOption ? makeDeepCopy(keyedRecords) : keyedRecords);
}
