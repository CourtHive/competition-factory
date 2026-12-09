import { eligibleEntryStage } from '@Query/drawDefinition/positionActions/getValidAlternatesAction';
import { getParticipantId } from '@Functions/global/extractors';

// constants and types
import { ALTERNATE } from '@Constants/entryStatusConstants';
import type { Entry } from '@Types/tournamentTypes';

/** What is read of an entry: who it is for, its status and stage, and its place in the order of alternates. */
type AlternateCandidate = Pick<Entry, 'participantId' | 'entryPosition'> & {
  entryStatus?: string;
  entryStage?: string;
};

export function getEventAlternateParticipantIds({
  eventEntries,
  structure,
}: {
  eventEntries: AlternateCandidate[];
  // only the stage is read
  structure?: { stage?: string; stageSequence?: number };
}) {
  // eligibility is judged against a structure's stage; without a structure no alternate is eligible
  if (!structure) return [];
  const eligibleAlternate = (entry: AlternateCandidate) =>
    entry.entryStatus === ALTERNATE && eligibleEntryStage({ structure, entry });
  const entryPositionSort = (a: Pick<Entry, 'entryPosition'>, b: Pick<Entry, 'entryPosition'>) =>
    (a.entryPosition || Infinity) - (b.entryPosition || Infinity);

  return eventEntries.filter(eligibleAlternate).sort(entryPositionSort).map(getParticipantId);
}
