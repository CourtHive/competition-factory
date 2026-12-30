import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { isObject } from '@Tools/objects';

// constants and types
import type { Participant, TimeItem, Tournament } from '@Types/tournamentTypes';
import { SCALE, SEEDING } from '@Constants/scaleConstants';
import { PUBLIC } from '@Constants/timeItemConstants';

/**
 * The seeding scale names a published view withholds: an eventId or a drawId names the seeding of that event or
 * draw, and a participant's scale item under it tells the event, the draw and the seed. It is withheld until the
 * event's seeding is published: for the event when no draws are named, otherwise for the draws named. A scale name
 * the published seeding lists is published.
 *
 * A scale named for anything else (a category, a rating, a ranking) is not the seeding of an event, and is not read.
 */
export function getWithheldSeedingScaleNames({
  tournamentRecord,
  status = PUBLIC,
}: {
  tournamentRecord: Tournament;
  status?: string;
}): Set<string> {
  const withheld = new Set<string>();

  for (const event of tournamentRecord.events ?? []) {
    const publishedSeeding = getEventPublishStatus({ event, status })?.seeding;
    const { seedingScaleNames, stageSeedingScaleNames } = publishedSeeding ?? {};
    const publishedDrawIds = publishedSeeding?.drawIds ?? [];
    // stored as a map; a record written by an earlier version may hold a list
    const namedScales = isObject(seedingScaleNames) ? Object.values(seedingScaleNames) : (seedingScaleNames ?? []);
    const publishedNames = new Set<unknown>([...Object.values(stageSeedingScaleNames ?? {}), ...namedScales]);

    const published = (scaleName: string, forDraw: boolean) =>
      !!publishedSeeding?.published &&
      (publishedNames.has(scaleName) ||
        (forDraw ? !publishedDrawIds.length || publishedDrawIds.includes(scaleName) : !publishedDrawIds.length));

    if (!published(event.eventId, false)) withheld.add(event.eventId);
    const flights = getFlightProfile({ event }).flightProfile?.flights ?? [];
    for (const { drawId } of [...(event.drawDefinitions ?? []), ...flights]) {
      if (drawId && !published(drawId, true)) withheld.add(drawId);
    }
  }

  return withheld;
}

/** the name of a seeding scale item (`SCALE.SEEDING.<eventType>.<scaleName>`); undefined for any other time item */
function seedingScaleName({ itemType }: TimeItem): string | undefined {
  const [scale, scaleType, , ...nameSegments] = itemType?.split('.') ?? [];
  return scale === SCALE && scaleType === SEEDING ? nameSegments.join('.') : undefined;
}

/**
 * The record as a published view reads its participants: without the seeding scale items of events and draws whose
 * seeding is not published. A participant with none of them is the stored participant, and a record with none of them
 * the record itself.
 */
export function withPublishedSeedingScales(tournamentRecord: Tournament): Tournament {
  const withheld = getWithheldSeedingScaleNames({ tournamentRecord });
  if (!withheld.size) return tournamentRecord;

  // a scale name may carry a modifier after the id it is named for
  const isWithheld = (timeItem: TimeItem) => {
    const scaleName = seedingScaleName(timeItem);
    if (scaleName === undefined) return false;
    if (withheld.has(scaleName)) return true;
    const segments = scaleName.split('.');
    return segments.some((_, index) => index > 0 && withheld.has(segments.slice(0, index).join('.')));
  };

  let changed = false;
  const participants = (tournamentRecord.participants ?? []).map((participant: Participant) => {
    if (!participant?.timeItems?.some(isWithheld)) return participant;
    changed = true;
    return { ...participant, timeItems: participant.timeItems.filter((timeItem) => !isWithheld(timeItem)) };
  });

  return changed ? { ...tournamentRecord, participants } : tournamentRecord;
}
