import { matchUpEventTypeMap } from './matchUpEventTypeMap';
import { isObject, isString } from '@Tools/objects';

export const isMatchUpEventType =
  (type?: string) =>
  (params?: string | { matchUpType?: string } | null): boolean => {
    const matchUpEventType =
      (isObject(params) && (params as { matchUpType?: string })?.matchUpType) || (isString(params) && params);
    // the map's own keys only: a type that is not one of them names no event type
    const eventTypes: string[] | undefined =
      type !== undefined && Object.hasOwn(matchUpEventTypeMap, type)
        ? matchUpEventTypeMap[type as keyof typeof matchUpEventTypeMap]
        : undefined;
    // an omitted or unknown selector names no event type, so it matches nothing
    return !!matchUpEventType && !!eventTypes?.includes(matchUpEventType);
  };
