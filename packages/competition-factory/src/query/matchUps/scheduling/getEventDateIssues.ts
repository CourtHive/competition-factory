import { eventDateResolver, EventDateReason } from '@Query/events/eventPlaysOnDate';
import { scheduledMatchUpDate } from '@Query/matchUp/scheduledMatchUpDate';
import { scheduledMatchUpTime } from '@Query/matchUp/scheduledMatchUpTime';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { extractDate } from '@Tools/dateTime';

// constants and types
import { INVALID_DATE, INVALID_VALUES, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { ResultType, TournamentRecords } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { MatchUp } from '@Types/tournamentTypes';

export type EventDateIssue = {
  scheduledDate: string;
  reason: EventDateReason;
  tournamentId: string;
  matchUpId: string;
  eventId: string;
};

type GetEventDateIssuesArgs = {
  tournamentRecords: TournamentRecords;
  scheduledDate?: string;
  matchUpIds?: string[];
  eventIds?: string[];
};

/**
 * The scheduled matchUps whose event does not play on their scheduled day (`eventPlaysOnDate`): the derived,
 * persistent warning a schedule grid renders, whoever placed the matchUp and whenever the event's dates changed.
 * A matchUp's day is its `scheduledDate`, else the date part of its `scheduledTime`; unscheduled matchUps are not
 * considered. `scheduledDate`, `matchUpIds` and `eventIds` narrow the matchUps considered.
 *
 * Reads the stored matchUps (`getMatchUpsMap`: every structure, round robin groups and the lines of a team
 * matchUp), not hydrated ones: the check needs a matchUp's id, its event and tournament (where the walk found it) and
 * its day (first-class `schedule`, with the legacy timeItem fallback), and hydrating every matchUp in the
 * competition to read those cost a schedule page a full pass on each refresh (Battle of Boca, 2026-12-13).
 */
export function getEventDateIssues(
  params: GetEventDateIssuesArgs,
): ResultType & { eventDateIssues?: EventDateIssue[] } {
  const { tournamentRecords, scheduledDate, matchUpIds, eventIds } = params ?? {};
  if (!tournamentRecords || typeof tournamentRecords !== 'object' || !Object.keys(tournamentRecords).length)
    return { error: MISSING_TOURNAMENT_RECORDS };
  if (matchUpIds !== undefined && !Array.isArray(matchUpIds)) return { error: INVALID_VALUES };
  if (eventIds !== undefined && !Array.isArray(eventIds)) return { error: INVALID_VALUES };
  const date = scheduledDate === undefined ? undefined : extractDate(scheduledDate);
  if (scheduledDate !== undefined && !date) return { error: INVALID_DATE };

  const wantedMatchUpIds = matchUpIds && new Set(matchUpIds);
  const resolve = eventDateResolver(tournamentRecords);
  const eventDateIssues: EventDateIssue[] = [];

  for (const { tournamentId, eventId, matchUp } of storedEventMatchUps(tournamentRecords, eventIds)) {
    const { matchUpId } = matchUp;
    if (wantedMatchUpIds && !wantedMatchUpIds.has(matchUpId)) continue;
    const day = scheduledDay(matchUp);
    if (!day || (date && day !== date)) continue;

    const verdict = resolve({ tournamentId, eventId, date: day });
    if (!verdict.plays)
      eventDateIssues.push({ matchUpId, eventId, tournamentId, scheduledDate: day, reason: verdict.reason });
  }

  return { ...SUCCESS, eventDateIssues };
}

/** Every stored matchUp of every event (optionally only `eventIds`), with the tournament and event it was found in. */
function* storedEventMatchUps(
  tournamentRecords: TournamentRecords,
  eventIds?: string[],
): Generator<{ tournamentId: string; eventId: string; matchUp: MatchUp }> {
  const wantedEventIds = eventIds && new Set(eventIds);
  for (const [tournamentId, tournamentRecord] of Object.entries(tournamentRecords)) {
    for (const event of tournamentRecord?.events ?? []) {
      if (wantedEventIds && !wantedEventIds.has(event.eventId)) continue;
      for (const drawDefinition of event.drawDefinitions ?? []) {
        for (const matchUp of getMatchUpsMap({ drawDefinition }).drawMatchUps)
          yield { tournamentId, eventId: event.eventId, matchUp };
      }
    }
  }
}

/** A matchUp's day: its scheduledDate, else the date part of its scheduledTime (first-class, else legacy timeItem). */
function scheduledDay(matchUp: MatchUp): string | undefined {
  return (
    extractDate(scheduledMatchUpDate({ matchUp }).scheduledDate) ||
    extractDate(scheduledMatchUpTime({ matchUp }).scheduledTime)
  );
}
