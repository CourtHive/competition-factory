import { addNotice } from '@Global/state/globalState';
import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { findTournamentParticipant } from '@Acquire/findTournamentParticipant';
import { withEventChangeNotice } from '@Mutate/events/eventChangeNotice';
import { getParticipantPresence } from '@Acquire/presenceAttestations';
import { decorateResult } from '@Functions/global/decorateResult';
import { getTimeItemValues } from '@Acquire/getTimeItemValues';
import { deriveElement } from '@Query/base/deriveElement';
import { getTimeItem } from '@Query/base/timeItems';
import { isValidDateString } from '@Tools/dateTime';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { isObject, isString } from '@Tools/objects';
import { nowIso } from '@Tools/clock';

// constants and types
import { DrawDefinition, Event, TimeItem, Tournament } from '@Types/tournamentTypes';
import { MODIFY_TOURNAMENT_DETAIL } from '@Constants/topicConstants';
import { SIGN_IN_STATUS } from '@Constants/participantConstants';
import type { PresenceAttestation } from '@Types/presenceTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  ErrorType,
  EVENT_NOT_FOUND,
  INVALID_DATE,
  INVALID_TIME_ITEM,
  INVALID_VALUES,
  MISSING_PARTICIPANT_ID,
  MISSING_TIME_ITEM,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VALUE,
} from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';

type AddTimeItemArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  removePriorValues?: boolean;
  duplicateValues?: boolean;
  participantId?: string;
  creationTime?: boolean;
  timeItem: TimeItem;
  event?: Event;
  element?: { timeItems?: TimeItem[] };
};

export function addTimeItem(params: AddTimeItemArgs): ResultType {
  // An engine call naming an event (`eventId`, resolved to `event`) writes to that event, which is an
  // event modification. Internal callers name their `element` and announce what they change themselves.
  const eventElement = !params?.element && !params?.participantId && !params?.drawDefinition && params?.event;
  if (eventElement && params.tournamentRecord) {
    return withEventChangeNotice({ tournamentRecord: params.tournamentRecord, event: eventElement }, () =>
      writeTimeItem(params),
    );
  }
  return writeTimeItem(params);
}

function writeTimeItem(params: AddTimeItemArgs) {
  const { duplicateValues = true, creationTime = true, removePriorValues } = params;
  if (!params.timeItem) return { error: MISSING_TIME_ITEM };

  const element = deriveElement(params);
  if (element.error) return element;

  const validTimeItem =
    isObject(params.timeItem) &&
    isString(params.timeItem.itemType) &&
    Object.keys(params.timeItem).includes('itemValue');
  if (!validTimeItem) return { error: INVALID_TIME_ITEM };

  // the element stores its own copy: its createdAt stamp, and every later write to the stored item, would otherwise
  // be made to the caller's object
  const timeItem = makeDeepCopy(params.timeItem, false, true);

  // Validate itemDate format if provided as a string
  if (timeItem.itemDate && typeof timeItem.itemDate === 'string' && !isValidDateString(timeItem.itemDate)) {
    return { error: INVALID_DATE };
  }

  if (!element.timeItems) {
    element.timeItems = [];
  } else if (hasEquivalentTimeItem({ element, duplicateValues, timeItem })) {
    return { ...SUCCESS };
  }

  if (timeItem.itemSubTypes && !timeItem.itemSubTypes.length) delete timeItem.itemSubTypes;

  if (creationTime) {
    // Honour a caller-supplied `createdAt` rather than overwriting it.
    //
    // `createdAt` on a timeItem is not decoration — it is the ORDERING KEY used
    // to resolve "the latest value" (ratings via getScaleValues /
    // participantScaleItem, check-in, startTime/endTime, scheduling details,
    // quality-win points, latestVisibleTimeItemValue). Stamping unconditionally
    // means the value can only ever be *write* time, so an edit made at a venue
    // and synced hours later is recorded as having happened at sync time.
    //
    // Inert for every current caller: none of the 11 call sites supplies
    // `createdAt`, so the default path is unchanged. This only lets an origin
    // pin the value — which is what makes the mutation faithfully replayable,
    // the same principle as minting ids at the origin.
    //
    // `creationTime: false` still means "do not add a createdAt at all".
    timeItem.createdAt ??= nowIso();
  }

  if (removePriorValues)
    element.timeItems = element.timeItems.filter(({ itemType }: TimeItem) => timeItem.itemType !== itemType);

  // removing prior values with no new value clears the item; false and 0 are values and are stored
  const doNotAdd = removePriorValues && (timeItem.itemValue === undefined || timeItem.itemValue === null);
  if (!doNotAdd) element.timeItems.push(timeItem);

  return { ...SUCCESS };
}

