import { assignDrawPositionQualifier as assignPositionQualifier } from '@Mutate/matchUps/drawPositions/assignDrawPositionQualifier';
import { assignDrawPosition as assignPosition } from '@Mutate/matchUps/drawPositions/positionAssignment';
import { dueParticipantRefusal, reservedSeatRefusal } from '@Query/drawDefinition/positionActionRefusal';
import { placementStructureId } from '@Query/drawDefinition/drawPositionAssignmentRefusal';
import { assignDrawPositionBye as assignPositionBye } from './assignDrawPositionBye';
import { withRoundRobinTallies } from '@Mutate/structures/refreshRoundRobinTallies';
import { heldByeSeatRefusal } from '@Query/drawDefinition/heldByeSeatRefusal';
import { placeThenSettle } from './positionGovernor/sendAwardedLosers';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';

// constants and types
import { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  MISSING_DRAW_DEFINITION,
  MISSING_DRAW_POSITION,
  MISSING_STRUCTURE_ID,
} from '@Constants/errorConditionConstants';

type AssignDrawPositionArgs = {
  /** places a participant whose structure is still playing (a provisional playoff positioning): not refused as due */
  provisionalPositioning?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  participantId?: string;
  drawPosition?: number;
  structureId?: string;
  qualifier?: boolean;
  event?: Event;
  bye?: boolean;
};

/**
 * What the seating sends on across the draw's links is sent as forward play sends it (`placeThenSettle`): a participant
 * placed beside a BYE that advances them into an exit recorded before they arrived is awarded it, and the participant
 * who exited goes over that matchUp's loser link.
 */
export function assignDrawPosition(params: AssignDrawPositionArgs): ResultType {
  return withRoundRobinTallies(params, placeThenSettle(params, placeDrawPosition));
}

function placeDrawPosition({
  provisionalPositioning,
  tournamentRecord,
  drawDefinition,
  participantId,
  drawPosition,
  structureId: requestedStructureId,
  qualifier,
  event,
  bye,
}: AssignDrawPositionArgs): ResultType {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!drawPosition) return { error: MISSING_DRAW_POSITION };
  if (!requestedStructureId) return { error: MISSING_STRUCTURE_ID };

  // a round robin group's seat is asked and placed through the group's container
  const structureId = placementStructureId({ drawDefinition, drawPosition, structureId: requestedStructureId });

  // a BYE whose opponent has played on from it is not replaced (`heldByeSeatRefusal`)
  if (!bye) {
    const held = heldByeSeatRefusal({
      stack: 'assignDrawPosition',
      drawPositions: [drawPosition],
      drawDefinition,
      structureId,
    });
    if (held) return held;
  }

  // a seat a matchUp not yet decided still owes is not given a participant by hand where its arrival would then be
  // refused (a BYE is asked by its own planner; a qualifier's seat is filled by its own action)
  if (!qualifier && !bye) {
    const reserved = reservedSeatRefusal({
      inContextDrawMatchUps: () => getAllDrawMatchUps({ inContext: true, drawDefinition }).matchUps ?? [],
      stack: 'assignDrawPosition',
      placing: 'PARTICIPANT',
      drawDefinition,
      drawPosition,
      structureId,
    });
    if (reserved) return reserved;
    // a provisional positioning places participants whose structure is still playing, which is what it is for
    const due =
      !provisionalPositioning &&
      dueParticipantRefusal({
        inContextDrawMatchUps: () => getAllDrawMatchUps({ inContext: true, drawDefinition }).matchUps ?? [],
        stack: 'assignDrawPosition',
        drawDefinition,
        participantId,
        structureId,
      });
    if (due) return due;
  }

  if (bye) {
    const result = assignPositionBye({
      tournamentRecord,
      drawDefinition,
      drawPosition,
      structureId,
      event,
    });
    if (result.error) return result;
  } else if (qualifier) {
    const result = assignPositionQualifier({
      tournamentRecord,
      drawDefinition,
      drawPosition,
      structureId,
      event,
    });
    if (result.error) return result;
  } else {
    const result = assignPosition({
      participantId: participantId!,
      provisionalPositioning,
      tournamentRecord,
      drawDefinition,
      drawPosition,
      structureId,
      event,
    });
    if (result.error) return result;
  }

  return { ...SUCCESS };
}
