import { matchUpEventTypeMap } from './matchUpEventTypeMap';
import { intersection } from '@Tools/arrays';
import { isString } from '@Tools/objects';

export function includesMatchUpEventType(types: unknown, matchUpEventType: unknown) {
  if (!Array.isArray(types) || !isString(matchUpEventType)) return false;
  return intersection(types, (matchUpEventTypeMap as Partial<Record<string, string[]>>)[matchUpEventType]).length;
}
