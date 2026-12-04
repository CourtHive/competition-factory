import { isLadder } from '@Query/drawDefinition/isLadder';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';

// constants and types
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';

/**
 * Whether a structure's `positionAssignments` are an AD HOC ROSTER: an AD_HOC structure (SWISS and league draws among
 * them) that is not a LADDER, whose list is its standing. A roster lists the structure's entrants, one entry each and
 * without `drawPosition`, and each entry carries its participant's tally. Only a roster writer (generation, draw entries,
 * a qualifier's placement or reservation, assigning a participant to a matchUp side) adds or removes an entry; a score
 * or a clear updates the tally of the entries there are.
 */
export function isAdHocRoster({
  drawDefinition,
  structure,
}: {
  drawDefinition?: { drawType?: DrawDefinition['drawType'] };
  structure?: Structure;
}): boolean {
  return !!structure && isAdHoc({ structure }) && !isLadder(drawDefinition?.drawType);
}
