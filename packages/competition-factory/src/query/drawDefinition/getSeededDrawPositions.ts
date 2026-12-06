import { xa } from '@Tools/extractAttributes';
import { chunkArray } from '@Tools/arrays';

// constants
import type { PositionAssignment, SeedAssignment } from '@Types/tournamentTypes';
import { MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';

export function getSeededDrawPositions({ drawDefinition }) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  const positionAssignments = drawDefinition.structures[0].positionAssignments;
  const pairedDrawPositions = chunkArray(
    positionAssignments
      .sort((a: PositionAssignment, b: PositionAssignment) => a.drawPosition - b.drawPosition)
      .map(xa('drawPosition')),
    2,
  );
  const byeAssignments = positionAssignments.filter(xa('bye')).map(xa('drawPosition'));
  const seedAssignments = drawDefinition.structures[0].seedAssignments;
  // a seed not yet placed (or without a participant) has no drawPosition to report, so it is left out
  const seededDrawPositions = seedAssignments.flatMap(({ participantId, seedNumber }: SeedAssignment) => {
    const drawPosition = participantId
      ? positionAssignments.find((pa: PositionAssignment) => pa.participantId === participantId)?.drawPosition
      : undefined;
    if (!drawPosition) return [];
    const hasBye = !!pairedDrawPositions
      .find((pair) => pair.includes(drawPosition))
      ?.some((drawPosition) => byeAssignments.includes(drawPosition));
    return [{ seedNumber, drawPosition, hasBye }];
  });

  return { seededDrawPositions };
}
