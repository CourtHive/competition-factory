import { noteCourtRowWrite } from '@Mutate/matchUps/schedule/courtRows/courtRowLedger';
import { decorateResult } from '@Functions/global/decorateResult';

// constants
import { ErrorType, INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type SetFirstClassOrTimeItemArgs = {
  element: any;
  scheduleObject?: string;
  attribute: string;
  itemType: string;
  value: any;
  itemSubTypes?: string[];
  itemDate?: string;
  removePriorValues?: boolean;
  duplicateValues?: boolean;
};

function writeNativeFirstClass(element: any, scheduleObject: string, attribute: string, value: any) {
  if (value === undefined || value === null) {
    if (element[scheduleObject]) delete element[scheduleObject][attribute];
    return;
  }
  if (!element[scheduleObject]) element[scheduleObject] = {};
  element[scheduleObject][attribute] = value;
}

function stripTimeItemsByType(element: any, itemType: string) {
  if (Array.isArray(element.timeItems)) {
    element.timeItems = element.timeItems.filter((ti: any) => ti?.itemType !== itemType);
  }
}

function validateParams(params?: SetFirstClassOrTimeItemArgs): { error?: ErrorType } | null {
  if (typeof params !== 'object') return { error: MISSING_VALUE };
  if (!params.element || typeof params.element !== 'object') return { error: INVALID_VALUES };
  if (typeof params.attribute !== 'string' || !params.attribute) return { error: INVALID_VALUES };
  if (typeof params.itemType !== 'string' || !params.itemType) return { error: INVALID_VALUES };
  return null;
}

/**
 * Write helper for promoting schedule-related timeItems to first-class
 * attributes on a parent object (typically `matchUp.schedule.*`).
 *
 * Each write updates the attribute and removes stale time items of the same type.
 *
 * Use ONLY for schedule-style itemTypes whose semantic is last-write-wins
 * (SCHEDULED_DATE, SCHEDULED_TIME, ASSIGN_COURT, ASSIGN_VENUE, COURT_ORDER,
 * COURT_ANNOTATION, ALLOCATE_COURTS, TIME_MODIFIERS, HOME_PARTICIPANT_ID,
 * ASSIGN_OFFICIAL). Lifecycle items (`START_TIME / STOP_TIME / RESUME_TIME
 * / END_TIME`) MUST keep writing through `addTimeItem` directly because
 * `matchUpDuration()` consumes the ordered history.
 *
 * Read with {@link firstClassOrTimeItem} for symmetric semantics.
 */
export function setFirstClassOrTimeItem(params?: SetFirstClassOrTimeItemArgs): {
  success?: boolean;
  error?: ErrorType;
} {
  const stack = 'setFirstClassOrTimeItem';
  const validation = validateParams(params);
  if (validation) return decorateResult({ result: validation, stack });

  const { element, scheduleObject = 'schedule', attribute, itemType, value } = params as SetFirstClassOrTimeItemArgs;

  // a court row written is settled at the end of the engine call (settleCourtRows.ts)
  noteCourtRowWrite(element, scheduleObject, attribute);
  writeNativeFirstClass(element, scheduleObject, attribute, value);
  stripTimeItemsByType(element, itemType);
  return { ...SUCCESS };
}
