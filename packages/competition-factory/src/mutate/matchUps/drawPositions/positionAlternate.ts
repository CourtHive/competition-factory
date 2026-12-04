import { crossByeAdvancementsAcrossLinks } from '@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement';
import { withRoundRobinTallies } from '@Mutate/structures/refreshRoundRobinTallies';
import { composeDrawMutation } from '@Mutate/drawDefinitions/composeThenWrite';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { releaseAcrossWinnerLinks } from './releaseLinkedWinnerAdvancement';
import { positionParticipantAction } from './positionParticipantAction';
import { clearDrawPosition } from './positionClear';
import {
  placeThenSettle,
  sendAwardedLosers,
  waitingExitIds,
} from '@Mutate/drawDefinitions/positionGovernor/sendAwardedLosers';

// constants and types
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { WINNER } from '@Constants/drawDefinitionConstants';
import type { ResultType } from '@Types/factoryTypes';

type AlternateDrawPositionAssignmentArgs = {
  alternateParticipantId: string;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  drawPosition: number;
  structureId: string;
  event?: Event;
};

/**
 * An alternate takes the seat, and with it whatever the seat's BYE advancement carried across a WINNER link.
 *
 * The replaced participant leaves the structure, so what a link carried for them comes back (`releaseAcrossWinnerLinks`,
 * as a removal releases it), and the alternate, now beside the BYE, crosses in their place
 * (`crossByeAdvancementsAcrossLinks`). Before, a PAGE_PLAYOFF's Qualifier 1 occupant beside a BYE was replaced in
 * Qualifier 1 only and stayed in the Final, and the alternate never reached it (found by randomized testing). What the
 * new seating sends on across the draw's links follows (`placeThenSettle`). Where the draw has links the replacement is
 * composed on a working copy first, so a refusal leaves the record as it was.
 */
export function alternateDrawPositionAssignment(params: AlternateDrawPositionAssignmentArgs): ResultType {
  const crosses = params.drawDefinition?.links?.some((link) => link.linkType === WINNER);
  return withRoundRobinTallies(
    params,
    crosses ? composeDrawMutation(params, replaceAndCross) : placeThenSettle(params, replace),
  );
}

function replace({
  alternateParticipantId,
  tournamentRecord,
  drawDefinition,
  drawPosition,
  structureId,
  event,
}: AlternateDrawPositionAssignmentArgs): ResultType {
  return positionParticipantAction({
    positionActionName: 'alternateDrawPositionAssignment',
    participantIdAttributeName: 'alternateParticipantid',
    participantId: alternateParticipantId,
    tournamentRecord,
    drawDefinition,
    drawPosition,
    structureId,
    event,
  });
}

function replaceAndCross(params: AlternateDrawPositionAssignmentArgs): ResultType {
  const { tournamentRecord, drawDefinition, drawPosition, structureId, event } = params;
  const replacedParticipantId = getPositionAssignments({ drawDefinition, structureId }).positionAssignments?.find(
    (assignment) => assignment.drawPosition === drawPosition,
  )?.participantId;
  const waiting = waitingExitIds(drawDefinition);

  const result = replace(params);
  if (result.error) return result;

  if (replacedParticipantId) {
    releaseAcrossWinnerLinks({
      participantId: replacedParticipantId,
      clearDrawPosition,
      tournamentRecord,
      drawDefinition,
      drawPosition,
      structureId,
      event,
    });
  }

  const crossed = crossByeAdvancementsAcrossLinks({ tournamentRecord, drawDefinition, event });
  if (crossed.error) return crossed;
  return sendAwardedLosers({ tournamentRecord, drawDefinition, waiting, event }) ?? result;
}
