import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { generateTieMatchUpScore } from './generateTieMatchUpScore';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { linesHoldResult } from './linesHoldResult';
import { isDoubleExit } from '@Validators/isExit';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';

/**
 * The winner and score a dual's lines give it when its auto-calc is enabled. An explicit double exit withdraws both
 * teams and keeps the score allowed by the requested status.
 *
 * A DUAL WHOSE LINES HOLD NO RESULT PROJECTS NO SCORE (`unscored`). Its tally reads 0-0, and written as the dual's
 * score it left a dual to be played carrying 0-0, where a dual never touched holds none. Its score is removed instead,
 * as a line's tally removes it when it leaves the dual with no result (`updateTieMatchUpScore`).
 */
export function projectTeamOutcome(
  args: Parameters<typeof generateTieMatchUpScore>[0],
  request: { matchUpStatus?: MatchUpStatusUnion; score?: Score },
): { missingTeams: boolean; projectedWinningSide?: number; score?: Score; unscored?: true } {
  const missingTeams = !bothTeamsAssigned(args);
  if (isDoubleExit(request.matchUpStatus))
    return { missingTeams, projectedWinningSide: undefined, score: request.score };
  const { winningSide, scoreStringSide1, scoreStringSide2, set } = generateTieMatchUpScore(args);
  if (!winningSide && !linesHoldResult(args.matchUp.tieMatchUps))
    return { missingTeams, projectedWinningSide: undefined, score: undefined, unscored: true };
  return {
    missingTeams,
    projectedWinningSide: winningSide,
    score: { scoreStringSide1, scoreStringSide2, sets: set ? [set] : [] },
  };
}

/** A line-up can exist before the participant arrives. Read bracket seats from their draw assignments. */
function bothTeamsAssigned({ matchUp, structure, drawDefinition }: Parameters<typeof generateTieMatchUpScore>[0]) {
  const seats = isAdHoc({ structure })
    ? [1, 2].map((number) => matchUp.sides?.find((side) => side.sideNumber === number))
    : bracketSeats({ matchUp, structure, drawDefinition });
  const [first, second] = seats;
  return (
    !!first?.participantId &&
    !!second?.participantId &&
    !isBye(first) &&
    !isBye(second) &&
    first.participantId !== second.participantId
  );
}

/** only a hydrated side or a position assignment can be a bye; a stored side has no such flag */
function isBye(seat: object) {
  return 'bye' in seat && !!seat.bye;
}

function bracketSeats({ matchUp, structure, drawDefinition }: Parameters<typeof generateTieMatchUpScore>[0]) {
  if (matchUp.drawPositions?.length !== 2) return [];
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structure });
  return matchUp.drawPositions.map((position) => positionAssignments.find((seat) => seat.drawPosition === position));
}
