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

/** A result written without a reset can inherit own keys holding undefined from an older record. */
export function omitUnsetResultFields(matchUp: MatchUp): void {
  if (matchUp.winningSide === undefined) delete matchUp.winningSide;
  if (matchUp.matchUpFormat === undefined) delete matchUp.matchUpFormat;
  if (matchUp.score === undefined) delete matchUp.score;
}
