import type { MatchUp } from '@Types/tournamentTypes';

export function getCollectionPositionMatchUps<M extends MatchUp>({ matchUps }: { matchUps: M[] }) {
  const collectionPositionMatchUpsArray = matchUps
    .reduce<number[]>((collectionPositions, matchUp) => {
      return !matchUp.collectionPosition || collectionPositions.includes(matchUp.collectionPosition)
        ? collectionPositions
        : collectionPositions.concat(matchUp.collectionPosition);
    }, [])
    .map((collectionPosition) => {
      return {
        [collectionPosition]: matchUps.filter((matchUp) => matchUp.collectionPosition === collectionPosition),
      };
    });

  const collectionPositionMatchUps: Record<number, M[]> = Object.assign({}, ...collectionPositionMatchUpsArray);
  return { collectionPositionMatchUps };
}
