import { getStructureRoundProfile } from '@Query/structure/getStructureRoundProfile';
import { generateRange, unique } from '@Tools/arrays';

import type { DrawDefinition } from '@Types/tournamentTypes';
import type { RoundProfile } from '@Types/factoryTypes';

export function getFinishingPositionSourceRoundsMap({
  finishingPositions,
  drawDefinition,
  structureId,
}: {
  finishingPositions: number[];
  drawDefinition: DrawDefinition;
  structureId: string;
}) {
  const { roundProfile } = getStructureRoundProfile({
    drawDefinition,
    structureId,
  });

  const roundNumbers = roundProfile && Object.keys(roundProfile);
  return roundNumbers?.reduce<Record<number, { roundNumber: string }>>((sourceRounds, roundNumber) => {
    const rangeDefinitions = roundValues(roundProfile?.[roundNumber as `${number}`]);
    rangeDefinitions.forEach((rangeDefinition) => {
      finishingPositions.forEach((position) => {
        if (positionIsInRange({ position, rangeDefinition })) {
          sourceRounds[position] = { roundNumber };
        }
      });
    });
    return sourceRounds;
  }, {});
}

export function positionIsInRange({ position, rangeDefinition }: { position: number; rangeDefinition: unknown }) {
  if (!Array.isArray(rangeDefinition)) return false;
  // finishing positions are whole numbers: a range with a fractional or non-numeric bound covers none
  if (!rangeDefinition.every((i) => Number.isInteger(i))) return false;
  const [min, max] = rangeDefinition;
  const positionsInRange = generateRange(min, (max || min) + 1);
  return positionsInRange.includes(position);
}

// extracts winner and loser rangeDefinitions
export function roundValues(values: Pick<RoundProfile[number], 'finishingPositionRange'> | undefined) {
  return [unique(values?.finishingPositionRange?.loser ?? []), unique(values?.finishingPositionRange?.winner ?? [])];
}

export function roundValueRanges(values: Pick<RoundProfile[number], 'finishingPositionRange'> | undefined) {
  return roundValues(values).map((arr) => generateRange(arr[0], (arr[1] && arr[1] + 1) || arr[0] + 1));
}
