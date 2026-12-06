import { definedAttributes } from '@Tools/definedAttributes';
import { extensionsToAttributes } from '@Tools/makeDeepCopy';

import type { HydratedParticipant } from '@Types/hydrated';
import type { Entry } from '@Types/tournamentTypes';

type EventEntry = NonNullable<HydratedParticipant['events']>[number];
type EventEntryMap = Record<string, EventEntry>;

export function processEventEntry({
  convertExtensions,
  seedAssignments,
  participant,
  withSeeding,
  seedValue,
  eventId,
  ranking,
  entry,
}: {
  convertExtensions?: boolean;
  seedAssignments?: EventEntry['seedAssignments'];
  participant: { events: EventEntryMap | EventEntry[] };
  withSeeding?: boolean;
  seedValue?: EventEntry['seedValue'];
  eventId: string;
  ranking?: EventEntry['ranking'];
  entry: Entry;
}) {
  const { entryStatus, entryStage, entryPosition, extensions } = entry;

  const entryExtensions =
    extensions?.length && convertExtensions ? Object.assign({}, ...extensionsToAttributes(extensions ?? [])) : {};

  const attributes = Object.assign(entryExtensions, {
    entryPosition,
    entryStatus,
    entryStage,
    ranking,
    eventId,
  });
  // Entries are keyed by event ID during aggregation and converted to arrays after this step.
  (participant.events as EventEntryMap)[eventId] = definedAttributes(attributes, false, false, true);

  if (withSeeding) {
    if (seedAssignments) (participant.events as EventEntryMap)[eventId].seedAssignments = seedAssignments;
    // TODO(B10): A numeric zero seed is dropped even when the same entry retains a zero ranking.
    if (seedValue) (participant.events as EventEntryMap)[eventId].seedValue = seedValue;
  }
}
