// constants and types
import type { PositionAssignment, SeedAssignment } from '@Types/tournamentTypes';
import type { SeedBlock } from '@Types/factoryTypes';

export type SeedCascadeStep = {
  replacementParticipantId: string;
  replacementSeedNumber: number;
  targetSeedNumber: number;
  sourceDrawPosition: number;
  targetDrawPosition: number;
};

type GetSeedCascadeChainArgs = {
  positionAssignments: PositionAssignment[];
  seedAssignments: SeedAssignment[];
  validSeedBlocks: SeedBlock[];
  withdrawnSeedNumber: number;
  drawPosition: number;
};

/**
 * The moves a seed withdrawal cascade makes: one seed from each lower seed block moves up to fill the vacancy above
 * it, so seed 3 withdrawing moves seed 5 onto seed 3's seat, then seed 9 onto seed 5's, and so on. Read by both the
 * `SEED_CASCADE` offer and the `seedWithdrawalCascade` writer, so the two agree on which seats the cascade changes.
 */
export function getSeedCascadeChain({
  withdrawnSeedNumber,
  positionAssignments,
  seedAssignments,
  validSeedBlocks,
  drawPosition,
}: GetSeedCascadeChainArgs): SeedCascadeStep[] {
  const withdrawnBlockIndex = validSeedBlocks.findIndex((block) => block.seedNumbers.includes(withdrawnSeedNumber));
  if (withdrawnBlockIndex < 0) return [];

  const cascadeChain: SeedCascadeStep[] = [];
  let currentTargetDrawPosition = drawPosition;
  let currentTargetSeedNumber = withdrawnSeedNumber;

  for (let blockIdx = withdrawnBlockIndex + 1; blockIdx < validSeedBlocks.length; blockIdx++) {
    const lowerBlock = validSeedBlocks[blockIdx];

    // assigned seeds in this lower block, by seedNumber ascending
    const blockSeeds = seedAssignments
      .filter((s) => lowerBlock.seedNumbers.includes(s.seedNumber) && s.participantId)
      .sort((a, b) => a.seedNumber - b.seedNumber);

    if (!blockSeeds.length) break; // no more seeds to cascade

    const replacement = blockSeeds[0];
    const replacementPid = replacement.participantId as string; // guaranteed by the filter above
    const replacementPosition = positionAssignments.find((a) => a.participantId === replacementPid);
    if (!replacementPosition) break;

    cascadeChain.push({
      replacementParticipantId: replacementPid,
      replacementSeedNumber: replacement.seedNumber,
      targetSeedNumber: currentTargetSeedNumber,
      sourceDrawPosition: replacementPosition.drawPosition,
      targetDrawPosition: currentTargetDrawPosition,
    });

    currentTargetDrawPosition = replacementPosition.drawPosition;
    currentTargetSeedNumber = replacement.seedNumber;
  }

  return cascadeChain;
}

/**
 * The seats a cascade changes that hold a recorded exit: the withdrawn seat, and every seat a seed moves up from.
 *
 * A WALKOVER or DEFAULTED recorded against a participant is a result for them, and it stays on their seat: moving
 * another seed onto that seat hands them the exit (found by randomized testing). So a cascade that would change the
 * occupant of such a seat is refused, and not offered, until the exit is cleared. A cascade elsewhere in the structure
 * is unaffected.
 */
export function cascadeExitedSeats({
  exitedDrawPositions,
  cascadeChain,
  drawPosition,
}: {
  exitedDrawPositions?: number[];
  cascadeChain: SeedCascadeStep[];
  drawPosition: number;
}): number[] {
  if (!exitedDrawPositions?.length) return [];
  const moved = [drawPosition, ...cascadeChain.map((step) => step.sourceDrawPosition)];
  return moved.filter((position) => exitedDrawPositions.includes(position));
}
