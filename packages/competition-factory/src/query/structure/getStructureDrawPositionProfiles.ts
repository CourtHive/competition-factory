import { getMatchUpDependencies, ResolvedMatchUpDependencies } from '@Query/matchUps/getMatchUpDependencies';
import { isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { getContainedStructures } from '@Query/drawDefinition/getContainedStructures';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { isActiveMatchUp } from '@Query/matchUp/activeMatchUp';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { findStructure } from '@Acquire/findStructure';
import { numericSort } from '@Tools/sorting';
import { unique } from '@Tools/arrays';

// constants and types
import { BYE, DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { INVALID_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, Structure } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

// active drawPositions occur in activeMatchUps...
// ...which have a winningSide, a scoreString, or a completed matchUpStatus

/**
 * `activeDrawPositions` is the union of two sets, returned separately because they answer different questions:
 * - `playedDrawPositions`: seats in active matchUps (or matchUps an active result depends on). Whether the STRUCTURE
 *   has begun play is read from this set: seeding actions and the seed withdrawal cascade stop once it is not empty.
 * - `exitedDrawPositions`: seats whose participant has a WALKOVER or DEFAULTED recorded against them
 *   (`exitedDrawPosition`), including one still waiting for its opponent. That makes THE SEAT active, and nothing more:
 *   a pending exit is a result for one participant, not the start of play across the structure.
 *
 * `heldByeDrawPositions` are the BYE seats whose opponent has a result since the BYE (`byeSeatsHeldByLaterResults`).
 * They are refused to a placement, a removal or a swap (`heldByeSeatRefusal`), and nothing is offered at them.
 */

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

  // seats whose participant has played (or whose result another result depends on)
  const playedDrawPositions = unique(
    (inContextStructureMatchUps ?? [])
      .map(({ matchUpId, drawPositions }) => (activeDependentMatchUpIds.includes(matchUpId) ? drawPositions : []))
      .flat()
      .filter(Boolean),
  ).sort(numericSort);

  // seats whose participant has an exit recorded against them that is not yet decided (`exitedDrawPosition`)
  const exitedDrawPositions = unique(
    (inContextStructureMatchUps ?? []).map(exitedDrawPosition).filter(Boolean) as number[],
  ).sort(numericSort);

  const activeDrawPositions = unique([...playedDrawPositions, ...exitedDrawPositions]).sort(numericSort);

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

  const heldByeDrawPositions = byeSeatsHeldByLaterResults({
    inContextStructureMatchUps: inContextStructureMatchUps ?? [],
    inContextDrawMatchUps: inContextDrawMatchUps ?? [],
    byeDrawPositions: byeDrawPositions ?? [],
    drawPositionInitialRounds,
    matchUpDependencies,
    structure,
  });

  return {
    allDrawPositions: drawPositions,
    inContextStructureMatchUps,
    drawPositionInitialRounds,
    activeDependentMatchUpIds,
    qualifyingDrawPositions,
    inactiveDrawPositions,
    positionAssignments,
    activeDrawPositions,
    playedDrawPositions,
    heldByeDrawPositions,
    exitedDrawPositions,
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

/**
 * A BYE SEAT IS HELD ONCE ITS OPPONENT HAS A RESULT SINCE THE BYE.
 *
 * A BYE wins nothing, so its seat is exempt from the active-position refusal (`positionClear`): clearing it takes back
 * its opponent's advancement, and nothing more is owed while that advancement is all there is. Once the opponent has
 * played on from it, in this structure or one a link carried them to, or has a WALKOVER or DEFAULTED recorded against
 * them there, clearing or replacing the BYE un-decides that result: a placement nobody was offered reset a completed
 * second round to TO_BE_PLAYED, and no check reported it (found by randomized testing).
 *
 * A later result is a matchUp that depends on the BYE's matchUp (its `matchUpIds`, every matchUp it waits for), where the
 * opponent is a side and which is active (`isActiveMatchUp`) or has an exit recorded against them (`exitedDrawPosition`).
 * A round robin group is not read: a BYE there decides no matchUp another follows from.
 */
function byeSeatsHeldByLaterResults({
  inContextStructureMatchUps,
  drawPositionInitialRounds,
  inContextDrawMatchUps,
  matchUpDependencies,
  byeDrawPositions,
  structure,
}: {
  matchUpDependencies?: ResolvedMatchUpDependencies;
  inContextStructureMatchUps: HydratedMatchUp[];
  drawPositionInitialRounds: Record<number, number>;
  inContextDrawMatchUps: HydratedMatchUp[];
  byeDrawPositions: number[];
  structure?: Structure;
}): number[] {
  if (!byeDrawPositions.length || structuresOf(structure)) return [];

  // by participantId, the matchUps that are a result for them: active, or recording their exit
  const resultsFor = new Map<string, HydratedMatchUp[]>();
  for (const matchUp of inContextDrawMatchUps) {
    const active = isActiveMatchUp(matchUp);
    const exited = exitedDrawPosition(matchUp);
    for (const side of matchUp.sides ?? []) {
      if (!side?.participantId || (!active && (!exited || side.drawPosition !== exited))) continue;
      resultsFor.set(side.participantId, [...(resultsFor.get(side.participantId) ?? []), matchUp]);
    }
  }

  return byeDrawPositions
    .filter((drawPosition) => {
      const byeMatchUp = inContextStructureMatchUps.find(
        (matchUp) =>
          matchUp.roundNumber === drawPositionInitialRounds[drawPosition] &&
          matchUp.drawPositions?.includes(drawPosition),
      );
      if (byeMatchUp?.matchUpStatus !== BYE) return false;
      const participantId = byeMatchUp.sides?.find(
        (side) => side?.participantId && side.drawPosition !== drawPosition,
      )?.participantId;
      if (!participantId) return false;
      return (resultsFor.get(participantId) ?? []).some((matchUp) =>
        matchUpDependencies?.[matchUp.matchUpId]?.matchUpIds.includes(byeMatchUp.matchUpId),
      );
    })
    .sort(numericSort);
}
