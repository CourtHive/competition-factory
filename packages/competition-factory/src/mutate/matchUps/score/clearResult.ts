import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';

/**
 * A matchUp with its result taken away: to be played, an optional empty score of its own, and no winner, format or exit origin.
 * A key with nothing to hold is removed, not left holding `undefined`, and the score is a new object every time, so
 * no two matchUps share one.
 */
export function clearResult(matchUp: MatchUp, keepUnscored = false): void {
  matchUp.matchUpStatus = TO_BE_PLAYED;
  if (keepUnscored && !matchUp.score) delete matchUp.score;
  else matchUp.score = { scoreStringSide1: '', scoreStringSide2: '' };
  delete matchUp.sideExitProvenance;
  delete matchUp.matchUpFormat;
  delete matchUp.winningSide;
}

/** Remove a result in place. The format, schedule and incoming seats belong to the match.
 * The time writer removes scoredTime, and the receipt writer withdraws the result's own origin. */
export function removeResult(matchUp: MatchUp): void {
  matchUp.matchUpStatus = TO_BE_PLAYED;
  delete matchUp.score;
  delete matchUp.winningSide;
  delete matchUp.matchUpStatusCode;
  delete matchUp.sideStatusCodes;
  omitUnsetResultFields(matchUp);
  omitUnsetLineUps(matchUp);
}

export function omitUnsetLineUps(matchUp: MatchUp): void {
  // Saved unassigned sides can still hold an own lineUp with no value.
  // Copy only those sides, as the projection can share them with the draw.
  if (matchUp.sides?.some((side) => side && side.lineUp === undefined && Object.hasOwn(side, 'lineUp'))) {
    matchUp.sides = matchUp.sides.map((side) => {
      if (!side || side.lineUp !== undefined) return side;
      const { lineUp: _lineUp, ...unassigned } = side;
      return unassigned;
    });
  }
}

/** A result written without a reset can inherit own keys holding undefined from an older record. */
export function omitUnsetResultFields(matchUp: MatchUp): void {
  if (matchUp.winningSide === undefined) delete matchUp.winningSide;
  if (matchUp.matchUpFormat === undefined) delete matchUp.matchUpFormat;
  if (matchUp.score === undefined) delete matchUp.score;
}
