import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';

// constants and types
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import { WINNER } from '@Constants/drawDefinitionConstants';

/**
 * Whether a BYE at `drawPosition` would meet a BYE in a matchUp whose winner crosses a WINNER link into another
 * structure. Such a matchUp has nobody to send across the link, so the seat it owes in the target structure is never
 * filled. In a PAGE_PLAYOFF, a BYE at a Qualifier 1 seat beside a BYE left the Final waiting for an opponent who
 * could never arrive (STALLED_POSITION once the other side was played), or was refused once Qualifier 2 had no open
 * seat left for the second loser BYE (ERR_EXISTING_POSITION_ASSIGNMENT); the same holds for the Eliminator, whose
 * winner goes to Qualifier 2. Found by randomized testing. `positionActions` does not offer ASSIGN_BYE at such a seat;
 * a direct call is answered by the writer as before.
 */
export function byeBesideByeAcrossWinnerLink({
  byeDrawPositions,
  drawDefinition,
  drawPosition,
  structure,
}: {
  drawDefinition: DrawDefinition;
  byeDrawPositions: number[];
  structure: Structure;
  drawPosition: number;
}): boolean {
  const sourceRounds = new Set(
    (drawDefinition.links ?? [])
      .filter((link) => link.linkType === WINNER && link.source?.structureId === structure.structureId)
      .map((link) => link.source.roundNumber),
  );
  if (!sourceRounds.size) return false;
  const matchUp = matchUpsOf(structure)?.find(
    (candidate) => sourceRounds.has(candidate.roundNumber) && candidate.drawPositions?.includes(drawPosition),
  );
  const opponent = matchUp?.drawPositions?.find((position) => position && position !== drawPosition);
  return !!opponent && byeDrawPositions.includes(opponent);
}
