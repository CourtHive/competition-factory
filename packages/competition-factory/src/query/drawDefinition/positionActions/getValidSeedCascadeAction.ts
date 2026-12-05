import { cascadeExitedSeats, getSeedCascadeChain } from '@Query/drawDefinition/seedCascadeChain';
import { getStructureSeedAssignments } from '@Query/structure/getStructureSeedAssignments';
import { getValidSeedBlocks } from '@Query/drawDefinition/seedGetter';

// constants and types
import { SEED_CASCADE, SEED_CASCADE_METHOD } from '@Constants/positionActionConstants';
import { DrawDefinition, PositionAssignment, Structure } from '@Types/tournamentTypes';
import { CONTAINER, MAIN } from '@Constants/drawDefinitionConstants';
import { PositionAction } from './actionPolicyUtils';

type GetValidSeedCascadeActionArgs = {
  positionAssignments: PositionAssignment[];
  playedDrawPositions: number[];
  exitedDrawPositions?: number[];
  drawDefinition: DrawDefinition;
  structure: Structure;
  drawPosition: number;
  structureId: string;
  isByePosition: boolean;
  drawId: string;
};

/**
 * Returns a SEED_CASCADE action if the draw position contains a seeded
 * participant and a seed withdrawal cascade is valid (MAIN stage,
 * no matchUps played, lower seed blocks with assigned seeds exist,
 * and no seat the cascade changes holds a recorded exit).
 */
export function getValidSeedCascadeAction({
  positionAssignments,
  playedDrawPositions,
  exitedDrawPositions,
  drawDefinition,
  isByePosition,
  structure,
  drawPosition,
  structureId,
  drawId,
}: GetValidSeedCascadeActionArgs): { validSeedCascadeAction?: PositionAction } {
  // Only MAIN stage sequence 1, non-round-robin
  if (structure.stage !== MAIN || structure.stageSequence !== 1) return {};
  if (structure.structureType === CONTAINER) return {};
  if (isByePosition) return {};

  // Not once play has begun; an exit recorded against one participant is checked against the cascade's seats below
  if (playedDrawPositions.length) return {};

  // Position must have a participant
  const positionAssignment = positionAssignments.find((a) => a.drawPosition === drawPosition);
  if (!positionAssignment?.participantId) return {};

  // Participant must be seeded
  const { seedAssignments } = getStructureSeedAssignments({ drawDefinition, structure });
  if (!seedAssignments?.length) return {};

  const seed = seedAssignments.find((s) => s.participantId === positionAssignment.participantId);
  if (!seed) return {};

  // Check that at least one lower seed block has assigned seeds
  const { validSeedBlocks } = getValidSeedBlocks({ drawDefinition, structure });
  if (!validSeedBlocks?.length) return {};

  const seedBlockIndex = validSeedBlocks.findIndex((block) => block.seedNumbers.includes(seed.seedNumber));
  if (seedBlockIndex < 0 || seedBlockIndex >= validSeedBlocks.length - 1) return {};

  // Check lower blocks for any assigned seeds
  const hasLowerSeeds = validSeedBlocks
    .slice(seedBlockIndex + 1)
    .some((block) => seedAssignments.some((s) => block.seedNumbers.includes(s.seedNumber) && s.participantId));
  if (!hasLowerSeeds) return {};

  // not offered where `seedWithdrawalCascade` refuses: a seat it would change holds a recorded exit
  const cascadeChain = getSeedCascadeChain({
    withdrawnSeedNumber: seed.seedNumber,
    positionAssignments,
    seedAssignments,
    validSeedBlocks,
    drawPosition,
  });
  if (cascadeExitedSeats({ exitedDrawPositions, cascadeChain, drawPosition }).length) return {};

  return {
    validSeedCascadeAction: {
      type: SEED_CASCADE,
      method: SEED_CASCADE_METHOD,
      payload: { drawId, structureId, drawPosition },
    },
  };
}
