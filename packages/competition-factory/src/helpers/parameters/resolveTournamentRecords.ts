import type { TournamentRecords } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';

export function resolveTournamentRecords(
  params?: { tournamentRecords?: TournamentRecords; tournamentRecord?: Tournament } | null,
): TournamentRecords {
  return (
    params?.tournamentRecords ??
    (params?.tournamentRecord && {
      [params.tournamentRecord.tournamentId]: params.tournamentRecord,
    }) ??
    {}
  );
}
