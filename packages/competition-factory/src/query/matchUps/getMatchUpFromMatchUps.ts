import type { MatchUp } from '@Types/tournamentTypes';

export function getMatchUp({ matchUps, matchUpId }) {
  const matchUp = (matchUps ?? []).find((matchUp: Pick<MatchUp, 'matchUpId'>) => matchUp.matchUpId === matchUpId);

  return { matchUp };
}
