import { getContainedStructures } from '@Query/drawDefinition/getContainedStructures';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getStructureLinks } from '@Query/drawDefinition/linkGetter';
import { overlap } from '@Tools/arrays';

// constants and types
import type { DrawDefinition, DrawLinkSource, DrawLinkTarget, MatchUp, Structure } from '@Types/tournamentTypes';
import { TALLY } from '@Constants/extensionConstants';

/**
 * Finds all structureIds which are affected by an outcome change in a completed structure
 * Is specific to Round Robins which direct participants by WIN_RATIO
 */

type GetAffectedTargetStructureIds = {
  drawDefinition: DrawDefinition;
  structure: Structure;
  matchUp: MatchUp;
};

export function getAffectedTargetStructureIds({ drawDefinition, structure, matchUp }: GetAffectedTargetStructureIds) {
  const { drawPositions } = matchUp;
  const { positionAssignments } = getPositionAssignments({
    drawDefinition,
    structure,
  });

  const relevantAssignments = positionAssignments?.filter(({ drawPosition }) => drawPositions?.includes(drawPosition));

  const finishingPositions = relevantAssignments?.map((assignment) => {
    const tally = firstClassOrExtension({ element: assignment, attribute: 'tally', name: TALLY });
    return tally?.groupOrder;
  });

  const { containerStructures } = getContainedStructures({ drawDefinition });
  const structureId = containerStructures[structure.structureId];

  const links: { source: DrawLinkSource; target: DrawLinkTarget }[] | undefined = getStructureLinks({
    drawDefinition,
    structureId,
  })?.links?.source;

  const structureIds = links
    ?.filter((link) => {
      return overlap(finishingPositions, link.source?.finishingPositions ?? []);
    })
    // the affected structures are where the links lead, not the round robin the links leave
    .map((link) => link.target.structureId);

  return { structureIds };
}
