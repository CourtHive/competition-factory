import { numericSort } from '@Tools/sorting';
import { unique } from '@Tools/arrays';

// constants
import { MISSING_DRAW_POSITIONS, MISSING_VALUE, type ErrorType } from '@Constants/errorConditionConstants';

export function getRoundRobinGroupMatchUps({ drawPositions }: { drawPositions?: number[] }) {
  if (!drawPositions?.length) return { error: MISSING_DRAW_POSITIONS };
  const positionMatchUps = (position: number) => {
    return drawPositions.filter((p: number) => p !== position).map((o: number) => [position, o]);
  };
  // every ordered pair of drawPositions: a three-player group has six
  const groupMatchUps: number[][] = drawPositions.flatMap(positionMatchUps);

  const uniqueMatchUpGroupings = unique(groupMatchUps.map(drawPositionsHash)).map((h) => h.split('|').map((p) => +p));

  return { groupMatchUps, uniqueMatchUpGroupings };
}

export function drawPositionsHash(drawPositions: number[] = []) {
  if (!Array.isArray(drawPositions) || !drawPositions.length) return '';
  return [...drawPositions].sort(numericSort).join('|');
}

export function groupRounds({ groupSize, drawPositionOffset }: { groupSize: number; drawPositionOffset: number }) {
  if (!groupSize) return [];
  const numArr = (count: number) => [...Array(count)].map((_, i) => i);
  const groupPositions: number[] = numArr(2 * Math.round(groupSize / 2) + 1).slice(1);
  const rounds: number[][][] = numArr(groupPositions.length - 1).map(() => []);

  let aRow = groupPositions.slice(0, groupPositions.length / 2);
  let bRow = groupPositions.slice(groupPositions.length / 2);

  groupPositions.slice(1).forEach((_, i) => {
    aRow.forEach((_, j) => {
      rounds[i].push([aRow[j], bRow[j]]);
    });
    const aHead = aRow.shift();
    const aDown = aRow.pop();
    const bUp = bRow.shift();
    aRow = [aHead, bUp, ...aRow].filter(Boolean) as number[];
    bRow = [...bRow, aDown].filter(Boolean) as number[];
  });

  const aHead = aRow.shift();
  const aDown = aRow.pop();
  const bUp = bRow.shift();
  aRow = [aHead, bUp, ...aRow].filter(Boolean) as number[];
  bRow = [...bRow, aDown].filter(Boolean) as number[];

  const sum = (x: number[][]) => x[0].reduce((a, b) => a + b);
  return [...rounds]
    .reverse()
    .sort((a, b) => sum(a) - sum(b))
    .map((round) =>
      round
        .filter((groupPositions: number[]) => groupPositions.every((position) => position <= groupSize))
        .map((groupPositions) => {
          const drawPositions = groupPositions.map((groupPosition: number) => groupPosition + drawPositionOffset);
          return drawPositionsHash(drawPositions);
        }),
    );
}

/** the round, counted from 1, whose pairings hold `hash`: none when no round does; refused without rounds */
export function determineRoundNumber({ rounds, hash }: { rounds?: string[][]; hash: string }): {
  roundNumber?: number;
  error?: ErrorType;
} {
  if (!rounds?.length) return { error: MISSING_VALUE };
  const index = rounds.findLastIndex((round) => round.includes(hash));
  return index >= 0 ? { roundNumber: index + 1 } : {};
}

export const roundRobinGroups = {
  getRoundRobinGroupMatchUps,
  determineRoundNumber,
  drawPositionsHash,
  groupRounds,
};
