import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { decorateResult } from '@Functions/global/decorateResult';

// constants and types
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import type { DrawDefinition, MatchUp, Structure } from '@Types/tournamentTypes';
import { WINNER } from '@Constants/drawDefinitionConstants';
import type { ResultType } from '@Types/factoryTypes';

/** the reason a refusal gives for the BYE already beside the seat (`byeBesideByeRefusal`) */
export const BYE_BESIDE_BYE = 'BYE_BESIDE_BYE';

type ByeBesideByeArgs = {
  drawDefinition: DrawDefinition;
  byeDrawPositions: number[];
  structure: Structure;
  drawPosition: number;
};

/**
 * Whether a BYE at `drawPosition` would meet a BYE in a matchUp whose winner crosses a WINNER link into another
 * structure. Such a matchUp has nobody to send across the link, so the seat it owes in the target structure is never
 * filled. In a PAGE_PLAYOFF, a BYE at a Qualifier 1 seat beside a BYE left the Final waiting for an opponent who
 * could never arrive (STALLED_POSITION once the other side was played), or was refused once Qualifier 2 had no open
 * seat left for the second loser BYE (ERR_EXISTING_POSITION_ASSIGNMENT); the same holds for the Eliminator, whose
 * winner goes to Qualifier 2. Found by randomized testing. `positionActions` does not offer ASSIGN_BYE at such a seat,
 * and the writers refuse it (`byeBesideByeRefusal`).
 */
export function byeBesideByeAcrossWinnerLink(params: ByeBesideByeArgs): boolean {
  return !!byeOpponentAcrossWinnerLink(params);
}

/** the matchUp feeding a WINNER link that holds `drawPosition`, and its opponent seat when that seat is a BYE */
function byeOpponentAcrossWinnerLink({
  byeDrawPositions,
  drawDefinition,
  drawPosition,
  structure,
}: ByeBesideByeArgs): { matchUp: MatchUp; opponent: number } | undefined {
  const sourceRounds = new Set(
    (drawDefinition.links ?? [])
      .filter((link) => link.linkType === WINNER && link.source?.structureId === structure.structureId)
      .map((link) => link.source.roundNumber),
  );
  if (!sourceRounds.size) return undefined;
  const matchUp = matchUpsOf(structure)?.find(
    (candidate) => sourceRounds.has(candidate.roundNumber) && candidate.drawPositions?.includes(drawPosition),
  );
  const opponent = matchUp?.drawPositions?.find((position) => position && position !== drawPosition);
  return matchUp && opponent && byeDrawPositions.includes(opponent) ? { matchUp, opponent } : undefined;
}

/**
 * A BYE placed by a direct call at a seat beside a BYE, where that matchUp's winner crosses a WINNER link, is refused
 * before anything is written: the same seats `positionActions` does not offer ASSIGN_BYE at
 * (`byeBesideByeAcrossWinnerLink`). The refusal is CONTRADICTORY_POSITION_ACTION, and `context.byeBesideBye` names the
 * BYE already there (`structureId`, `matchUpId`, `roundNumber`, `roundPosition`, `drawPosition`). The draw's BYEs are
 * read from the structure, or given as `byeDrawPositions` where a swap moves one.
 */
export function byeBesideByeRefusal({
  byeDrawPositions,
  drawDefinition,
  drawPosition,
  structure,
  stack,
}: Omit<ByeBesideByeArgs, 'byeDrawPositions'> & { byeDrawPositions?: number[]; stack: string }):
  ResultType | undefined {
  const byes =
    byeDrawPositions ??
    (positionAssignmentsOf(structure) ?? []).filter((seat) => seat.bye).map((seat) => seat.drawPosition);
  if (byes.includes(drawPosition)) return undefined; // the seat is a BYE already: nothing is placed
  const found = byeOpponentAcrossWinnerLink({ byeDrawPositions: byes, drawDefinition, drawPosition, structure });
  if (!found) return undefined;
  const { matchUp, opponent } = found;
  const byeBesideBye = {
    reason: BYE_BESIDE_BYE,
    structureId: structure.structureId,
    matchUpId: matchUp.matchUpId,
    roundNumber: matchUp.roundNumber,
    roundPosition: matchUp.roundPosition,
    drawPosition: opponent,
  };
  return decorateResult({
    result: { error: CONTRADICTORY_POSITION_ACTION },
    info: 'a BYE beside a BYE leaves nobody to send across the WINNER link',
    context: { mustClear: [], byeBesideBye },
    stack,
  });
}

/**
 * A swap moves a BYE to the other seat when exactly one of the two holds a BYE. It is refused, as a BYE placed there
 * is (`byeBesideByeRefusal`), when the BYE would arrive beside another BYE in a matchUp whose winner crosses a WINNER
 * link. `positionActions` does not offer such a swap.
 */
export function swapByeBesideByeRefusal({
  drawDefinition,
  drawPositions,
  structure,
  stack,
}: {
  drawDefinition: DrawDefinition;
  drawPositions: number[];
  structure: Structure;
  stack: string;
}): ResultType | undefined {
  const byes = (positionAssignmentsOf(structure) ?? []).filter((seat) => seat.bye).map((seat) => seat.drawPosition);
  const moving = drawPositions.filter((position) => byes.includes(position));
  if (moving.length !== 1) return undefined;
  const [from] = moving;
  const to = drawPositions.find((position) => position !== from);
  if (!to) return undefined;
  const byeDrawPositions = byes.filter((position) => position !== from);
  return byeBesideByeRefusal({ byeDrawPositions, drawDefinition, drawPosition: to, structure, stack });
}
