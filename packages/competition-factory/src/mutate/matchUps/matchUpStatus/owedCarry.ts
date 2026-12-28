import { carriedExitStatus, exitReceiptSides, isPropagatedExit } from '@Helpers/drawTopology/sideExitProvenance';
import { matchUpHoldsBye } from '@Query/drawDefinition/getByeCrossings';
import { currentSideReceipts } from '@Query/matchUps/exitReceiptSides';
import { isAnyExit, isExit } from '@Validators/isExit';

// constants and types
import type { DrawDefinition, MatchUp } from '@Types/tournamentTypes';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { MatchUpsMap } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

export function carryCandidates(matchUpsMap: MatchUpsMap, carriedOn: Set<string>): MatchUp[] {
  return matchUpsMap.drawMatchUps.filter(
    (matchUp) => matchUp.matchUpStatus === BYE && !carriedOn.has(matchUp.matchUpId) && isPropagatedExit({ matchUp }),
  );
}

/**
 * THE PASS'S DETECTOR: the first carry past a BYE still owed, read from the draw, its map and its hydration. The pass
 * acts on it; v2's has-work predicate (`outcome/settleWork.ts`) asks it of the working view, so the two cannot drift.
 */
export function findOwedCarry({
  inContextDrawMatchUps,
  carriedOn = new Set(),
  drawDefinition,
  matchUpsMap,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  carriedOn?: Set<string>;
  matchUpsMap: MatchUpsMap;
}) {
  return carryCandidates(matchUpsMap, carriedOn)
    .map((byeMatchUp) => owedCarry({ byeMatchUp, inContextDrawMatchUps, drawDefinition, matchUpsMap }))
    .find(Boolean);
}

/** the carry a BYE matchUp still owes: one carrier, standing a round on in a matchUp that has recorded nothing */
function owedCarry({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
  byeMatchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  byeMatchUp: MatchUp;
}) {
  const inContextBye = inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === byeMatchUp.matchUpId);
  const current = currentSideReceipts(byeMatchUp, inContextBye, drawDefinition);
  const sides = exitReceiptSides(current);
  if (sides.length !== 1) return undefined;
  const entry = current?.[sides[0]];
  const carrierId = inContextBye?.sides?.find((side) => side.sideNumber === sides[0])?.participantId;
  if (!carrierId || !entry?.sourceMatchUpId || !inContextBye) return undefined;
  if (byeLeftByAHolder({ inContextBye, inContextDrawMatchUps, drawDefinition, matchUpsMap })) return undefined;
  // where the carrier now stands: the furthest round on in this structure. A BYE that lands beside them advances them
  // past every BYE waiting further on in the same cascade, so the matchUp a round on can itself be a BYE matchUp they
  // have already passed (census 20178071, FEED_IN_CHAMPIONSHIP 8/7: through `Consolation|1|2` and `2|2` into `3|1`)
  const reached = inContextDrawMatchUps
    .filter(
      (matchUp) =>
        matchUp.structureId === inContextBye.structureId &&
        (matchUp.roundNumber ?? 0) > (inContextBye.roundNumber ?? 0) &&
        matchUp.sides?.some((side) => side?.participantId === carrierId),
    )
    .sort((a, b) => (b.roundNumber ?? 0) - (a.roundNumber ?? 0))[0];
  // a matchUp to be PLAYED: nothing recorded, and no BYE in it — a carrier standing at another BYE is carried past it
  // by the forward rule once it is settled there, and is not this reconciliation's to chase
  if (
    !reached ||
    reached.winningSide ||
    reached.matchUpStatus === BYE ||
    isAnyExit(reached.matchUpStatus) ||
    reached.sides?.some((side) => side?.bye)
  )
    return undefined;
  return { byeMatchUp, carrierId, matchUpStatus: carriedExitStatus(entry), sourceMatchUpId: entry.sourceMatchUpId };
}

/**
 * THE BYE OPPOSITE IS A HOLDER'S, AND ITS EXIT IS STILL TO COME (the BYE stays; the exit
 * travels). A pending exit can advance its empty seat ahead of it as a reservation; when that seat then becomes a BYE
 * nobody can fill, the matchUp a round on holds the holder's BYE beside the carrier. It is not a BYE the carrier passes:
 * the held exit is sent on to that seat when the draw settles (`settleHeldExits`), and the two exits meet there (RULE
 * 4). Carried past it first, the carrier decided the matchUp beyond as well, and the convergence that followed left both
 * (census run 19, FEED_IN_CHAMPIONSHIP 16/14, 20833621: `Consolation|3|2`, and a later result refused after writing).
 */
function byeLeftByAHolder({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
  inContextBye,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  inContextBye: HydratedMatchUp;
  matchUpsMap: MatchUpsMap;
}): boolean {
  const byePositions = new Set((inContextBye.sides ?? []).filter((side) => side?.bye).map((side) => side.drawPosition));
  return inContextDrawMatchUps.some((feeder) => {
    if (feeder.winnerMatchUpId !== inContextBye.matchUpId) return false;
    if (!(feeder.drawPositions ?? []).some((drawPosition) => byePositions.has(drawPosition))) return false;
    if (feeder.winningSide || feeder.sides?.some((side) => side?.participantId)) return false;
    if (!matchUpHoldsBye({ drawDefinition, matchUp: feeder })) return false;
    const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === feeder.matchUpId);
    const receipts = currentSideReceipts(stored, feeder, drawDefinition);
    const [first] = exitReceiptSides(receipts);
    return !!first && isExit(receipts?.[first]?.matchUpStatus);
  });
}
