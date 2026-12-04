import { luckyLoserDrawPositionAssignment as positionLuckyLoser } from '@Mutate/matchUps/drawPositions/positionLuckyLoser';
import { withRoundRobinTallies } from '@Mutate/structures/refreshRoundRobinTallies';

/**
 *
 * @param {string} drawId - id of drawDefinition within which structure is found
 * @param {string} structureId - id of structure of drawPosition
 * @param {number} drawPosition - drawPosition where lucky loser participantId will be assigned
 * @param {string} luckyLoserParticipantId - id of participant
 *
 */
export function luckyLoserDrawPositionAssignment(params: Parameters<typeof positionLuckyLoser>[0]) {
  return withRoundRobinTallies(params, positionLuckyLoser(params));
}