function hasEquivalentTimeItem({
  element,
  duplicateValues,
  timeItem,
}: {
  element: { timeItems?: TimeItem[] };
  duplicateValues: boolean;
  timeItem: TimeItem;
}) {
  // check if timeItem with equivalent value already exists
  const { itemType, itemSubTypes, itemValue } = timeItem;
  const existingTimeItem =
    itemType &&
    getTimeItem({
      itemSubTypes,
      itemType,
      element,
    })?.timeItem;

  return (
    // compared with object keys in a fixed order, so the same fields in another order are the same value
    existingTimeItem && canonical(existingTimeItem?.itemValue) === canonical(itemValue) && !duplicateValues
  );
}

type AddParticipantTimeItemArgs = {
  tournamentRecord: Tournament;
  removePriorValues?: boolean;
  duplicateValues?: boolean;
  disableNotice?: boolean;
  creationTime?: boolean;
  participantId: string;
  timeItem: TimeItem;
};

export function addParticipantTimeItem({
  creationTime = true,
  removePriorValues,
  tournamentRecord,
  duplicateValues,
  disableNotice,
  participantId,
  timeItem,
}: AddParticipantTimeItemArgs): ResultType {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (!participantId) return { error: MISSING_PARTICIPANT_ID };

  const result = findTournamentParticipant({ tournamentRecord, participantId });
  if (result.error) return result;

  const addResult = addTimeItem({
    element: result.participant,
    removePriorValues,
    duplicateValues,
    creationTime,
    timeItem,
  });
  if (addResult.error) return addResult;

  // The generic participant time-item entry point was silent — direct callers
  // got no notice (batch callers like sign-in/payment status dispatch their own,
  // passing disableNotice). Dispatch MODIFY_PARTICIPANTS for the touched participant.
  if (!disableNotice) {
    modifyParticipantsNotice({ tournamentId: tournamentRecord.tournamentId, participants: [result.participant] });
  }

  return addResult;
}

/**
 * The presence-log counterpart to {@link addParticipantTimeItem}.
 *
 * The participant is BOTH the element the log hangs on AND the subject of every entry — unlike a
 * matchUp check-in, where the subject is named by the attestation and the matchUp is merely where it
 * lives. That asymmetry is why the legacy `SIGN_IN_STATUS` timeItem carries the STATE as its
 * `itemValue` while `CHECK_IN` carries the participantId, and it is the reason the read accessor
 * supplies the subject for one and reads it from the entry for the other.
 */
export function addParticipantPresenceAttestation({
  tournamentRecord,
  disableNotice,
  participantId,
  attestation,
}: {
  tournamentRecord: Tournament;
  disableNotice?: boolean;
  participantId: string;
  attestation: PresenceAttestation;
}) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (!participantId) return { error: MISSING_PARTICIPANT_ID };

  const found = findTournamentParticipant({ tournamentRecord, participantId });
  if (found.error) return found;

  const result = appendFirstClassOrTimeItem({
    promoted: getParticipantPresence(found.participant),
    legacyItemTypes: [SIGN_IN_STATUS],
    element: found.participant,
    attribute: 'presence',
    attestation,
  });
  if (result.error) return result;

  if (!disableNotice) {
    modifyParticipantsNotice({ tournamentId: tournamentRecord.tournamentId, participants: [found.participant] });
  }

  return result;
}

export function addTournamentTimeItem(params: AddTimeItemArgs): ResultType {
  const { removePriorValues, tournamentRecord, duplicateValues, creationTime, timeItem } = params;
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  const result = addTimeItem({
    element: tournamentRecord,
    removePriorValues,
    duplicateValues,
    creationTime,
    timeItem,
  });
  if (result.error) return result;

  const timeItemValues = getTimeItemValues({ element: tournamentRecord });
  addNotice({
    payload: {
      parentOrganisation: tournamentRecord.parentOrganisation,
      tournamentId: tournamentRecord.tournamentId,
      timeItemValues,
    },
    topic: MODIFY_TOURNAMENT_DETAIL,
  });

  return result;
}

