import { removeAssignment } from '@Mutate/drawDefinitions/removeDrawPositionAssignment';
import { getDeclinedSeats } from '@Query/drawDefinition/positionActionRefusal';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import {
  clearDisableLinks,
  lapseDeclines,
  removeProducedByes,
  resetStructureMatchUps,
} from '@Mutate/drawDefinitions/resetDrawDefinition';

// constants and types
import { DrawDefinition, Event, Structure, Tournament } from '@Types/tournamentTypes';
import { MAIN } from '@Constants/drawDefinitionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  CANNOT_RESET_STRUCTURE,
  MISSING_DRAW_DEFINITION,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

export interface ResetStructureArgs {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  removeScheduling?: boolean;
  structureId: string;
  event?: Event;
}

/**
 * Reset the results of ONE structure: every matchUp in it returns to be played, and the positions its own played
 * matchUps delivered are removed, as `resetDrawDefinition` does for the whole draw. Its positioning stays: the
 * participants placed in it, including those fed into it by results elsewhere, which stand.
 *
 * Refused (CANNOT_RESET_STRUCTURE) where resetting the one structure would leave the draw inconsistent:
 * - the first MAIN structure while any link connects it to another structure: its results position the structures it
 *   feeds, so it is reset with the whole draw;
 * - any structure that has already delivered a participant through one of its links, e.g. a qualifying structure whose
 *   qualifiers are placed in the main draw, until they are removed there;
 * - any structure whose results placed a BYE (`byeFromPropagation`) in a structure that holds a participant: removing
 *   the BYE would undo the results played around it there.
 *
 * The BYEs its results placed go with them: a BYE in the seat a loser link feeds from one of its matchUps that is not a
 * BYE, and on from each BYE matchUp that removal returns to be played. Each structure they are removed from has its
 * matchUps reset as well, so the positions those BYEs advanced go too. A BYE that a result of another structure
 * placed, including through a BYE matchUp of this one, stays, as does every BYE placed by hand or by the positioning.
 */
export function resetStructure({
  removeScheduling,
  tournamentRecord,
  drawDefinition,
  structureId,
  event,
}: ResetStructureArgs): ResultType {
  const stack = 'resetStructure';
  if (!drawDefinition) return decorateResult({ result: { error: MISSING_DRAW_DEFINITION }, stack });

  const structure = drawDefinition.structures?.find((structure) => structure.structureId === structureId);
  if (!structure) return decorateResult({ result: { error: STRUCTURE_NOT_FOUND }, stack });

  const links = drawDefinition.links ?? [];
  const isLinked = links.some(({ source, target }) => [source.structureId, target.structureId].includes(structureId));
  if (structure.stage === MAIN && structure.stageSequence === 1 && isLinked) {
    const info = 'main structure is linked to other structures; reset the draw';
    return decorateResult({ result: { error: CANNOT_RESET_STRUCTURE }, info, stack });
  }

  const delivered = deliveredParticipantIds({ drawDefinition, structure });
  if (delivered.length) {
    const info = 'participants from this structure are placed in a linked structure';
    return decorateResult({ result: { error: CANNOT_RESET_STRUCTURE }, context: { delivered }, info, stack });
  }

  // worked out on a copy, so a refusal leaves the draw as it was
  const produced = producedByeSeats(structuredClone(drawDefinition), structureId);
  const occupied = produced.structureIds.filter((id) => participantIdsOf(structureWithId(drawDefinition, id)).length);
  if (occupied.length) {
    const info = 'a structure holding BYEs that results of this structure placed holds participants';
    return decorateResult({ result: { error: CANNOT_RESET_STRUCTURE }, context: { occupied }, info, stack });
  }

  // a declined consolation of one of this structure's results lapses with it (read before the results are cleared)
  const lapsed = getDeclinedSeats(drawDefinition, [structureId]);

  // removed before the matchUps are read, so the positions those BYEs advanced read as delivered by a played feeder
  const downstream = removeProducedByes(drawDefinition, produced.seats).structureIds;

  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const getRawMatchUp = (matchUpId: string) =>
    matchUpsMap?.drawMatchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);

  for (const reset of [structureId, ...downstream]) {
    resetStructureMatchUps({
      structure: structureWithId(drawDefinition, reset)!,
      isLuckyDraw: isLuckyBasedDraw(drawDefinition.drawType),
      removeAssignments: false,
      removeScheduling,
      tournamentRecord,
      drawDefinition,
      getRawMatchUp,
      matchUpsMap,
      event,
    });
  }

  // a round robin is a container: its positions live on its groups
  for (const member of structuresOf(structure) ?? [structure]) clearDisableLinks(member);

  // each lapsed decline's BYE is removed from its seat in the structure it was declined in, which is fed again
  for (const seat of lapsed) {
    const removed = removeAssignment({ tournamentRecord, drawDefinition, event, ...seat });
    if (removed.error) return decorateResult({ result: removed, stack });
  }
  lapseDeclines(drawDefinition, lapsed);

  modifyDrawNotice({
    tournamentId: tournamentRecord?.tournamentId,
    eventId: event?.eventId,
    structureIds: [structureId, ...downstream],
    drawDefinition,
  });

  return { ...SUCCESS };
}

