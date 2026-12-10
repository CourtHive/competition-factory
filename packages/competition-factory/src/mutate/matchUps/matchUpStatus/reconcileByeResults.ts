import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';

// constants and types
import type { DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpsMap } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

/** a stored matchUp holding a result: a winner, a score with value, or a status other than `TO_BE_PLAYED` and `BYE` */
export function matchUpHoldsResult(matchUp?: MatchUp): boolean {
  return (
    !!matchUp?.winningSide ||
    !!checkScoreHasValue({ score: matchUp?.score }) ||
    (!!matchUp?.matchUpStatus && ![BYE, TO_BE_PLAYED].includes(matchUp.matchUpStatus))
  );
}

/**
 * THE PASS'S DETECTOR: the stored matchUps opposite a BYE (a hydrated side that is one) that hold a result, which
 * this pass makes the BYE they are. A TEAM line is not asked: its dual is, and the lines of a dual that is a BYE are
 * `reconcileByeDualLines`'. Left alone, and reported by `getDrawInconsistencies` (`BYE_WITH_RESULT`):
 *  - a matchUp whose `winningSide` names the BYE's side. A BYE that won was directed on as a winner, so its
 *    drawPosition stands in the next round beside the participant the BYE already advanced; making the matchUp a BYE
 *    again does not take that position back, and nothing here decides what it should take back where that round
 *    has played on;
 *  - a matchUp holding a carried or produced exit (`sideExitProvenance`), which `reconcileCarriesPastByes` carries
 *    past its BYE.
 */
export function byeMatchUpsHoldingResults({
  inContextDrawMatchUps,
  matchUpsMap,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  matchUpsMap: MatchUpsMap;
}): MatchUp[] {
  const stored = new Map((matchUpsMap.drawMatchUps ?? []).map((matchUp) => [matchUp.matchUpId, matchUp]));
  return inContextDrawMatchUps.flatMap((inContext) => {
    if (inContext.collectionId || !inContext.sides?.some((side) => side?.bye)) return [];
    const matchUp = stored.get(inContext.matchUpId);
    if (!matchUp || !matchUpHoldsResult(matchUp)) return [];
    const byeWon = inContext.sides.some((side) => side?.bye && side.sideNumber === matchUp.winningSide);
    const carried = Object.values(matchUp.sideExitProvenance ?? {}).some(Boolean);
    return byeWon || carried ? [] : [matchUp];
  });
}

/**
 * A MATCHUP OPPOSITE A BYE IS THE BYE. A call writing a result there is refused (`resultOppositeABye`), but a record
 * stored before 8.0.0 can hold one: a TEAM dual whose lines were scored beside the BYE took its status from their tally
 * (`IN_PROGRESS`, or `COMPLETED` won by the team present), and a scoring policy that did not require participants let
 * any result through. Once a call has settled, each such matchUp (`byeMatchUpsHoldingResults`) is written as a BYE is
 * placed (`setMatchUpStatusBYE`): `BYE`, no winner, no score, no status reasons; and announced. The participant
 * opposite already stands a round on (a BYE advances its opponent's position when it lands, and a result won by them
 * advanced them too), or `reconcileByeAdvancements` seats them. A dual's lines then lose their results with it
 * (`reconcileByeDualLines`, asked next).
 */
export function reconcileByeResults({
  tournamentRecord,
  drawDefinition,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  event?: Event;
}): void {
  if (!drawDefinition) return;
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  // the cheap read first: no stored matchUp holding a result beside a stored BYE
  if (!(matchUpsMap.drawMatchUps ?? []).some(matchUpHoldsResult)) return;
  const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ?? [];
  for (const matchUp of byeMatchUpsHoldingResults({ inContextDrawMatchUps, matchUpsMap })) {
    Object.assign(matchUp, { matchUpStatus: BYE, score: undefined, winningSide: undefined });
    for (const reason of ['matchUpStatusCode', 'sideStatusCodes'] as const) delete matchUp[reason];
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      eventId: event?.eventId,
      context: 'reconcileByeResults',
      drawDefinition,
      matchUp,
      event,
    });
  }
}
