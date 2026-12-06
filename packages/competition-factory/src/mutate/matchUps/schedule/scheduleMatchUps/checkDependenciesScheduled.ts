import type { MatchUpDependencies } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';

export function checkDependenciesScheduled({
  matchUpScheduleTimes,
  matchUpDependencies,
  allDateMatchUpIds,
  matchUp,
}: {
  matchUpScheduleTimes: Partial<Record<string, string>>;
  matchUpDependencies?: MatchUpDependencies;
  allDateMatchUpIds: string[];
  matchUp: Pick<MatchUp, 'matchUpId'>;
}) {
  // only those dependencies that are part of the date scheduling profile are important to consider
  const matchUpIdDependencies = (matchUpDependencies?.[matchUp.matchUpId]?.matchUpIds ?? []).filter((matchUpId) =>
    allDateMatchUpIds.includes(matchUpId),
  );

  const remainingDependencies = matchUpIdDependencies.filter((matchUpId) => !matchUpScheduleTimes[matchUpId]);

  // when true all the matchUps on which this matchUp is dependent have already been scheduled
  const dependenciesScheduled = !remainingDependencies?.length;

  return { dependenciesScheduled, remainingDependencies };
}
