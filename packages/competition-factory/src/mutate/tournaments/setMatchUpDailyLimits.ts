import { groupLeafFingerprint, modifyTournamentDetailNotice } from './tournamentDetailNotice';
import { setGroupLeafOrExtension } from '@Mutate/extensions/setGroupLeafOrExtension';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { INVALID_OBJECT, INVALID_VALUES, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { TournamentRecords, ResultType } from '@Types/factoryTypes';
import { SCHEDULE_LIMITS } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { Tournament } from '@Types/tournamentTypes';
import type { DailyLimits } from '@Types/dailyLimitTypes';

type SetMatchUpDailyLimitsArgs = {
  tournamentRecords?: TournamentRecords;
  tournamentRecord?: Tournament;
  tournamentId: string;
  dailyLimits: DailyLimits;
};
export function setMatchUpDailyLimits(params: SetMatchUpDailyLimitsArgs): ResultType {
  const { tournamentRecord, tournamentId, dailyLimits } = params;

  const tournamentRecords =
    params.tournamentRecords ??
    (tournamentRecord && {
      [tournamentRecord.tournamentId]: tournamentRecord,
    }) ??
    {};

  if (typeof tournamentRecords !== 'object' || !Object.keys(tournamentRecords).length)
    return { error: MISSING_TOURNAMENT_RECORDS };
  if (typeof dailyLimits !== 'object') return { error: INVALID_OBJECT };

  const tournamentIds = Object.keys(tournamentRecords).filter(
    (currentTournamentId) => !tournamentId || tournamentId === currentTournamentId,
  );

  if (tournamentId && !tournamentIds.includes(tournamentId)) return { error: INVALID_VALUES };

  for (const currentTournamentId of tournamentIds) {
    const tournamentRecord = tournamentRecords[currentTournamentId];
    const surface = { element: tournamentRecord, groupAttribute: 'scheduling', leafAttribute: 'dailyLimits' };
    const before = groupLeafFingerprint({ ...surface, name: SCHEDULE_LIMITS });
    // each record stores its own copy: the caller's limits are not stored, nor one object shared between records
    const value = { dailyLimits: makeDeepCopy(dailyLimits, false, true) };
    const result = setGroupLeafOrExtension({ ...surface, name: SCHEDULE_LIMITS, value });
    if (result.error) return result;
    if (groupLeafFingerprint({ ...surface, name: SCHEDULE_LIMITS }) !== before) {
      modifyTournamentDetailNotice({ tournamentRecord, detail: { dailyLimits } });
    }
  }

  return { ...SUCCESS };
}
