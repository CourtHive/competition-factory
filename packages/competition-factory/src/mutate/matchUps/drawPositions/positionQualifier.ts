import { withRoundRobinTallies } from '@Mutate/structures/refreshRoundRobinTallies';
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { positionParticipantAction } from './positionParticipantAction';

type QualifierDrawPositionAssignmentArgs = {
  qualifyingParticipantId: string;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  drawPosition: number;
  structureId: string;
  event?: Event;
};
/**
 * Places a qualifier at a drawPosition. A seat reserved for a qualifier keeps `qualifier: true` when the qualifier is
 * placed: the flag marks the participant as a qualifier (e.g. for a 'Q' beside the name). Clearing the position
 * removes it (positionClear); swapping positions moves it with the qualifier (positionSwap).
 */
export function qualifierDrawPositionAssignment({
  qualifyingParticipantId,
  tournamentRecord,
  drawDefinition,
  drawPosition,
  structureId,
  event,
}: QualifierDrawPositionAssignmentArgs) {
  const result = positionParticipantAction({
    positionActionName: 'qualifierDrawPositionAssignment',
    participantId: qualifyingParticipantId,
    isQualifierPosition: true,
    tournamentRecord,
    drawDefinition,
    drawPosition,
    structureId,
    event,
  });
  return withRoundRobinTallies({ tournamentRecord, drawDefinition, structureId, event }, result);
}
