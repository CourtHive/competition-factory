// constants and types
import { DOUBLES_EVENT, HYBRID_EVENT, SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { INVALID_EVENT_TYPE, type ErrorType } from '@Constants/errorConditionConstants';
import type { EventTypeUnion } from '@Types/tournamentTypes';

/** The EventTypeEnum members, in enum order. */
export const VALID_EVENT_TYPES: readonly string[] = [SINGLES_EVENT, DOUBLES_EVENT, TEAM_EVENT, HYBRID_EVENT];
const VALID = new Set<unknown>(VALID_EVENT_TYPES);

/** an EventTypeEnum member */
export const isEventType = (eventType: unknown): eventType is EventTypeUnion => VALID.has(eventType);

export type EventTypeRefusal = { error: ErrorType; context: { eventType: unknown; validEventTypes: string[] } };

/**
 * An eventType a caller supplies must be an EventTypeEnum member. Anything else was stored as given, and every reader
 * that switches on eventType then treated the event as none of them. Absent (`undefined`) is not judged here: each
 * caller decides whether it takes a default or is required.
 */
export function eventTypeRefusal(eventType: unknown): EventTypeRefusal | undefined {
  if (eventType === undefined || VALID.has(eventType)) return undefined;
  return { error: INVALID_EVENT_TYPE, context: { eventType, validEventTypes: [...VALID_EVENT_TYPES] } };
}
