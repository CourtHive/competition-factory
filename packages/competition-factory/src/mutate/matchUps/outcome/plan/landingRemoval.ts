import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';

// constants and types
import type { DrawDefinition, SideExitProvenanceEntry } from '@Types/tournamentTypes';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeView } from '../types';

/**
 * every RDP row the prefix does not model writes nothing: the landing's only produced exit the one on its loser
 * matchUp, which sent nobody on, and the carrier gone nowhere past it (also C27's, `pendingCarry.ts`)
 */
export function removalCertified(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  landing: HydratedMatchUp,
  loserMatchUp: HydratedMatchUp,
  drawPosition: number,
  carrier: string,
): boolean {
  const matchUps = view.inContextDrawMatchUps ?? [];
  // rows 4 and 6: no BYE where the landing's positions stand in its structure (`winnerHadBye`, `byeMatchUp`)
  const positions = (landing.drawPositions ?? []).filter(Boolean);
  const inLandingStructure = matchUps.filter((matchUp) => matchUp.structureId === landing.structureId);
  if (inLandingStructure.some((m) => m.matchUpStatus === BYE && m.drawPositions?.some((p) => positions.includes(p))))
    return false;
  // row 2 alone: the only exit the landing produced stands on its loser matchUp, which sent nobody on
  const produced = matchUps.filter((matchUp) =>
    Object.values(matchUp.sideExitProvenance ?? {}).some(
      (entry: SideExitProvenanceEntry) => entry?.sourceMatchUpId === landing.matchUpId,
    ),
  );
  if (produced.length !== 1 || produced[0].matchUpId !== loserMatchUp.matchUpId) return false;
  const carrierSide = loserMatchUp.sides?.find((side) => side.drawPosition === drawPosition);
  if (!carrierSide || carrierSide.participantId !== carrier) return false;
  const opposite = loserMatchUp.sides?.find((side) => side.sideNumber !== carrierSide.sideNumber);
  if (opposite?.participantId || opposite?.bye) return false;
  if (loserMatchUp.winningSide === carrierSide.sideNumber || loserMatchUp.score?.sets?.length) return false;
  // rows 5a–5e: the carrier's position nowhere past the loser matchUp, and the carrier placed in no structure but the
  // landing's, the loser matchUp's, and those that fed the landing. A TEAM dual's lines hold its positions and are not
  // past it
  const sameStructure = matchUps.filter(
    (matchUp) => matchUp.structureId === loserMatchUp.structureId && !matchUp.matchUpTieId,
  );
  if (sameStructure.some((m) => m.matchUpId !== loserMatchUp.matchUpId && m.drawPositions?.includes(drawPosition)))
    return false;
  const feeders = new Set(
    (drawDefinition.links ?? [])
      .filter((link) => link.target?.structureId === landing.structureId)
      .map((link) => link.source?.structureId),
  );
  const placed = (drawDefinition.structures ?? []).filter((structure) =>
    positionAssignmentsOf(structure)?.some((assignment) => assignment.participantId === carrier),
  );
  return placed.every(
    ({ structureId }) =>
      structureId === landing.structureId || structureId === loserMatchUp.structureId || feeders.has(structureId),
  );
}
