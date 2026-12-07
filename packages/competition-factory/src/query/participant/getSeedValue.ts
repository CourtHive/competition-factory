import { participantScaleItem } from './participantScaleItem';

// constants
import { SEEDING } from '@Constants/scaleConstants';

export function getSeedValue({ participant, drawId, event }) {
  let seedValue;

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