/**
 * A call that names its `tournamentRecord` (every engine call does) is announced with MODIFY_EVENT when
 * it changes the event. Internal callers pass the event alone: the publishing writers announce the
 * change with their own topics, and the mock generators write to an event that is not yet in a record.
 */
export function addEventTimeItem(params: AddTimeItemArgs & { disableNotice?: boolean }): ResultType {
  const { removePriorValues, duplicateValues, tournamentRecord, disableNotice, creationTime, timeItem, event } = params;
  if (!event) return { error: EVENT_NOT_FOUND };
  const write = () =>
    addTimeItem({
      removePriorValues,
      duplicateValues,
      element: event,
      creationTime,
      timeItem,
    });
  return tournamentRecord && !disableNotice ? withEventChangeNotice({ tournamentRecord, event }, write) : write();
}

export function resetTimeItems({ element }: { element?: { timeItems?: TimeItem[] } | null }) {
  if (!element) return { error: MISSING_VALUE };
  element.timeItems = [];
  return { ...SUCCESS };
}

// ============================================================================
// from appendFirstClassOrTimeItem.ts — merged to break the build-time cycle
// ============================================================================

type AppendFirstClassOrTimeItemArgs = {
  /** the object the log hangs on — a matchUp or a participant */
  element: any;
  /** the first-class collection attribute, e.g. 'checkIns' | 'presence' */
  attribute: string;
  attestation: PresenceAttestation;
  /** legacy mirror: the itemType to write, and the itemValue to write for it */
  /** every itemType this log owns, stripped from `timeItems` once NATIVE holds the history */
  legacyItemTypes: string[];
  /** attestations promoted from `timeItems` — folded in before the first NATIVE append */
  promoted?: PresenceAttestation[];
};

/**
 * Write helper for promoting an ordered presence LOG to a first-class collection.
 *
 * The counterpart to `setFirstClassOrTimeItem`, and deliberately a separate function rather than a flag
 * on it. That helper is documented as last-write-wins only, and in NATIVE mode it calls
 * `stripTimeItemsByType` — for a log that is not a normalisation, it is data loss. It is exactly how
 * `SCHEDULE.ASSIGNMENT.OFFICIAL` lost its assignment history, taking `officialType` with it.
 *
 * Fold legacy history into the collection before appending the attestation, then strip its legacy time items.
 */
export function appendFirstClassOrTimeItem(params?: AppendFirstClassOrTimeItemArgs): {
  attestation?: PresenceAttestation;
  success?: boolean;
  error?: ErrorType;
} {
  const stack = 'appendFirstClassOrTimeItem';

  if (typeof params !== 'object') return decorateResult({ result: { error: MISSING_VALUE }, stack });
  const { element, attribute, attestation, legacyItemTypes, promoted } = params;

  if (!element || typeof element !== 'object') return decorateResult({ result: { error: INVALID_VALUES }, stack });
  if (typeof attribute !== 'string' || !attribute) {
    return decorateResult({ result: { error: INVALID_VALUES }, stack });
  }
  if (!attestation?.attestationId || !attestation?.participantId || !attestation?.state) {
    return decorateResult({ result: { error: INVALID_VALUES }, stack });
  }

  if (!Array.isArray(element[attribute])) {
    // Promote-then-append. Folding the legacy history in before the first native write is what keeps
    // a record from holding half its log in `timeItems` and half in the collection, which no reader
    // could reconcile without knowing which half came first.
    element[attribute] = [...(promoted ?? [])];
  }

  // Idempotent on attestationId, so a mutation replayed after a disconnected sync appends once.
  const exists = element[attribute].some(
    (existing: PresenceAttestation) => existing?.attestationId === attestation.attestationId,
  );
  if (!exists) element[attribute].push(attestation);

  if (Array.isArray(element.timeItems) && legacyItemTypes?.length) {
    element.timeItems = element.timeItems.filter((timeItem: any) => !legacyItemTypes.includes(timeItem?.itemType));
  }

  return { ...SUCCESS, attestation };
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.keys(inner)
            .sort()
            .map((key) => [key, inner[key]]),
        )
      : inner,
  );
}
