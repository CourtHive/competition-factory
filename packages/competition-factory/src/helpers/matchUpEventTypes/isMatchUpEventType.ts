import { matchUpEventTypeMap } from './matchUpEventTypeMap';
import { isObject, isString } from '@Tools/objects';

export const isMatchUpEventType = (type?) => (params?: string | { matchUpType?: string } | null) => {
  const matchUpEventType =
    (isObject(params) && (params as { matchUpType?: string })?.matchUpType) || (isString(params) && params);
  // an omitted or unknown selector names no event type, so it matches nothing
  return matchUpEventType && matchUpEventTypeMap[type]?.includes(matchUpEventType);
};
