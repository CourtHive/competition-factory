import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { indexed, positionsOf, scoreless } from './planShared';
import { buildTargetIndex } from '@Query/matchUp/targetIndex';
import { closedLoss, otherLossStands } from './placementClaims';
import { isDoubleExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeView, WinnerLoserSeat } from '../types';

// An independent hand BYE and the player another loser link placed
// beside it both stay put when this award is withdrawn.
function keepsIndirectSeat(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  award: HydratedMatchUp,
  indirect: WinnerLoserSeat,
  withdrawing: boolean,
) {
  if (indirect.matchUpId !== award.loserMatchUpId) return false;
  if (indirect.seat?.byeFromPropagation) return true;
  if (!withdrawing) return false;
  if (indirect.seat?.bye) return true;
  const receiver = indexed(view, indirect.matchUpId);
  const { inContextDrawMatchUps } = view;
  return (
    receiver &&
    inContextDrawMatchUps &&
    otherLossStands({ drawDefinition, inContextDrawMatchUps }, award, receiver, indirect.drawPosition)
  );
}

/** An award recorded by the source's own exit, with both original participants still
 * in place. The withdrawn seat must not already have sent either into the other structure. */
export function liveWinnerAward(
  view: OutcomeView,
  source: HydratedMatchUp,
  drawDefinition?: DrawDefinition,
  replacingSource = false,
) {
  const { inContextDrawMatchUps, targets } = view;
  if (!drawDefinition || !inContextDrawMatchUps || view.line || view.group) return undefined;
  if (
    !isDoubleExit(source.matchUpStatus) ||
    source.winningSide ||
    (!replacingSource && (!scoreless(source) || holdsReasons(source))) ||
    Object.keys(source.sideExitProvenance ?? {}).length
  )
    return undefined;
  const award = indexed(view, source.winnerMatchUpId);
  const [own, indirect] = targets.unwindLoserSeats?.map((level) => level.loserSeat) ?? [];
  if (!award?.winningSide || !own?.seat?.byeFromPropagation || !own.seat.bye || own.matchUpId !== source.loserMatchUpId)
    return undefined;
  // An individual withdrawal can drop the code on the carried exit.
  // The opposite player's own code and any hand-placed BYE stay theirs.
  const withdrawing = replacingSource && !view.isTeam;
  if (
    award.structureId !== source.structureId ||
    own.structureId === source.structureId ||
    !scoreless(award) ||
    (holdsReasons(award) && (!withdrawing || award.matchUpStatusCode || award.sideStatusCodes?.[award.winningSide]))
  )
    return undefined;
  if (indirect && !keepsIndirectSeat(view, drawDefinition, award, indirect, withdrawing)) return;
  const origin = award.sideExitProvenance?.[3 - award.winningSide];
  const status = source.matchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER;
  if (
    origin?.sourceMatchUpId !== source.matchUpId ||
    origin.previousMatchUpStatus !== source.matchUpStatus ||
    origin.matchUpStatus !== status ||
    award.matchUpStatus !== status
  )
    return undefined;
  const participantId = award.sides?.find((s) => s.sideNumber === award.winningSide)?.participantId;
  if (!participantId || positionsOf(award).length !== 1) return undefined;
  const { positionAssignments, error } = getPositionAssignments({ drawDefinition, structureId: own.structureId });
  const { 1: first, 2: second } = targets.sideParticipantIds;
  if (
    error ||
    !first ||
    !second ||
    first === second ||
    first === participantId ||
    second === participantId ||
    positionAssignments.some((p) => p.participantId === first || p.participantId === second)
  )
    return undefined;

  // A saved draw can be missing just one edge. Following the remaining ids alone
  // can stop before a linked release or omit the final's score reset.
  const targetIndex = buildTargetIndex(inContextDrawMatchUps);
  for (const matchUp of inContextDrawMatchUps) {
    if (matchUp.structureId !== source.structureId && matchUp.structureId !== own.structureId) continue;
    if (!matchUp.matchUpStatus) return undefined;
    const { targetMatchUps } = positionTargets({
      inContextDrawMatchUps,
      drawDefinition,
      targetIndex,
      asReferences: true,
      inContextMatchUp: matchUp,
      matchUpId: matchUp.matchUpId,
    });
    if (
      !targetMatchUps ||
      targetMatchUps.winnerMatchUp?.matchUpId !== matchUp.winnerMatchUpId ||
      // A BYE with a disabled seat keeps its stored link but has no live loser target.
      (targetMatchUps.loserMatchUp?.matchUpId !== matchUp.loserMatchUpId &&
        !(
          withdrawing &&
          !targetMatchUps.loserMatchUp &&
          closedLoss({ drawDefinition, inContextDrawMatchUps }, matchUp)
        ))
    )
      return undefined;
  }
  return { award, own, indirect, participantId };
}

export type LiveAward = NonNullable<ReturnType<typeof liveWinnerAward>>;
