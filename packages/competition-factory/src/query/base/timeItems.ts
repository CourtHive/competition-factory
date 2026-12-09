import { findTournamentParticipant } from '@Acquire/findTournamentParticipant';
import { requireParams } from '@Helpers/parameters/requireParams';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { deriveElement } from './deriveElement';

// constants and types
import { DrawDefinition, Event, TimeItem, Tournament } from '@Types/tournamentTypes';
import { TOURNAMENT_RECORD, PARTICIPANT_ID } from '@Constants/attributeConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  INVALID_VALUES,
  MISSING_DRAW_ID,
  MISSING_EVENT,
  MISSING_TIME_ITEMS,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VALUE,
  NOT_FOUND,
} from '@Constants/errorConditionConstants';

type TimeItemResult = {
  timeItem?: TimeItem;
  /** with `returnPreviousValues`: the items of the same type the returned one superseded */
  previousItems?: TimeItem[];
  success?: boolean;
  code?: string;
  info?: unknown;
};

type TimeItemArgs = {
  returnPreviousValues?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  itemSubTypes?: string[];
  participantId?: string;
  itemType: string;
  event?: Event;
  element?: object;
};

export function getTimeItem(params: TimeItemArgs): TimeItemResult & ResultType {
  const { returnPreviousValues, itemSubTypes, itemType } = params;
  const element = deriveElement(params);
  if (element.error) return element;

  if (!itemType) return { error: MISSING_VALUE, info: 'itemType is required' };
  if (itemSubTypes && !Array.isArray(itemSubTypes)) return { error: INVALID_VALUES, context: { itemSubTypes } };
  // an element with no timeItems has no item to find, as one whose items do not match: neither is an error
  if (element.timeItems == null) return { info: NOT_FOUND };
  // a timeItems that is not a list is malformed input
  if (!Array.isArray(element.timeItems)) return { error: MISSING_TIME_ITEMS };

  const filteredSorted = element.timeItems
    .filter((timeItem: TimeItem | null | undefined) => timeItem?.itemType === itemType)
    .filter(
      (timeItem: TimeItem) =>
        !itemSubTypes?.length || itemSubTypes.some((subType) => timeItem?.itemSubTypes?.includes(subType)),
    )
    // chronological; an undated item ranks as the oldest, so any dated item is later than it
    .sort((a: TimeItem, b: TimeItem) => {
      const [aTime, bTime] = [itemTime(a), itemTime(b)];
      return aTime === bTime ? 0 : aTime - bTime;
    });

  const timeItem = makeDeepCopy(filteredSorted.pop(), false, true);

  if (timeItem) {
    const result = { timeItem, ...SUCCESS };
    // copies, like the current item, so editing them does not change the stored history
    if (returnPreviousValues) Object.assign(result, { previousItems: makeDeepCopy(filteredSorted, false, true) });
    return result;
  } else {
    return { info: NOT_FOUND };
  }
}

// What every element-specific lookup below returns: the item (and, on request, the items it superseded), or the
// info / error that explains why there is none.
type ElementTimeItemResult = ResultType & { timeItem?: TimeItem; previousItems?: TimeItem[] };

type GetDrawDefinitionTimeItemArgs = {
  returnPreviousValues?: boolean;
  drawDefinition: DrawDefinition;
  itemSubTypes?: string[];
  itemType: string;
};
export function getDrawDefinitionTimeItem({
  returnPreviousValues,
  drawDefinition,
  itemSubTypes,
  itemType,
}: GetDrawDefinitionTimeItemArgs): ElementTimeItemResult {
  if (!drawDefinition) return { error: MISSING_DRAW_ID };
  if (!drawDefinition.timeItems) return { info: NOT_FOUND };

  const { timeItem, previousItems, info } = getTimeItem({
    element: drawDefinition,
    returnPreviousValues,
    itemSubTypes,
    itemType,
  });
  return (timeItem && { timeItem, previousItems }) ?? { info };
}

type GetEventTimeItemArgs = {
  returnPreviousValues?: boolean;
  itemSubTypes?: string[];
  itemType: string;
  event: Event;
};
export function getEventTimeItem({
  returnPreviousValues,
  itemSubTypes,
  itemType,
  event,
}: GetEventTimeItemArgs): ElementTimeItemResult {
  if (!event) return { error: MISSING_EVENT };
  if (!event.timeItems) return { info: NOT_FOUND };

  const { timeItem, previousItems, info } = getTimeItem({
    returnPreviousValues,
    element: event,
    itemSubTypes,
    itemType,
  });
  return (timeItem && { timeItem, previousItems }) ?? { info };
}

type GetTournamentTimeItemArgs = {
  returnPreviousValues?: boolean;
  tournamentRecord: Tournament;
  itemSubTypes?: string[];
  itemType: string;
};
export function getTournamentTimeItem({
  returnPreviousValues,
  tournamentRecord,
  itemSubTypes,
  itemType,
}: GetTournamentTimeItemArgs): ElementTimeItemResult {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (!tournamentRecord.timeItems) return { info: NOT_FOUND };

  // the query's error (a malformed collection) is returned, not dropped
  const { timeItem, previousItems, info, error } = getTimeItem({
    element: tournamentRecord,
    returnPreviousValues,
    itemSubTypes,
    itemType,
  });
  if (error) return { error };
  return (timeItem && { timeItem, previousItems }) ?? { info };
}

type GetParticipantTimeItemArgs = {
  returnPreviousValues?: boolean;
  tournamentRecord: Tournament;
  itemSubTypes?: string[];
  participantId: string;
  itemType: string;
};
export function getParticipantTimeItem({
  returnPreviousValues,
  tournamentRecord,
  participantId,
  itemSubTypes,
  itemType,
}: GetParticipantTimeItemArgs): ElementTimeItemResult {
  const paramsCheck = requireParams({ tournamentRecord, participantId }, [TOURNAMENT_RECORD, PARTICIPANT_ID]);
  if (paramsCheck.error) return paramsCheck;

  const result = findTournamentParticipant({ tournamentRecord, participantId });
  if (result.error) return result;

  const { participant } = result;
  if (!participant?.timeItems) return { info: NOT_FOUND };

  const { timeItem, previousItems, info } = getTimeItem({
    element: result.participant,
    returnPreviousValues,
    itemSubTypes,
    itemType,
  });

  return (timeItem && { timeItem, previousItems }) ?? { info };
}

function itemTime(item: TimeItem): number {
  const value = item?.createdAt ? new Date(item.createdAt).getTime() : Number.NaN;
  return Number.isNaN(value) ? -Infinity : value;
}
