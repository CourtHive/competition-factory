import { getEventIdsAndDrawIds } from '@Query/tournaments/getEventIdsAndDrawIds';
import { decorateResult } from '@Functions/global/decorateResult';

// constants and types
import { ErrorType, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { TournamentRecords } from '@Types/factoryTypes';

type FindTournamentIdArgs = {
  tournamentRecords: TournamentRecords;
  /** names the tournament to take when the id is held by more than one loaded tournament */
  tournamentId?: string;
  eventId?: string;
  drawId?: string;
};

/**
 * The tournament that holds the eventId or drawId. An id held by more than one loaded tournament is refused unless
 * `tournamentId` names one of them; an id held by none returns no tournamentId and no error.
 */
export function findTournamentId({ tournamentRecords, tournamentId, eventId, drawId }: FindTournamentIdArgs): {
  tournamentId?: string;
  error?: ErrorType;
} {
  const { tournamentIdMap } = getEventIdsAndDrawIds({ tournamentRecords });
  const tournamentIds: string[] = tournamentIdMap ? Object.keys(tournamentIdMap) : [];
  const holders = tournamentIds.filter(
    (candidate) =>
      (eventId && tournamentIdMap?.[candidate].includes(eventId)) ||
      (drawId && tournamentIdMap?.[candidate].includes(drawId)),
  );
  if (holders.length <= 1) return { tournamentId: holders[0] };
  if (tournamentId && holders.includes(tournamentId)) return { tournamentId };
  return decorateResult({
    info: 'id is held by more than one tournament; name the tournamentId',
    context: { eventId, drawId, tournamentIds: holders },
    result: { error: INVALID_VALUES },
    stack: 'findTournamentId',
  });
}
