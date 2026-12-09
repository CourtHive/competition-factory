import { entityIdMismatch, EntityParams } from '@Helpers/parameters/entityIdMismatch';
import { resolveOperatorMatchContext } from './resolveOperatorMatchContext';
import { matchUpFiltersRefusal } from '@Validators/matchUpFilters';
import { getTournamentId } from '@Global/state/globalState';
import { findEvent } from '@Acquire/findEvent';
import { isObject } from '@Tools/objects';

// constants and types
import { TournamentRecords } from '@Types/factoryTypes';
import {
  DRAW_DEFINITION_NOT_FOUND,
  ErrorType,
  EVENT_NOT_FOUND,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';

// the methods whose entity param is the entity they create, not one in state to resolve
const PAYLOADS: { [methodName: string]: string } = {
  addDrawDefinition: 'drawDefinition',
  addEvent: 'event',
};
// the methods that create a tournament record: a tournamentId they are given is the new record's, not one in state
const RECORD_CREATORS = new Set(['createTournamentRecord']);

/**
 * An engine call works only on the records the engine holds (a write never silently goes nowhere). Before
 * every method, the tournament record, the draw and the event it names are resolved to the ones in state, whether
 * they are named by id or passed as objects (an object is resolved by its own id); a caller's own copy is never the
 * one written to or read. One that is not held refuses the call, and an object whose own id is not the id it is given
 * beside it refuses the call (entityIdMismatch). A method's creation payload (`addEvent`'s event, `addDrawDefinition`'s
 * drawDefinition) is not resolved, nor is the tournamentId of a record being created. building-a-tournament.md §1.3.
 */
export function paramsMiddleware(
  tournamentRecords: TournamentRecords,
  params: { [key: string]: any },
  methodName?: string,
) {
  if (methodName === 'matchUpActions' && params.operatorAudience !== undefined)
    return resolveOperatorMatchContext(tournamentRecords, params);
  if (params._middleware === false) return params;
  if (methodName && RECORD_CREATORS.has(methodName)) return params;

  // a filter value a filter cannot read would match nothing, silently: refused at the public boundary
  const filtersRefusal =
    matchUpFiltersRefusal(params.matchUpFilters) ?? matchUpFiltersRefusal(params.contextFilters, 'contextFilters');
  if (filtersRefusal) return filtersRefusal;

  const payload = methodName ? PAYLOADS[methodName] : undefined;
  const refusal =
    entityIdMismatch(payloadAside(params, payload)) ??
    resolveRecord(tournamentRecords, params) ??
    resolveDrawAndEvent(tournamentRecords, params, payload);
  if (refusal) return refusal;

  const tournamentId = params.tournamentId ?? getTournamentId();
  if (!tournamentId && params) return params;

  const tournamentRecord = tournamentRecords[tournamentId];
  if (tournamentId && !tournamentRecord) {
    return { error: MISSING_TOURNAMENT_RECORD };
  }

  if (!tournamentRecord) return params;
  params.tournamentRecord = tournamentRecord;

  return params;
}

type Params = EntityParams;
type Refusal = { error: ErrorType; info?: unknown; context?: unknown } | undefined;

// a lookup refused for a reason other than the id being absent (an id held by more than one tournament, none named)
function lookupRefusal(found: ReturnType<typeof findEvent> | undefined, absent: ErrorType): Refusal {
  if (!found?.error || found.error === absent) return undefined;
  return { error: found.error, info: found.info, context: found.context };
}

// a tournament record passed is resolved by its tournamentId; a tournamentId must name a loaded record
function resolveRecord(tournamentRecords: TournamentRecords, params: Params): Refusal {
  if (isObject(params.tournamentRecord)) {
    params.tournamentId ??= params.tournamentRecord?.tournamentId;
    delete params.tournamentRecord;
    if (!params.tournamentId) return { error: MISSING_TOURNAMENT_RECORD };
  }
  if (params.tournamentId && !tournamentRecords[params.tournamentId]) return { error: MISSING_TOURNAMENT_RECORD };
  return undefined;
}

// a draw passed is resolved by its drawId and must be held; a drawId found gives its draw, event and record
function resolveDrawAndEvent(tournamentRecords: TournamentRecords, params: Params, payload?: string): Refusal {
  const drawPassed = payload !== 'drawDefinition' && isObject(params.drawDefinition);
  if (drawPassed) {
    params.drawId ??= params.drawDefinition?.drawId;
    delete params.drawDefinition;
  }

  const drawId = params.drawId || params.matchUp?.drawId;
  // an eventId given beside the drawId must name the draw's own event
  const { eventId, tournamentId } = params;
  const found = drawId ? findEvent({ tournamentRecords, tournamentId, eventId, drawId }) : undefined;
  const refused = lookupRefusal(found, DRAW_DEFINITION_NOT_FOUND);
  if (refused) return refused;
  if (drawPassed && !found?.drawDefinition) return { error: DRAW_DEFINITION_NOT_FOUND };
  // what a drawId finds is taken: its draw, and its event and record, which a flight can name after its draw is gone; a
  // drawId found nowhere, given alone, resolves nothing and the method decides
  if (found?.drawDefinition) params.drawDefinition = found.drawDefinition;
  if (found?.tournamentId) params.tournamentId = found.tournamentId;
  if (found?.event) {
    params.event = found.event;
    return undefined;
  }

  return payload === 'event' ? undefined : resolveEvent(tournamentRecords, params);
}

// an event passed is resolved by its eventId and must be held; an eventId must name a held event
function resolveEvent(tournamentRecords: TournamentRecords, params: Params): Refusal {
  if (isObject(params.event)) {
    params.eventId ??= params.event?.eventId;
    delete params.event;
    if (!params.eventId) return { error: EVENT_NOT_FOUND };
  }
  if (!params.eventId) return undefined;
  const found = findEvent({ eventId: params.eventId, tournamentId: params.tournamentId, tournamentRecords });
  const refused = lookupRefusal(found, EVENT_NOT_FOUND);
  if (refused) return refused;
  const { event, tournamentId } = found;
  if (!event) return { error: EVENT_NOT_FOUND };
  params.tournamentId = tournamentId;
  params.event = event;
  return undefined;
}

// the params as the mismatch check reads them: a creation payload is not an entity in state, so its id is not compared
function payloadAside(params: Params, payload?: string): Params {
  if (!payload || !params[payload]) return params;
  const { [payload]: _payload, ...rest } = params;
  return rest;
}
