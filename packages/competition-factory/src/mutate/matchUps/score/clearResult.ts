import { getSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';

// constants and types
import { TEAM } from '@Constants/matchUpTypes';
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
export function removeResult(matchUp: MatchUp, ownClear: boolean): void {
  const hadResult = !!matchUp.winningSide || !!matchUp.score || matchUp.matchUpStatus !== TO_BE_PLAYED;
  matchUp.matchUpStatus = TO_BE_PLAYED;
  delete matchUp.score;
  delete matchUp.winningSide;
  delete matchUp.matchUpStatusCode;
  delete matchUp.sideStatusCodes;
  omitUnsetResultFields(matchUp);
  omitUnsetLineUps(matchUp);
  // A line retally can also write TO_BE_PLAYED. Only clearing the
  // dual itself undoes its own first-round side preparation.
  if (ownClear && hadResult) restoreUnplayedDualSides(matchUp, true);
}

// A first-round dual starts with numbered sides once a team is assigned.
// A tally adds the two position fields even when there is no line-up.
// Keep any director data, including line-ups and a custom display order.
export function restoreUnplayedDualSides(matchUp: MatchUp, occupied: boolean) {
  const { sides, drawPositions } = matchUp;
  if (matchUp.matchUpType !== TEAM || matchUp.roundNumber !== 1 || matchUp.matchUpStatus !== TO_BE_PLAYED) return;
  if (
    sides?.length !== 2 ||
    drawPositions?.filter(Boolean).length !== 2 ||
    !sides.every(
      (side, index) =>
        side?.sideNumber === index + 1 &&
        'displaySideNumber' in side &&
        'drawPosition' in side &&
        side.displaySideNumber === side.sideNumber &&
        !!side.drawPosition &&
        side.drawPosition === getSideDrawPosition({ matchUp: { drawPositions }, sideNumber: side.sideNumber }) &&
        Object.keys(side).length === 3,
    )
  )
    return;
  if (occupied) matchUp.sides = sides.map(({ sideNumber }) => ({ sideNumber }));
  else delete matchUp.sides;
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
