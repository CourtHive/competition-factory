import { isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { getContainedStructures } from '@Query/drawDefinition/getContainedStructures';
import { getMatchUpDependencies } from '@Query/matchUps/getMatchUpDependencies';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { isActiveMatchUp } from '@Query/matchUp/activeMatchUp';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { findStructure } from '@Acquire/findStructure';
import { numericSort } from '@Tools/sorting';
import { unique } from '@Tools/arrays';

// constants and types
import { INVALID_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, Structure } from '@Types/tournamentTypes';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

// active drawPositions occur in activeMatchUps...
// ...which have a winningSide, a scoreString, or a completed matchUpStatus

type GetStructureDrawPositionProfilesArgs = {
  /**
   * the draw's matchUps in context, when the caller already holds them (outcome v2 passes its structural index): read in
   * place of a hydration of the whole draw
   */
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  findContainer?: boolean;
  structure?: Structure;
  structureId?: string;
  event?: Event;
};
export function getStructureDrawPositionProfiles(params: GetStructureDrawPositionProfilesArgs): { [key: string]: any } {
  const { drawDefinition, findContainer, structureId, event } = params;
  let structure = params.structure;

  const { containedStructures } = getContainedStructures({ drawDefinition });
  const containedStructureIds = structureId ? (containedStructures[structureId] ?? []) : [];
  const matchUpFilters = { isCollectionMatchUp: false };

  if (!structure) {
    const result = findStructure({ drawDefinition, structureId });
    if (result.error) return result;

    structure = findContainer ? (result.containingStructure ?? result.structure) : result.structure;
  }

  if (isAdHoc({ structure })) {
    return { structure, isAdHoc: true, error: INVALID_DRAW_POSITION };
  }

  // must use all draw matchUps to get active matchUps across all connected structures
  const inContextDrawMatchUps =
    params.inContextDrawMatchUps?.filter((matchUp) => !matchUp.collectionId) ??
    getAllDrawMatchUps({
      inContext: true,
      matchUpFilters,
      drawDefinition,
      event,
    }).matchUps;

  const inContextStructureMatchUps = inContextDrawMatchUps?.filter(
    (matchUp) => matchUp.structureId === structureId || containedStructureIds.includes(matchUp.structureId),
  );

  // get a mapping of all matchUpIds to dependent matchUpIds
  const { matchUpDependencies } = getMatchUpDependencies({
    drawIds: [drawDefinition.drawId],
    matchUps: inContextDrawMatchUps,
    drawDefinition,
  });

  const activeDependentMatchUpIdsCollection: string[] = [];
  const drawPositionsCollection: number[] = [];
  const drawPositionInitialRounds = {};
  const activeMatchUps: any[] = [];

  for (const matchUp of inContextDrawMatchUps ?? []) {
    if (matchUp.structureId === structureId || containedStructureIds.includes(matchUp.structureId)) {
      drawPositionsCollection.push(...(matchUp.drawPositions ?? []));

      const roundNumber = matchUp.roundNumber;
      for (const drawPosition of (matchUp.drawPositions ?? []).filter(Boolean)) {
        if (
          !drawPositionInitialRounds[drawPosition] ||
          (roundNumber && drawPositionInitialRounds[drawPosition] > roundNumber)
        ) {
          drawPositionInitialRounds[drawPosition] = roundNumber;
        }
      }
    }

    if (isActiveMatchUp(matchUp)) {
      activeMatchUps.push(matchUp);
      activeDependentMatchUpIdsCollection.push(
        matchUp.matchUpId,
        ...(matchUpDependencies?.[matchUp?.matchUpId]?.matchUpIds ?? []),
      );
    }
  }

  // sorted drawPositions for the structure
  const drawPositions = unique(drawPositionsCollection.filter(Boolean)).sort(numericSort);

  const activeDependentMatchUpIds = unique(activeDependentMatchUpIdsCollection);

  const activeDrawPositions = unique(
    [
      ...(inContextStructureMatchUps ?? [])
        .map(({ matchUpId, drawPositions }) => (activeDependentMatchUpIds.includes(matchUpId) ? drawPositions : []))
        .flat(),
      ...(inContextStructureMatchUps ?? []).map(exitedDrawPosition),
    ].filter(Boolean),
  ).sort(numericSort);

  const { positionAssignments } = getPositionAssignments({
    drawDefinition,
    structure,
  });

  // determine which positions are BYEs
  const byeDrawPositions = positionAssignments
    ?.filter((assignment) => assignment.bye)
    .map((assignment) => assignment.drawPosition);

  // determine which positions are Qualifiers
  const qualifyingDrawPositions = positionAssignments
    ?.filter((assignment) => assignment.qualifier)
    .map((assignment) => assignment.drawPosition);

  const inactiveDrawPositions =
    drawPositions?.filter((drawPosition) => !activeDrawPositions.includes(drawPosition)) ?? [];

  return {
    allDrawPositions: drawPositions,
    inContextStructureMatchUps,
    drawPositionInitialRounds,
    activeDependentMatchUpIds,
    qualifyingDrawPositions,
    inactiveDrawPositions,
    positionAssignments,
    activeDrawPositions,
    byeDrawPositions,
    activeMatchUps,
    structure,
  };
}

/**
 * THE SEAT OF A PARTICIPANT WHO EXITED HERE IS ACTIVE, whether or not the opponent has arrived.
 *
 * An active position is one whose participant has completed a match, and a WALKOVER or DEFAULTED recorded against a
 * participant is a result for them. `isActiveMatchUp` reads an exit as active only once its winning side holds a
 * participant, so an exit recorded against the side opposite an unfilled qualifier seat, or one still pending its
 * opponent, left the exiting seat inactive. Replacing its participant (an alternate, a lucky loser, a qualifier) then
 * read the newcomer as the arrival the exit waits for: the matchUp was decided for them and they advanced, leaving an
 * exit with nobody who walked over (found by randomized testing). Only the exiting seat is active: the seat opposite
 * still waits for whoever arrives to take the exit. An exit carried here from another matchUp is not this matchUp's
 * result; its participant's seat is active, or not, by the matchUp where they exited.
 */
function exitedDrawPosition(matchUp: HydratedMatchUp): number | undefined {
  if (![WALKOVER, DEFAULTED].includes(matchUp.matchUpStatus as string)) return undefined;
  if (isPropagatedExit({ matchUp }) && !isRecordedHere(matchUp)) return undefined;
  const winningSide = matchUp.winningSide;
  const exitingSides = (matchUp.sides ?? []).filter((side) =>
    winningSide === 1 || winningSide === 2 ? side.sideNumber !== winningSide : !!side.participantId,
  );
  if (exitingSides.length !== 1) return undefined;
  const [exitingSide] = exitingSides;
  return exitingSide.participantId ? exitingSide.drawPosition : undefined;
}
