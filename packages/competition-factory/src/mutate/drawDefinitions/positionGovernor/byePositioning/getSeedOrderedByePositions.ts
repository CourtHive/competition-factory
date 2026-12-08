import { getStructurePositionedSeeds } from '@Query/structure/getStructurePositionedSeeds';
import { getBlockSortedRandomDrawPositions } from './getBlockSortedRandomDrawPositions';
import { getNumericSeedValue } from '@Query/drawDefinition/getNumericSeedValue';
import { getValidSeedBlocks } from '@Query/drawDefinition/seedGetter';
import { unique } from '@Tools/arrays';

// types
import type { PolicyDefinitions, SeedBlock, SeedingProfile } from '@Types/factoryTypes';
import type { SeedBlockInfo } from '@Query/drawDefinition/seedGetter';
import type {
  DrawDefinition,
  MatchUp,
  PositionAssignment,
  SeedAssignment,
  SeedingProfileUnion,
  Structure,
} from '@Types/tournamentTypes';

type PositionedSeed = PositionAssignment & Pick<SeedAssignment, 'seedValue'>;

type SeedOrderByePositionsArgs = {
  seedingProfile?: SeedingProfile | SeedingProfileUnion;
  appliedPolicies?: PolicyDefinitions;
  provisionalPositioning?: boolean;
  drawDefinition: DrawDefinition;
  seedBlockInfo?: SeedBlockInfo;
  relevantMatchUps: MatchUp[];
  byesToPlace: number;
  structure: Structure;
};

type OrderedByePositionsArgs = { orderedSeedDrawPositions: number[]; relevantMatchUps: MatchUp[] };

export function getSeedOrderByePositions({
  provisionalPositioning,
  relevantMatchUps,
  appliedPolicies,
  drawDefinition,
  seedingProfile,
  seedBlockInfo,
  byesToPlace,
  structure,
}: SeedOrderByePositionsArgs) {
  seedBlockInfo ??= getValidSeedBlocks({
    provisionalPositioning,
    appliedPolicies,
    drawDefinition,
    seedingProfile,
    structure,
  });

  const { isFeedIn, isLuckyStructure, isContainer } = seedBlockInfo;
  // a hand-supplied seedBlockInfo can omit the blocks: none are then valid
  let validSeedBlocks: SeedBlock[] = seedBlockInfo.validSeedBlocks ?? [];
  // a round robin (container) setting: an elimination structure still gives its BYEs to seeds in seed order
  if (isContainer && appliedPolicies?.seeding?.containerByesIgnoreSeeding) validSeedBlocks = [];

  const positionedSeeds: PositionedSeed[] =
    getStructurePositionedSeeds({
      provisionalPositioning,
      drawDefinition,
      structure,
    }) ?? [];

  const relevantDrawPositions = unique(relevantMatchUps.flatMap((matchUp) => matchUp.drawPositions ?? []));
  const relevantPositionedSeeds = positionedSeeds.filter((positionedSeed) => {
    return relevantDrawPositions.includes(positionedSeed.drawPosition);
  });

  // within seedBlocks positionedSeeds are sorted by seedValue to handle the situation
  // where there are multiple players seeded with the same seedValue which have been
  // randomly assigned to different seedBlocks
  // Example: more than one 4th seed, but only one of them placed in the 3-4 seed block
  // 3rd seed must get 3rd Bye, and 4th seed placed in the 3-4 seed block must get 4th bye
  const seedValueSort = (a: PositionedSeed, b: PositionedSeed) =>
    getNumericSeedValue(a.seedValue) - getNumericSeedValue(b.seedValue);
  const valueOrderedBlockSortedPositionedSeeds: PositionedSeed[] = validSeedBlocks.reduce(
    (result: PositionedSeed[], seedBlock: SeedBlock) => {
      const positionedSeedsInBlock = relevantPositionedSeeds
        .filter((positionedSeed) => seedBlock.drawPositions?.includes(positionedSeed.drawPosition))
        .sort(seedValueSort);
      return result.concat(...positionedSeedsInBlock);
    },
    [],
  );

  const orderedSortedFirstRoundSeededDrawPositions = valueOrderedBlockSortedPositionedSeeds.map(
    (positionedSeed) => positionedSeed.drawPosition,
  );

  const blockSortedRandomDrawPositions = getBlockSortedRandomDrawPositions({
    orderedSortedFirstRoundSeededDrawPositions,
    validSeedBlocks,
    byesToPlace,
  });

  // returns list of bye positions which strictly follows where seeds
  // have been placed according to sorted seedNumbers
  const strictSeedOrderByePositions = getOrderedByePositions({
    orderedSeedDrawPositions: orderedSortedFirstRoundSeededDrawPositions,
    relevantMatchUps,
  }).slice(0, byesToPlace);

  const blockSeedOrderByePositions = getOrderedByePositions({
    orderedSeedDrawPositions: blockSortedRandomDrawPositions,
    relevantMatchUps,
  }).slice(0, byesToPlace);

  return {
    strictSeedOrderByePositions,
    blockSeedOrderByePositions,
    isLuckyStructure,
    positionedSeeds,
    isContainer,
    isFeedIn,
  };
}

function getOrderedByePositions({ orderedSeedDrawPositions, relevantMatchUps }: OrderedByePositionsArgs) {
  // if relevantMatchUps excludes FEED_IN rounds...
  // matchUpDrawPositions will equal firstRoundDrawPositions
  // In CONTAINER/ROUND_ROBIN structures drawPositions are duplicated
  // and therefore must placed in drawOrder within Groups

  const matchUpDrawPositionPairs = relevantMatchUps.map((matchUp: MatchUp) => matchUp.drawPositions);
  const consideredDrawPositionPairs = matchUpDrawPositionPairs
    .map((pair) => pair?.sort((a, b) => a - b))
    .filter((pair): pair is number[] => !!pair && pair[0] + 1 === pair[1]);

  // sort seededMatchUps so that pairedPositions represent seed order
  const seedOrderSortedDrawPositionPairs = orderedSeedDrawPositions
    .map((drawPosition: number) =>
      consideredDrawPositionPairs.find((drawPositions: number[] | undefined) => drawPositions?.includes(drawPosition)),
    )
    .filter(Boolean);

  return seedOrderSortedDrawPositionPairs
    .map((drawPositions: number[] | undefined) => {
      return drawPositions?.reduce<number | undefined>((byePosition, drawPosition) => {
        const included = orderedSeedDrawPositions.includes(drawPosition);
        return included ? byePosition : drawPosition;
      }, undefined);
    })
    .filter((byePosition): byePosition is number => !!byePosition);
}
