import { noScoreSubmitted } from '@Query/matchUp/isClearOutcome';
import { isActiveMatchUp } from '@Query/matchUp/activeMatchUp';

// constants and types
import {
  ABANDONED,
  CANCELLED,
  DEFAULTED,
  IN_PROGRESS,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUp } from '@Types/tournamentTypes';

/** Whether the lines put an undecided team match in progress. A cancelled line or a dead rubber alone does not. */
export const linesInPlay = (tieMatchUps?: MatchUp[]) => !!isActiveMatchUp({ matchUpStatus: TO_BE_PLAYED, tieMatchUps });

/**
 * A line two seated teams have played holds both of them in their match, also where an exit carried there decides it:
 * taking one out would erase the line, or leave it to a team that did not play it.
 */
export function heldByPlayedLine(matchUp?: Pick<HydratedMatchUp, 'tieMatchUps' | 'sides'>): boolean {
  if (!matchUp?.tieMatchUps?.length) return false;
  const teams = matchUp.sides?.filter((side) => side?.participantId ?? side?.participant?.participantId) ?? [];
  return teams.length === 2 && linesInPlay(matchUp.tieMatchUps);
}

// A called-off line has no winner. A walkover or default names the side awarded the line.
export function unplayedLine({
  matchUpStatus,
  winningSide,
  score,
}: Partial<Pick<MatchUp, 'matchUpStatus' | 'winningSide' | 'score'>>) {
  if (!noScoreSubmitted(score)) return false;
  return winningSide
    ? matchUpStatus === WALKOVER || matchUpStatus === DEFAULTED
    : matchUpStatus === CANCELLED || matchUpStatus === ABANDONED;
}

export const teamsSeated = (match: HydratedMatchUp) =>
  [1, 2].every((number) => match.sides?.some((side) => side?.sideNumber === number && side.participantId));

// Calling off an unassigned line can start a 0-0 tally. Neither that
// tally nor the line depends on either team staying in its seat.
export function onlyUnassignedCallOffs(match?: HydratedMatchUp): boolean {
  if (!match?.tieMatchUps?.length || match.winningSide || match.sideExitProvenance) return false;
  if (!teamsSeated(match)) return false;
  if (match.matchUpStatus !== TO_BE_PLAYED && match.matchUpStatus !== IN_PROGRESS) return false;
  const { score } = match;
  if (match.matchUpStatus === IN_PROGRESS) {
    if (match.disableAutoCalc || match._disableAutoCalc) return false;
    const first = score?.sets?.[0];
    if (score?.sets?.length !== 1 || first?.side1Score !== 0 || first.side2Score !== 0) return false;
    if (
      score.scoreStringSide1 !== '0-0' ||
      score.scoreStringSide2 !== '0-0' ||
      score.side1PointScore != null ||
      score.side2PointScore != null
    )
      return false;
  } else if (!noScoreSubmitted(score)) return false;
  let calledOff = false;
  let started = false;
  for (const line of match.tieMatchUps) {
    if (line.winningSide || !noScoreSubmitted(line.score) || line.sideExitProvenance) return false;
    if (!line.matchUpStatus || line.matchUpStatus === TO_BE_PLAYED) continue;
    if (line.matchUpStatus !== CANCELLED && line.matchUpStatus !== ABANDONED) return false;
    if (line.sides?.some((side) => side.participantId || side.participant?.participantId)) return false;
    calledOff = true;
    if (line.matchUpStatus === ABANDONED) started = true;
  }
  return match.matchUpStatus === IN_PROGRESS ? started : calledOff;
}
