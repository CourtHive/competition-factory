export function isValidTournamentRecord(tournamentRecord: unknown) {
  const { tournamentId } = (tournamentRecord ?? {}) as { tournamentId?: unknown };
  return !!tournamentId;
}
