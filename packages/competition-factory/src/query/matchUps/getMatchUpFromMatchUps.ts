import type { MatchUp } from '@Types/tournamentTypes';

export function getMatchUp<M extends Pick<MatchUp, 'matchUpId'>>({
  matchUps,
  matchUpId,
}: {
  matchUps?: M[];
  matchUpId?: string;
}) {
  const matchUp = (matchUps ?? []).find((matchUp) => matchUp.matchUpId === matchUpId);

  return { matchUp };
}
