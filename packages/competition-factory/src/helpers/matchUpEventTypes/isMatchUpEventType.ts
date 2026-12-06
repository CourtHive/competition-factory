import { matchUpEventTypeMap } from './matchUpEventTypeMap';
import { isObject, isString } from '@Tools/objects';

export const isMatchUpEventType = (type?) => (params?: string | { matchUpType?: string } | null) => {
  const matchUpEventType =
    (isObject(params) && (params as { matchUpType?: string })?.matchUpType) || (isString(params) && params);
  // TODO(B10): An omitted event-type selector throws when a match type is supplied.
  return matchUpEventType && matchUpEventTypeMap[type].includes(matchUpEventType);
};
