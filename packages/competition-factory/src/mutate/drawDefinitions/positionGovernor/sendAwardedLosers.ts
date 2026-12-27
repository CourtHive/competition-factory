import { plannedExitWrite } from '@Mutate/matchUps/matchUpStatus/plannedExitWrite';
import { directAwardedLosers } from '@Mutate/matchUps/matchUpStatus/settleForwardConsequences';
import { composeDrawMutation } from '@Mutate/drawDefinitions/composeThenWrite';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { isExit } from '@Validators/isExit';

// types
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';

type Seating = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  event?: Event;
};

/**
 * A POSITION ACTION THAT AWARDS AN EXIT SENDS ITS LOSER ON, AS FORWARD PLAY DOES.
 *
 * A WALKOVER or DEFAULTED recorded before the opponent arrived waits for them, with no winner. A placement can advance
 * somebody into it through BYEs: a participant replaced with a BYE beside a BYE, a BYE placed on an emptied seat, a
 * participant or alternate placed beside a run of BYEs. The arrival is awarded the exit, and the participant who exited
 * is that matchUp's loser. The placement wrote the award and stopped, so the loser was never sent over the matchUp's
 * loser link: the consolation seat stayed empty, and whoever already held the other seat waited for an opponent who
 * could not arrive (`STALLED_POSITION`, with nothing offered at the seat or the matchUp), or the seat took a BYE as if
 * the loser were nobody. The same results entered in the other order, placement first and exit second, send the loser
 * on. Found by randomized testing.
 *
 * So the exits waiting before the placement are noted, and each one the placement decided has its loser directed
 * (`directAwardedLosers`, the forward settle's own question about a decided matchUp's loser). A draw holding no waiting
 * exit, or no links, is placed exactly as before.
 */
/** whether any matchUp of the draw, linked or not, holds an exit recorded before its opponent arrived */
export function holdsWaitingExit(drawDefinition?: DrawDefinition): boolean {
  if (!drawDefinition) return false;
  const matchUps = getAllDrawMatchUps({ drawDefinition }).matchUps ?? [];
  return matchUps.some((matchUp) => isExit(matchUp.matchUpStatus) && !matchUp.winningSide);
}

export function waitingExitIds(drawDefinition?: DrawDefinition): Set<string> {
  if (!drawDefinition?.links?.length) return new Set();
  const matchUps = getAllDrawMatchUps({ drawDefinition }).matchUps ?? [];
  return new Set(
    matchUps
      .filter((matchUp) => isExit(matchUp.matchUpStatus) && !matchUp.winningSide)
      .map((matchUp) => matchUp.matchUpId),
  );
}

/** directs the loser of every exit in `waiting` that the placement has since decided */
export function sendAwardedLosers({
  tournamentRecord,
  drawDefinition,
  waiting,
  event,
}: Seating & { waiting: Set<string> }): ResultType | undefined {
  if (!drawDefinition || !waiting.size) return undefined;
  const matchUps = getAllDrawMatchUps({ drawDefinition }).matchUps ?? [];
  const matchUpIds = new Set(
    matchUps
      .filter((matchUp) => waiting.has(matchUp.matchUpId) && matchUp.winningSide)
      .map(({ matchUpId }) => matchUpId),
  );
  const directed = directAwardedLosers({
    writeExit: plannedExitWrite,
    tournamentRecord,
    drawDefinition,
    matchUpIds,
    event,
  });
  return directed?.error ? directed : undefined;
}

/**
 * `place`, then the loser of every waiting exit it awarded (`sendAwardedLosers`). Where the draw holds such an exit the
 * whole is composed on a working copy first and written only if it composed, so a refusal from either leaves the
 * record as it was.
 */
export function placeThenSettle<P extends Seating>(params: P, place: (params: P) => ResultType): ResultType {
  if (!waitingExitIds(params.drawDefinition).size) return place(params);
  return composeDrawMutation(params, (working: P) => {
    const waiting = waitingExitIds(working.drawDefinition);
    const placed = place(working);
    if (placed.error) return placed;
    const { tournamentRecord, drawDefinition, event } = working;
    return sendAwardedLosers({ tournamentRecord, drawDefinition, waiting, event }) ?? placed;
  });
}
