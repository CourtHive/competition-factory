import { addDrawNotice, addMatchUpsNotice, stampUnannounced } from '@Mutate/notifications/drawNotifications';
import { addEventNotice } from '@Mutate/notifications/eventNotifications';
import { matchUpFormatRefusal } from '@Validators/isValidMatchUpFormat';
import { nonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { allEventMatchUps } from '@Query/matchUps/getAllEventMatchUps';
import { requireParams } from '@Helpers/parameters/requireParams';
import { checkTieFormat } from '@Mutate/tieFormat/checkTieFormat';
import { eventVocabularyRefusal } from '@Validators/eventVocabularyRefusal';
import { eventTypeRefusal } from '@Validators/eventTypeRefusal';
import { normalizeDiscipline } from '@Tools/coercedDiscipline';
import { definedAttributes } from '@Tools/definedAttributes';
import { checkUnifiedIds } from '@Mutate/base/unifiedIds';
import { normalizeGender } from '@Helpers/coercedGender';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { cloneData } from '@Tools/cloneState';
import { UUID } from '@Tools/UUID';

// Constants and types
import { TOURNAMENT_RECORD, EVENT as EVENT_ATTR } from '@Constants/attributeConstants';
import { DOUBLES_EVENT, SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { VALID_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { Event, Tournament } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  EVENT_EXISTS,
  ErrorType,
  INVALID_VALUES,
  INVALID_PARTICIPANT_IDS,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';

const TIE_FORMAT_REQUIRED = 'tieFormatName names no tie format: pass a tieFormat';

type AddEventArgs = {
  /**
   * Pool for minting `collectionId`s onto an id-less `event.tieFormat`.
   *
   * Supply it whenever the same mutation runs in more than one place — a client that re-applies a
   * mutation after the server acknowledges it otherwise mints a different id on each side for the
   * same collection, and the two copies of the record diverge silently. See `checkTieFormat`.
   */
  uuids?: string[];
  suppressNotifications?: boolean;
  tournamentRecord: Tournament;
  internalUse?: boolean;
  /** eventId need not be present: one is minted. A `tieFormatName` without a `tieFormat` is refused. */
  event: Partial<Event> & { tieFormatName?: string };
};
function prepareEvent({ tournamentRecord, internalUse, uuids, event }: AddEventArgs): {
  context?: Record<string, unknown>;
  error?: ErrorType;
  event?: Event;
  info?: unknown;
} {
  const paramsCheck = requireParams({ tournamentRecord, event }, [TOURNAMENT_RECORD, EVENT_ATTR]);
  if (paramsCheck.error) return paramsCheck;

  // absent takes the SINGLES default; anything supplied must be an EventTypeEnum member
  const typeRefusal = eventTypeRefusal(event.eventType);
  if (typeRefusal) return typeRefusal;

  // a category type, surfaceCategory or eventLevel outside its vocabulary is refused, not stored as given
  const vocabularyRefusal = eventVocabularyRefusal(event);
  if (vocabularyRefusal) return vocabularyRefusal;

  // adding an event is new use of its matchUpFormat: a refused format stored here reached every draw that
  // inherits it, unvalidated (checkFormatScopeEquivalence skips a draw format equal to the event's)
  if (event.matchUpFormat !== undefined) {
    const refusal = matchUpFormatRefusal({ matchUpFormat: event.matchUpFormat });
    if (refusal) return refusal;
  }

  // eventOtherIds is held to the rule every Unified*ID grain enforces: each entry names its organisationId, at
  // most one carries isOrigin
  if (event.eventOtherIds !== undefined) {
    const otherIdsCheck = checkUnifiedIds(event.eventOtherIds);
    if (otherIdsCheck?.error) return otherIdsCheck;
  }

  // set default startDate, endDate based on tournamentRecord
  const { startDate, endDate } = tournamentRecord;

  // if not internal use disallow passing entries and drawDefinitions
  if (!internalUse && (event.entries?.length || event.drawDefinitions?.length)) {
    const context = definedAttributes({
      drawDefinitions: !!event.drawDefinitions?.length,
      entries: !!event.entries?.length,
    });
    return {
      info: 'entries/drawDefinitions cannot exist',
      error: INVALID_VALUES,
      context,
    };
  }

  // the record stores its own copy of the event: a shallow spread left the caller's nested objects and arrays (its
  // category, extensions, timeItems, an empty entries or drawDefinitions array) shared with the stored event, so every
  // later write to them was made to the caller's object
  const eventRecord = {
    eventType: SINGLES_EVENT,
    drawDefinitions: [],
    entries: [],
    startDate,
    endDate,
    ...makeDeepCopy(event, false, true),
  };

  // a tieFormat describes a TEAM tie: on any other event it is refused, not stored beside the event's matchUpFormat
  const tieFormatRefusal = nonTeamTieFormatRefusal(event, eventRecord.eventType);
  if (tieFormatRefusal) return tieFormatRefusal;

  // normalize accepted TODS short codes (M/F/X/A) to the canonical extended form
  // so events are stored with a canonical gender at rest
  if (eventRecord.gender) eventRecord.gender = normalizeGender(eventRecord.gender);

  // discipline is an open vocabulary — normalize casing/separators on write so
  // 'beach volleyball' and 'BEACH_VOLLEYBALL' are stored identically
  if (eventRecord.discipline) eventRecord.discipline = normalizeDiscipline(eventRecord.discipline);

  // minted before the tieFormat, whose mock collection ids are built from it (they were `undefined-COL-n`)
  eventRecord.eventId ??= UUID();

  if (event.eventType === TEAM_EVENT) {
    if (event.tieFormat) {
      // A supplied tieFormat may carry no collectionIds — a published tie format cannot hold them, since a collectionId identifies a collection INSTANCE within a record and a shared
      // fixture would hand every record the same identities. Mint them here so the stored tieFormat is
      // usable: without ids the generated lines all carry `collectionId: null`, cannot be attributed to
      // their collection, and the tie never scores.
      //
      // On a COPY: `eventRecord` is a shallow spread of `event`, so mutating `event.tieFormat` in place
      // would stamp ids onto the caller's object — and onto the shared fixture when that is what was
      // passed.
      const result = checkTieFormat({ tieFormat: makeDeepCopy(event.tieFormat, false, true), uuids });
      if (result.error) return result;
      eventRecord.tieFormat = result.tieFormat;
    } else if (event.tieFormatName && !event.tieFormatId) {
      // the core holds no named formats: a name alone selects nothing, and is refused rather than stored as a format
      return { context: { tieFormatName: event.tieFormatName }, error: INVALID_VALUES, info: TIE_FORMAT_REQUIRED };
    }
  }

  const eventExists = (tournamentRecord.events ?? []).reduce((exists: boolean | undefined, event) => {
    return exists || event.eventId === eventRecord.eventId;
  }, undefined);

  if (eventExists) {
    return { error: EVENT_EXISTS };
  }

  return { ...SUCCESS, event: eventRecord as Event };
}

export function addEvent(params: AddEventArgs): ReturnType<typeof prepareEvent> {
  const result = prepareEvent(params);
  if (!result.event) return result;
  const { tournamentRecord, suppressNotifications } = params;
  const newEvent = result.event;
  // created only when an event is stored: a refused call wrote an empty array
  tournamentRecord.events ??= [];
  tournamentRecord.events.push(newEvent);

  // Every notice describes the event as STORED: its minted eventId, normalised gender and discipline,
  // and minted tieFormat ids. Built from the caller's `event`, a notice without an eventId announced
  // an event that subscribers could not identify.
  if (!suppressNotifications) {
    const tournamentId = tournamentRecord?.tournamentId;
    const eventId = newEvent.eventId;
    // announced (and so stamped) whether or not anything subscribes, as addDrawDefinition announces a draw's
    // matchUps: gated on the subscription, the stored matchUps' updatedAt depended on who was listening. An event
    // added before its draws has none: no empty notice (the draws announce theirs)
    const matchUps = allEventMatchUps({ event: newEvent }).matchUps ?? [];
    if (matchUps.length) addMatchUpsNotice({ tournamentId, eventId, matchUps });

    const { drawDefinitions, ...rest } = newEvent;

    for (const drawDefinition of drawDefinitions ?? []) {
      addDrawNotice({ drawDefinition, tournamentId, eventId });
    }

    addEventNotice({ tournamentId, event: rest });
  } else {
    // unannounced, and stamped as an announced event's draws and matchUps are, the record marked modified
    const tournamentId = tournamentRecord?.tournamentId;
    for (const drawDefinition of newEvent.drawDefinitions ?? []) stampUnannounced({ drawDefinition, tournamentId });
    stampUnannounced({ tournamentId, matchUps: allEventMatchUps({ event: newEvent }).matchUps ?? [] });
  }

  return result;
}

/** Install collection events, including their prepared entries. Each notice describes a committed event. */
export function addGeneratedEvents({
  tournamentRecord,
  events,
}: {
  tournamentRecord: Tournament;
  events: Event[];
}): ResultType {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (!Array.isArray(events)) return { error: INVALID_VALUES };
  const ids = new Set<string>();
  const individuals = new Set(
    tournamentRecord.participants?.filter((p) => p.participantType === INDIVIDUAL).map((p) => p.participantId),
  );
  const prepared: Event[] = [];
  for (const event of events) {
    if (
      !event?.eventId ||
      (event.eventType !== SINGLES_EVENT && event.eventType !== DOUBLES_EVENT) ||
      (event.drawDefinitions !== undefined &&
        (!Array.isArray(event.drawDefinitions) || event.drawDefinitions.length)) ||
      (event.entries !== undefined && !Array.isArray(event.entries))
    )
      return { error: INVALID_VALUES };
    if (ids.has(event.eventId)) return { error: EVENT_EXISTS };
    ids.add(event.eventId);
    const participants = new Set<string>();
    for (const entry of event.entries ?? []) {
      if (!entry?.entryStatus || !VALID_ENTRY_STATUSES.includes(entry.entryStatus)) return { error: INVALID_VALUES };
      if (!individuals.has(entry.participantId) || participants.has(entry.participantId))
        return { error: INVALID_PARTICIPANT_IDS };
      participants.add(entry.participantId);
    }
    const result = prepareEvent({ tournamentRecord, event: cloneData(event), internalUse: true });
    if (!result.event) return result;
    prepared.push(result.event);
  }
  if (prepared.length) {
    tournamentRecord.events ??= [];
    for (const event of prepared) tournamentRecord.events.push(event);
    for (const { drawDefinitions: _draws, ...event } of prepared)
      addEventNotice({ tournamentId: tournamentRecord.tournamentId, event });
  }
  return { ...SUCCESS };
}
