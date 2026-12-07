import { addDrawDefinitionTimeItem } from '@Mutate/drawDefinitions/addDrawDefinitionTimeItem';
import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { addEventTimeItem, addTournamentTimeItem } from '@Mutate/timeItems/addTimeItem';
import { participantScaleItem } from '@Query/participant/participantScaleItem';
import { decorateResult } from '@Functions/global/decorateResult';
import { requireParams } from '@Helpers/parameters/requireParams';
import { addNotice, getTopics } from '@Global/state/globalState';
import { definedAttributes } from '@Tools/definedAttributes';
import { isValidDateString } from '@Tools/dateTime';
import { findEvent } from '@Acquire/findEvent';
import { planAppend, planFieldWrite } from '@Mutate/planCommit';
import ratingsParameters, { type RatingScaleProfiles } from '@Fixtures/ratings/ratingsParameters';
import { nowIso } from '@Tools/clock';
import { isObject } from '@Tools/objects';
import { isNumeric } from '@Tools/math';

// constants and types
import { ScaleItem, ResultType, ScaleAttributes } from '@Types/factoryTypes';
import { ADD_SCALE_ITEMS, AUDIT } from '@Constants/topicConstants';
import { TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { Participant, Tournament } from '@Types/tournamentTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { RATING, SCALE } from '@Constants/scaleConstants';
import {
  INVALID_DATE,
  INVALID_SCALE_ITEM,
  MISSING_PARTICIPANT,
  MISSING_PARTICIPANTS,
  NO_MODIFICATIONS_APPLIED,
  PARTICIPANT_NOT_FOUND,
  VALUE_UNCHANGED,
} from '@Constants/errorConditionConstants';

type SetParticipantScaleItemArgs = {
  tournamentRecord: Tournament;
  removePriorValues?: boolean;
  participantId: string;
  scaleItem?: ScaleItem;
};

export function setParticipantScaleItem(params: SetParticipantScaleItemArgs): ResultType & {
  existingValue?: ScaleItem['scaleValue'];
  newValue?: ScaleItem['scaleValue'];
} {
  const { removePriorValues, tournamentRecord, participantId, scaleItem } = params;
  let equivalentValue, participant;
  let committedValue: ScaleItem['scaleValue'];

  if (!scaleItem || !isValidScaleItem({ scaleItem })) return { error: INVALID_SCALE_ITEM };

  if (participantId && Array.isArray(tournamentRecord.participants)) {
    participant = tournamentRecord.participants.find((participant) => participant.participantId === participantId);

    if (participant) {
      if (ineligibleTeamScale(participant, scaleItem)) {
        return { error: INVALID_SCALE_ITEM };
      }

      const result = addParticipantScaleItem({
        removePriorValues,
        participant,
        scaleItem,
      });
      if (result.error) return result;

      equivalentValue = !result.valueChanged;
      committedValue = result.newValue;

      // announced (and so factory-stamped) whether or not anything subscribes, and only when the value changed:
      // gated on the subscription, the stored record depended on who was listening
      if (result.valueChanged) {
        modifyParticipantsNotice({
          tournamentId: tournamentRecord.tournamentId,
          participants: [participant],
        });
      }
    }
  }

  return (
    (equivalentValue && {
      ...SUCCESS,
      info: VALUE_UNCHANGED,
      // the stored value, which a numeric-string rating was written as
      existingValue: committedValue,
    }) ||
    (participant && { ...SUCCESS, newValue: committedValue }) || {
      error: PARTICIPANT_NOT_FOUND,
    }
  );
}

type SetParticipantScaleItemsArgs = {
  scaleItemsWithParticipantIds: {
    scaleItems: ScaleItem[];
    participantId: string;
  }[];
  /**
   * recorded as an ADD_SCALE_ITEMS time item on the event or draw named by its eventId / drawId (else the
   * tournament), holding the other keys; `scaleAttributes.scaleType` becomes the item's subType
   */
  context?: { eventId?: string; drawId?: string; scaleAttributes?: Partial<ScaleAttributes>; [key: string]: unknown };
  tournamentRecord: Tournament;
  removePriorValues?: boolean;
  auditData?: object;
};

export function setParticipantScaleItems(
  params: SetParticipantScaleItemsArgs,
): ResultType & { modificationsApplied?: number } {
  const { scaleItemsWithParticipantIds = [], removePriorValues, tournamentRecord, auditData, context } = params;

  const paramsCheck = requireParams({ tournamentRecord }, [TOURNAMENT_RECORD]);
  if (paramsCheck.error) return paramsCheck;
  if (!tournamentRecord.participants) return { error: MISSING_PARTICIPANTS };

  const participantScaleItemsMap: any = buildScaleItemsMap(scaleItemsWithParticipantIds);
  if (participantScaleItemsMap.error) return participantScaleItemsMap;

  const { modificationsApplied, modifiedParticipants, error } = applyScaleItemsToParticipants({
    participants: tournamentRecord.participants,
    participantScaleItemsMap,
    removePriorValues,
  });
  if (error) return error;

  const info = modificationsApplied ? undefined : NO_MODIFICATIONS_APPLIED;
  // announced (and so factory-stamped) whether or not anything subscribes: gated on the subscription, the stored
  // record depended on who was listening
  const { topics } = getTopics();
  if (modificationsApplied) {
    modifyParticipantsNotice({
      tournamentId: tournamentRecord.tournamentId,
      participants: modifiedParticipants,
    });
  }

  // a batch with no scale items records no context
  if (Object.keys(participantScaleItemsMap).length) addContextTimeItem({ context, tournamentRecord });

  if (auditData && topics.includes(AUDIT)) {
    addNotice({ topic: AUDIT, payload: auditData });
  }

  return definedAttributes({ ...SUCCESS, modificationsApplied, info });
}

function isValidScaleItem({ scaleItem }: { scaleItem?: Partial<ScaleItem> }) {
  const scaleItemAttributes = scaleItem && Object.keys(scaleItem);
  const requiredAttributes = ['scaleType', 'eventType', 'scaleName'];
  const validScaleItem =
    requiredAttributes.filter((attribute) => scaleItemAttributes?.includes(attribute)).length ===
    requiredAttributes.length;
  return !!validScaleItem;
}

type ScaleItemWriteArgs = {
  participant: Participant;
  scaleItem: ScaleItem & { createdAt?: string; scaleId?: string };
  removePriorValues?: boolean;
};

function ineligibleTeamScale(participant: Participant, scaleItem: ScaleItem) {
  return participant.participantType === TEAM_PARTICIPANT && scaleItem.eventType !== TEAM_EVENT;
}

// Public single-item eligibility also applies to each destination of a ratings run.
export function planEligibleScaleItem(params: ScaleItemWriteArgs, appends?: PlannedAppends) {
  if (!params.scaleItem || ineligibleTeamScale(params.participant, params.scaleItem)) {
    return { error: INVALID_SCALE_ITEM };
  }
  return planParticipantScaleItem(params, appends);
}

export function addParticipantScaleItem(params: ScaleItemWriteArgs): ResultType & {
  valueChanged?: boolean;
  newValue?: ScaleItem['scaleValue'];
} {
  const plan = planParticipantScaleItem(params);
  if ('error' in plan) return plan;
  plan.commit?.();
  // unchanged, the value is the stored one, as the item is written (a numeric-string rating as its number)
  const newValue = plan.valueChanged
    ? params.participant.timeItems?.at(-1)?.itemValue
    : withNumericRating(params.scaleItem).scaleValue;
  return { ...SUCCESS, valueChanged: plan.valueChanged, newValue };
}

type TimeItems = NonNullable<Participant['timeItems']>;
type PlannedAppends = Map<TimeItems, TimeItems>;

/**
 * A rating is stored as a number: a numeric string, whole or in the scale's rating accessor field of an object value,
 * is written as the number it reads as. Anything else is written as given. A copy: the caller's item is not changed.
 */
function withNumericRating<T extends ScaleItem>(scaleItem: T): T {
  if (scaleItem?.scaleType !== RATING) return scaleItem;
  const { scaleValue } = scaleItem;
  const asNumber = (value: unknown) => (typeof value === 'string' && isNumeric(value) ? Number(value) : value);
  if (typeof scaleValue === 'string') {
    const converted = asNumber(scaleValue);
    return converted === scaleValue ? scaleItem : { ...scaleItem, scaleValue: converted };
  }
  const accessor = (ratingsParameters as RatingScaleProfiles)[scaleItem.scaleName]?.accessor;
  if (!accessor || !isObject(scaleValue) || typeof scaleValue[accessor] !== 'string') return scaleItem;
  const converted = asNumber(scaleValue[accessor]);
  if (converted === scaleValue[accessor]) return scaleItem;
  return { ...scaleItem, scaleValue: { ...scaleValue, [accessor]: converted } };
}

function planParticipantScaleItem(
  { removePriorValues, participant, scaleItem: requestedItem }: ScaleItemWriteArgs,
  appends?: PlannedAppends,
) {
  const scaleItem = withNumericRating(requestedItem);
  if (!participant) {
    return { error: MISSING_PARTICIPANT };
  }

  if (!isValidScaleItem({ scaleItem }) || !scaleItem.scaleType || !scaleItem.eventType || !scaleItem.scaleName) {
    return { error: INVALID_SCALE_ITEM };
  }

  // Honour a `createdAt` already on the caller's scaleItem rather than stamping
  // over it. No new parameter is needed here — the caller already supplies the
  // object, so this is the same shape as `participantId ??= UUID()`.
  //
  // This is the ordering case that matters most: `participantScaleItem` and
  // `getScaleValues` sort a participant's scale timeItems by `createdAt` to
  // resolve the CURRENT rating. A rating recorded at a venue and synced later
  // must carry its own time or it sorts as though it happened at sync time —
  // and would wrongly supersede a rating actually set after it.
  //
  // Distinct from `scaleItem.scaleDate`, which is the date the rating APPLIES
  // to; `createdAt` is when it was recorded.
  const createdAt = scaleItem.createdAt ?? nowIso();

  const existing = participant.timeItems;
  // Borrowed participants can share a time-item array. A later plan must see
  // preceding proposed values when deciding whether a second append is needed.
  const pending = existing && appends?.get(existing);
  const view =
    existing && pending
      ? { participantId: participant.participantId, timeItems: existing.concat(pending) }
      : participant;
  const valueChanged = scaleValueDiffers(view, scaleItem);
  const itemType = [SCALE, scaleItem.scaleType, scaleItem.eventType, scaleItem.scaleName].join('.');
  const sharedScale = pending?.some((item) => item.itemType === itemType);
  const invalidDate =
    (valueChanged || sharedScale) &&
    typeof scaleItem.scaleDate === 'string' &&
    scaleItem.scaleDate !== '' &&
    !isValidDateString(scaleItem.scaleDate);

  if (valueChanged && invalidDate) return { error: INVALID_DATE };
  // For an invalid date the legacy refusal itself depends on equivalence. Make
  // the domain decision before any store, against the proposed history.
  if (!valueChanged && (!sharedScale || invalidDate)) {
    return { valueChanged, commit: existing == null ? planFieldWrite(participant, 'timeItems', []) : undefined };
  }
  const timeItem = definedAttributes({
    itemValue: scaleItem.scaleValue,
    itemDate: scaleItem.scaleDate,
    createdAt,
    itemType,
  });
  if (scaleItem.scaleId) timeItem.itemSubTypes = [scaleItem.scaleId];

  const append = planAppend(() => participant.timeItems!, timeItem);
  if (existing && !removePriorValues) {
    if (valueChanged) {
      if (pending) pending.push(timeItem);
      else appends?.set(existing, [timeItem]);
    }
    if (!sharedScale) return { valueChanged, commit: append };
    // Both outcomes have passed domain validation. The prior push can cast the
    // value, so only the installed history can decide if this push is needed.
    return {
      valueChanged,
      commit() {
        if (!scaleValueDiffers(participant, scaleItem)) return false;
        append();
        return true;
      },
    };
  }

  const retained = existing && removePriorValues ? existing.filter((item) => item.itemType !== itemType) : undefined;
  return {
    valueChanged,
    commit() {
      if (!existing) participant.timeItems = [];
      // An initializing setter can supply its own items. Preserve the legacy
      // filter, assignment, then push on the array that the setter installed.
      if (removePriorValues) {
        participant.timeItems = retained ?? participant.timeItems!.filter((item) => item.itemType !== itemType);
      }
      append();
    },
  };
}

function scaleValueDiffers(participant: Participant, scaleItem: ScaleItem) {
  const { scaleItem: current } = participantScaleItem({ participant, scaleAttributes: scaleItem });
  const empty = (value: unknown) => value == null || value === '';
  return (
    !(empty(current?.scaleValue) && empty(scaleItem.scaleValue)) &&
    JSON.stringify(current?.scaleValue) !== JSON.stringify(scaleItem.scaleValue)
  );
}

type ParticipantScaleMap = Partial<Record<string, ScaleItem[]>>;

function buildScaleItemsMap(
  scaleItemsWithParticipantIds: SetParticipantScaleItemsArgs['scaleItemsWithParticipantIds'],
) {
  const participantScaleItemsMap: ParticipantScaleMap = {};
  for (const item of scaleItemsWithParticipantIds) {
    const participantId = item?.participantId;
    if (Array.isArray(item?.scaleItems)) {
      for (const scaleItem of item.scaleItems) {
        if (isValidScaleItem({ scaleItem })) {
          if (!Array.isArray(participantScaleItemsMap[participantId])) {
            participantScaleItemsMap[participantId] = [];
          }
          participantScaleItemsMap[participantId].push(scaleItem);
        } else {
          return { error: INVALID_SCALE_ITEM };
        }
      }
    }
  }
  return participantScaleItemsMap;
}

function applyScaleItemsToParticipants({
  participants,
  participantScaleItemsMap,
  removePriorValues,
}: {
  participants: Participant[];
  participantScaleItemsMap: ParticipantScaleMap;
  removePriorValues?: boolean;
}) {
  let modificationsApplied = 0;
  const modifiedParticipants: Participant[] = [];

  // every item is checked before the first write: a refusal leaves every participant as it was
  const refusal = scaleItemsRefusal({ participants, participantScaleItemsMap });
  if (refusal) return { error: refusal, modificationsApplied, modifiedParticipants };

  for (const participant of participants) {
    const { participantId } = participant ?? {};
    if (Array.isArray(participantScaleItemsMap[participantId])) {
      for (const scaleItem of participantScaleItemsMap[participantId]) {
        // only a write that changed a value counts: a repeated or unchanged value is not a modification
        const result = addParticipantScaleItem({ participant, scaleItem, removePriorValues });
        if (!('valueChanged' in result) || !result.valueChanged) continue;
        if (!modifiedParticipants.includes(participant)) modifiedParticipants.push(participant);
        modificationsApplied++;
      }
    }
  }

  return { modificationsApplied, modifiedParticipants, error: undefined };
}

function scaleItemsRefusal({
  participants,
  participantScaleItemsMap,
}: {
  participants: Participant[];
  participantScaleItemsMap: ParticipantScaleMap;
}) {
  for (const participant of participants) {
    const { participantId, participantType } = participant ?? {};
    for (const scaleItem of participantScaleItemsMap[participantId] ?? []) {
      if (participantType === TEAM_PARTICIPANT && scaleItem?.eventType !== TEAM_EVENT) {
        return decorateResult({
          context: { participantId, scaleItem, participantType },
          info: 'Invalid participantType for eventType',
          result: { error: INVALID_SCALE_ITEM },
        });
      }
      const { scaleDate } = scaleItem ?? {};
      if (typeof scaleDate === 'string' && scaleDate !== '' && !isValidDateString(scaleDate)) {
        return decorateResult({ context: { participantId, scaleDate }, result: { error: INVALID_DATE } });
      }
    }
  }
  return undefined;
}

function addContextTimeItem({
  context,
  tournamentRecord,
}: Pick<SetParticipantScaleItemsArgs, 'context' | 'tournamentRecord'>) {
  if (!context) return;

  const { eventId, drawId, ...itemValue } = context;
  const itemSubTypes = itemValue.scaleAttributes?.scaleType && [itemValue.scaleAttributes.scaleType];
  if (!Object.keys(itemValue).length) return;

  const timeItem: any = {
    itemType: ADD_SCALE_ITEMS,
    itemValue,
  };
  if (itemSubTypes) timeItem.itemSubTypes = itemSubTypes;

  if (drawId || eventId) {
    const { drawDefinition, event } = findEvent({
      tournamentRecord,
      eventId,
      drawId,
    });

    if (drawId) {
      addDrawDefinitionTimeItem({ drawDefinition, timeItem });
    }
    if (eventId) {
      // naming the tournament announces the event's new timeItem with MODIFY_EVENT
      addEventTimeItem({ tournamentRecord, event, timeItem });
    }
  } else {
    addTournamentTimeItem({ tournamentRecord, timeItem });
  }
}
