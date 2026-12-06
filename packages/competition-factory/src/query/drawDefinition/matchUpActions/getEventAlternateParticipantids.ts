import { eligibleEntryStage } from '@Query/drawDefinition/positionActions/getValidAlternatesAction';
import { getParticipantId } from '@Functions/global/extractors';

// constants and types
import { ALTERNATE } from '@Constants/entryStatusConstants';
import type { Entry } from '@Types/tournamentTypes';

export function getEventAlternateParticipantIds({ eventEntries, structure }) {
  // TODO(B10): An alternate entry with no structure reaches the stage lookup and throws.
  const eligibleAlternate = (entry: Entry) =>
    entry.entryStatus === ALTERNATE && eligibleEntryStage({ structure, entry });
  const entryPositionSort = (a: Pick<Entry, 'entryPosition'>, b: Pick<Entry, 'entryPosition'>) =>
    (a.entryPosition || Infinity) - (b.entryPosition || Infinity);

  return eventEntries.filter(eligibleAlternate).sort(entryPositionSort).map(getParticipantId);
}
