import { participantScaleItem } from './participantScaleItem';

// constants
import { SEEDING } from '@Constants/scaleConstants';

export function getSeedValue({ participant, drawId, event }) {
  let seedValue;

  const { categoryName, ageCategoryCode } = event?.category ?? {};

  // TODO(B10): When the category name has no seeding scale, its age code is skipped in favor of the event ID.
  const potentialScaleNames = [drawId, categoryName || ageCategoryCode, event?.eventId].filter(Boolean);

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
