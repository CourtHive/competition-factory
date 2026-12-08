import { decorateResult } from '@Functions/global/decorateResult';
import { getParticipantId } from '@Functions/global/extractors';

// constants and types
import { DUPLICATE_VALUE, INVALID_PARTICIPANT_ID, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { STRUCTURE_SELECTED_STATUSES } from '@Constants/entryStatusConstants';
import type { EntryStatusUnion, Entry, StageTypeUnion } from '@Types/tournamentTypes';
import { MAIN } from '@Constants/drawDefinitionConstants';
import { ResultType } from '@Types/factoryTypes';

type ParticipantSelectionArgs = {
  drawDefinition?: { entries?: (Pick<Entry, 'participantId' | 'entryStage'> & { entryStatus?: string })[] };
  participantIds?: string[];
  restrictEntryStatus?: boolean;
  targetStage?: StageTypeUnion;
  roundsCount?: number;
  restrictRoundsCount?: boolean;
  enableDoubleRobin?: boolean;
};

export function getParticipantIds(params: ParticipantSelectionArgs): ResultType & { participantIds?: string[] } {
  let { participantIds } = params;
  // When a targetStage is provided (e.g., the structure being generated), only include
  // entries for that stage. Entries without an entryStage default to MAIN.
  const targetStage = params.targetStage;
  const enteredParticipantIds =
    params.drawDefinition?.entries
      ?.filter((entry) => {
        const entryStatus = entry.entryStatus as EntryStatusUnion;
        if (params.restrictEntryStatus && !STRUCTURE_SELECTED_STATUSES.includes(entryStatus)) return false;
        if (targetStage) {
          const entryStage = entry.entryStage ?? MAIN;
          if (entryStage !== targetStage) return false;
        }
        return true;
      })
      .map(getParticipantId) ?? [];

  if (participantIds) {
    // an entrant named twice would be paired twice in one round, so the request is refused
    const requested = participantIds;
    const duplicateParticipantIds = requested.filter((id, i) => requested.indexOf(id) !== i);
    if (duplicateParticipantIds.length)
      return decorateResult({
        result: { error: DUPLICATE_VALUE },
        info: { duplicateParticipantIds: [...new Set(duplicateParticipantIds)] },
      });

    // ensure all participantIds are in drawDefinition.entries
    const invalidParticipantIds = participantIds.filter(
      (participantId) => !enteredParticipantIds?.includes(participantId),
    );

    if (invalidParticipantIds?.length)
      return decorateResult({
        result: { error: INVALID_PARTICIPANT_ID },
        info: { invalidParticipantIds },
      });
  } else {
    // a participant entered in more than one stage would be paired twice in one round: refused, as a repeated request is
    const repeated = enteredParticipantIds.filter((id, i) => enteredParticipantIds.indexOf(id) !== i);
    if (repeated.length)
      return decorateResult({
        result: { error: DUPLICATE_VALUE },
        info: { duplicateParticipantIds: [...new Set(repeated)] },
      });
    participantIds = enteredParticipantIds;
  }

  // a full round robin takes n - 1 rounds, or n when the count is odd (each entrant sits out one round); none for none
  const count = participantIds.length;
  const robinRounds = count % 2 ? count : Math.max(count - 1, 0);
  // a roundsCount of 0 is a value (no rounds), within every limit below
  if (
    params.roundsCount != null &&
    params.restrictRoundsCount !== false &&
    params.roundsCount > robinRounds &&
    (!params.enableDoubleRobin || params.roundsCount > robinRounds * 2)
  ) {
    return { error: INVALID_VALUES, info: 'Not enough participants for roundsCount' };
  }

  if (params.roundsCount != null && params.restrictRoundsCount !== false && params.roundsCount > 31) {
    return { error: INVALID_VALUES, info: 'roundsCount must be less than 32' };
  }

  return { participantIds };
}
