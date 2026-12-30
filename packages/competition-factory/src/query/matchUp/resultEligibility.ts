import { generateTieMatchUpScore } from '@Query/matchUp/tieMatchUpScore/generateTieMatchUpScore';
import { isExit } from '@Validators/isExit';

// constants and types
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';

// The player requirement on a line is separate from the presence of its teams.
export function linePlayersReady(count: number, requirePlayers: boolean, adHoc: boolean, status?: MatchUpStatusUnion) {
  return !requirePlayers || count === 2 || (count === 1 && (adHoc || isExit(status)));
}

// A decision outside the score can break a tie, but cannot supply the
// points or finish a line. Read the aggregate from the standing lines.
export function decidesLevelTeamMatch(
  score: Score | undefined,
  context: Parameters<typeof generateTieMatchUpScore>[0],
): boolean {
  const lines = context.matchUp.tieMatchUps;
  if (
    !lines?.length ||
    !lines.every(({ matchUpStatus }) => matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus))
  )
    return false;
  const { set, winningSide } = generateTieMatchUpScore(context);
  if (winningSide || !set || set.side1Score !== set.side2Score) return false;
  if (!score?.sets) return true;
  const [submitted] = score.sets;
  return (
    score.sets.length === 1 &&
    !submitted?.winningSide &&
    (submitted?.setNumber ?? 1) === 1 &&
    submitted?.side1Score === set.side1Score &&
    submitted.side2Score === set.side2Score
  );
}