const structureWithId = (drawDefinition: DrawDefinition, structureId: string) =>
  drawDefinition.structures?.find((structure) => structure.structureId === structureId);

const participantIdsOf = (structure?: Structure) =>
  structure
    ? getPositionAssignments({ structure })
        .positionAssignments.map(({ participantId }) => participantId)
        .filter(Boolean)
    : [];

/**
 * The seats holding a BYE that the results of this structure placed, and the structures they are in. Removes them from
 * the draw it is given, because each BYE matchUp that removal returns to be played is itself a result undone, and the
 * BYE its loser link sent on goes in turn.
 */
function producedByeSeats(drawDefinition: DrawDefinition, structureId: string) {
  const inContextDrawMatchUps = getAllDrawMatchUps({ drawDefinition, inContext: true }).matchUps ?? [];
  const seats: { structureId: string; drawPosition: number }[] = [];
  const structureIds = new Set<string>();

  // a BYE matchUp of this structure keeps its status through the reset, and the BYE its loser link sent on stays
  let undone = inContextDrawMatchUps
    .filter((matchUp) => matchUp.structureId === structureId && matchUp.matchUpStatus !== BYE)
    .map(({ matchUpId }) => matchUpId);
  while (undone.length) {
    const fed = undone.flatMap((matchUpId) => {
      const { loserMatchUp, loserTargetDrawPosition } =
        positionTargets({ inContextDrawMatchUps, drawDefinition, matchUpId }).targetMatchUps ?? {};
      if (!loserMatchUp || !loserTargetDrawPosition || loserMatchUp.structureId === structureId) return [];
      return [{ structureId: loserMatchUp.structureId, drawPosition: loserTargetDrawPosition }];
    });
    const removed = removeProducedByes(drawDefinition, fed);
    seats.push(...fed);
    for (const id of removed.structureIds) structureIds.add(id);
    undone = removed.matchUpIds;
  }

  return { seats, structureIds: [...structureIds] };
}

// the participants of this structure already placed in a structure one of its links leads to
function deliveredParticipantIds({
  drawDefinition,
  structure,
}: {
  drawDefinition: DrawDefinition;
  structure: Structure;
}) {
  const own = new Set(participantIdsOf(structure));
  const targetStructureIds = (drawDefinition.links ?? [])
    .filter(({ source }) => source.structureId === structure.structureId)
    .map(({ target }) => target.structureId);

  return targetStructureIds.flatMap((targetStructureId) =>
    participantIdsOf(drawDefinition.structures?.find(({ structureId }) => structureId === targetStructureId)).filter(
      (participantId) => own.has(participantId),
    ),
  );
}
