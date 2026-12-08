import { participantScaleItem } from './participantScaleItem';

// constants and types
import type { Event, Participant } from '@Types/tournamentTypes';
import type { ScaleItem } from '@Types/factoryTypes';
import { SEEDING } from '@Constants/scaleConstants';

export function getSeedValue({
  participant,
  drawId,
  event,
}: {
  participant?: Participant | null;
  drawId?: string;
  event?: Pick<Event, 'category' | 'eventId' | 'eventType'>;
}) {
  let seedValue: ScaleItem['scaleValue'];

  // without a participant there is no scale item to read
  if (!participant) return { seedValue };

  const { categoryName, ageCategoryCode } = event?.category ?? {};

  // Each candidate is tried in turn: a category name without a seeding scale falls through to its age code
  // before the event ID.
  const potentialScaleNames = [drawId, categoryName, ageCategoryCode, event?.eventId].filter(Boolean);

  for (const scaleName of potentialScaleNames) {
    const result = participantScaleItem({
      scaleAttributes: {
        eventType: event?.eventType,
        scaleType: SEEDING,
        scaleName,
      },
      participant,
    });

    if (result?.scaleItem) {
      seedValue = result.scaleItem.scaleValue;
      break;
    }
  }

  return { seedValue };
}
