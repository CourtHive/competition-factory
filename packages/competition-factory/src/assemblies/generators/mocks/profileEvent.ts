import type { MockEventProfile } from '@Types/mocksTypes';
import type { Event } from '@Types/tournamentTypes';

type ProfileEventValues = Pick<
  MockEventProfile,
  'surfaceCategory' | 'eventLevel' | 'eventType' | 'tieFormat' | 'category' | 'gender'
>;

/**
 * An event built from a profile, for the engine methods that take one: the same object, as an Event. A profile carries
 * its eventType, gender, eventLevel, surfaceCategory and category type as plain strings and its tieFormat as written,
 * which `addEvent` validates when the event is added.
 */
export function profileEvent(
  event: Omit<Partial<Event>, keyof ProfileEventValues> & ProfileEventValues & { eventId: string },
): Event {
  return event as Event;
}
