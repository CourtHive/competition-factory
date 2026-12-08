import { eligibleEntryStage } from '@Query/drawDefinition/positionActions/getValidAlternatesAction';
import { getParticipantId } from '@Functions/global/extractors';

// constants and types
import { ALTERNATE } from '@Constants/entryStatusConstants';
import type { Entry } from '@Types/tournamentTypes';

export function getEventAlternateParticipantIds({ eventEntries, structure }) {
  // eligibility is judged against a structure's stage; without a structure no alternate is eligible
  if (!structure) return [];
  const eligibleAlternate = (entry: Entry) =>
    entry.entryStatus === ALTERNATE && eligibleEntryStage({ structure, entry });
  const entryPositionSort = (a: Pick<Entry, 'entryPosition'>, b: Pick<Entry, 'entryPosition'>) =>
    (a.entryPosition || Infinity) - (b.entryPosition || Infinity);

  return eventEntries.filter(eligibleAlternate).sort(entryPositionSort).map(getParticipantId);
}
