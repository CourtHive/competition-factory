import { decorateResult } from '@Functions/global/decorateResult';
import { getFlightProfile } from '@Query/event/getFlightProfile';

// constants and types
import {
  DRAW_DEFINITION_NOT_FOUND,
  ErrorType,
  EVENT_NOT_FOUND,
  INVALID_VALUES,
} from '@Constants/errorConditionConstants';
import { DrawDefinition, Tournament, Event } from '@Types/tournamentTypes';
import { TournamentRecords, ResultType } from '@Types/factoryTypes';

type FindEventArgs = {
  tournamentRecords?: TournamentRecords;
  tournamentRecord?: Tournament;
  /** names the tournament to take when the id is held by more than one loaded tournament */
  tournamentId?: string;
  eventId?: string;
  drawId?: string;
};

type FindEventResult = ResultType & {
  drawDefinition?: DrawDefinition;
  tournamentId?: string;
  event?: Event;
};

type Found = { event: Event; drawDefinition?: DrawDefinition; tournamentId: string };
type Context = { [key: string]: unknown };

/**
 * The event, and the draw when a drawId is given, with the tournamentId of the record that holds them: all three
 * always come from the same record. A drawId is looked for among the events' draws and then among their flights; a
 * flight whose draw has not been generated resolves to its event with no draw. An id held by more than one loaded
 * tournament is refused unless `tournamentId` names one of them. A drawId found nowhere is reported missing even when
 * the eventId beside it is valid, and one that belongs to another event than the eventId beside it is refused.
 */
export function findEvent(params: FindEventArgs): FindEventResult {
  const { tournamentRecord, eventId, drawId } = params;

  const stack = 'findEvent';
  const tournamentRecords =
    params.tournamentRecords ??
    (tournamentRecord && {
      [tournamentRecord.tournamentId]: tournamentRecord,
    }) ??
    {};
  const records = Object.values(tournamentRecords);

  if (drawId) {
    // one match per tournament: a generated draw is preferred to a flight naming the same drawId
    const found = records
      .map(({ events, tournamentId }) => findDrawInEvents(events ?? [], drawId, tournamentId))
      .filter((match): match is Found => !!match);
    if (found.length) {
      const picked = pick({ found, tournamentId: params.tournamentId, context: { drawId }, stack });
      const drawEventId = picked.event?.eventId;
      if (eventId && drawEventId && drawEventId !== eventId) {
        return notFound({
          info: 'drawId belongs to a different event than eventId',
          context: { eventId, drawId, drawEventId },
          error: INVALID_VALUES,
          stack,
        });
      }
      return picked;
    }
    if (eventId) return notFound({ error: DRAW_DEFINITION_NOT_FOUND, context: { drawId, eventId }, stack });
  }

  if (eventId) {
    const found = records
      .map(({ events, tournamentId }) => {
        const event = events?.find((event) => event?.eventId === eventId);
        return event ? { event, tournamentId } : undefined;
      })
      .filter((match): match is Found => !!match);
    if (found.length) return pick({ found, tournamentId: params.tournamentId, context: { eventId }, stack });
    return notFound({ error: EVENT_NOT_FOUND, stack });
  }

  return notFound({ error: DRAW_DEFINITION_NOT_FOUND, context: { drawId, eventId }, stack });
}

function findDrawInEvents(events: Event[], drawId: string, tournamentId: string): Found | undefined {
  for (const event of events) {
    const drawDefinition = event?.drawDefinitions?.find((drawDefinition) => drawDefinition.drawId === drawId);
    if (drawDefinition) return { event, drawDefinition, tournamentId };
  }
  const event = events.find((event) =>
    getFlightProfile({ event })?.flightProfile?.flights?.some((flight) => flight.drawId === drawId),
  );
  return event ? { event, tournamentId } : undefined;
}

// the only match, or the one in the named tournament; more than one with none named is ambiguous
function pick({
  tournamentId,
  context,
  found,
  stack,
}: {
  tournamentId?: string;
  context: Context;
  found: Found[];
  stack: string;
}): FindEventResult {
  const match = found.length === 1 ? found[0] : found.find((candidate) => candidate.tournamentId === tournamentId);
  if (!match) {
    return notFound({
      info: 'id is held by more than one tournament; name the tournamentId',
      context: { ...context, tournamentIds: found.map((candidate) => candidate.tournamentId) },
      error: INVALID_VALUES,
      stack,
    });
  }
  return { event: match.event, drawDefinition: match.drawDefinition, tournamentId: match.tournamentId };
}

function notFound({
  context,
  error,
  stack,
  info,
}: {
  context?: Context;
  error: ErrorType;
  stack: string;
  info?: string;
}): FindEventResult {
  return {
    event: undefined,
    drawDefinition: undefined,
    ...decorateResult({ result: { error }, context, info, stack }),
  };
}
