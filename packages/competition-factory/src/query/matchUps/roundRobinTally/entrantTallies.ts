import { checkInitializeParticipant } from './getParticipantResults';
import { calculatePercentages } from './calculatePercentages';

// constants and types
import type { PositionAssignment, TallyResult } from '@Types/tournamentTypes';
import type { RoundRobinTallyPolicy } from '@Types/roundRobinTallyPolicy';

type EntrantTalliesArgs = {
  participantResults: { [participantId: string]: TallyResult };
  positionAssignments: PositionAssignment[];
  tallyPolicy?: RoundRobinTallyPolicy;
  matchUpFormat?: string;
};

/**
 * AN AD HOC ROSTER TALLIES EVERY ENTRANT. The tally of a structure's matchUps names only the participants with a decided
 * matchUp; every other participant on the roster (one who has not played, or whose matchUps are all undecided) is
 * given the 0–0 tally a participant with no results has, so a clear writes back exactly what the roster held before
 * the score. Those added carry no ordering (`provisionalOrder`, `GEMscore`): the order is of the participants who
 * have results, as it was before every entrant was tallied.
 */
export function withEntrantTallies({
  participantResults,
  positionAssignments,
  matchUpFormat,
  tallyPolicy,
}: EntrantTalliesArgs): { [participantId: string]: TallyResult } {
  const unplayed = positionAssignments
    .map(({ participantId }) => participantId)
    .filter((participantId): participantId is string => !!participantId && !participantResults[participantId]);
  if (!unplayed.length) return participantResults;

  // keyed by participantId, which arrives from records: a null prototype makes "__proto__" an ordinary key
  const zeros = Object.create(null);
  for (const participantId of unplayed) checkInitializeParticipant(zeros, participantId);
  calculatePercentages({
    participantResults: zeros,
    groupingTotal: undefined,
    matchUpFormat,
    tallyPolicy,
    totalGames: 0,
    totalSets: 0,
    perPlayer: 0,
  });

  const combined = Object.create(null);
  Object.assign(combined, participantResults);
  for (const participantId of unplayed) combined[participantId] = { ...zeros[participantId] };
  return combined;
}
