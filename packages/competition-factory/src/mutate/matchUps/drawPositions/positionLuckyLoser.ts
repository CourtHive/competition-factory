import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { positionParticipantAction } from './positionParticipantAction';

type LuckyLoserDrawPositionAssignmentArgs = {
  luckyLoserParticipantId?: string;
  drawDefinition?: DrawDefinition;
  tournamentRecord?: Tournament;
  drawPosition?: number;
  structureId?: string;
  event?: Event;
};
export function luckyLoserDrawPositionAssignment({
  luckyLoserParticipantId,
  tournamentRecord,
  drawDefinition,
  drawPosition,
  structureId,
  event,
}: LuckyLoserDrawPositionAssignmentArgs) {
  return positionParticipantAction({
    positionActionName: 'luckyLoserDrawPositionAssignment',
    participantId: luckyLoserParticipantId,
    tournamentRecord,
    drawDefinition,
    drawPosition,
    structureId,
    event,
  });
}
