import { COMPETITIVE, DECISIVE, ROUTINE, WALKOVER } from '@Constants/statsConstants';
import type { Score } from '@Types/tournamentTypes';

export function getBand(spread: number | number[] | undefined, bandProfiles: { [key: string]: number }) {
  const spreadValue = Array.isArray(spread) ? spread[0] : spread;
  if (spreadValue === undefined || Number.isNaN(spreadValue)) return WALKOVER;
  return (
    (spreadValue <= bandProfiles[DECISIVE] && DECISIVE) ||
    (spreadValue <= bandProfiles[ROUTINE] && ROUTINE) ||
    COMPETITIVE
  );
}

export function getScoreComponents({ score }: { score?: Score }) {
  const sets = score?.sets ?? [];

  const games = sets.reduce(
    (p, c) => {
      p[0] += c.side1Score || 0;
      p[1] += c.side2Score || 0;
      return p;
    },
    [0, 0],
  );
  // A set decided by a tiebreak alone (a match tiebreak such as [10-8]) has no games, so it counts as
  // one game to the side that won it. A tiebreak inside a games set is already counted: 7-6 includes it.
  for (const set of sets) {
    const tiebreakOnly = !set.side1Score && !set.side2Score && (set.side1TiebreakScore || set.side2TiebreakScore);
    if (!tiebreakOnly) continue;
    // with no recorded winner the leader is credited; a level tiebreak (left unfinished, as at a retirement) has none
    const side1 = set.side1TiebreakScore || 0;
    const side2 = set.side2TiebreakScore || 0;
    let tiebreakWinner = set.winningSide;
    if (!tiebreakWinner && side1 !== side2) tiebreakWinner = side1 > side2 ? 1 : 2;
    if (tiebreakWinner) games[tiebreakWinner - 1] += 1;
  }

  return { sets, games, score };
}

function gamesPercent(scoreComponents: Pick<ReturnType<typeof getScoreComponents>, 'games'>): number | undefined {
  const games = scoreComponents?.games;
  if (!games?.length) return undefined;
  const maxGames = Math.max(...games);
  if (maxGames === 0) return undefined;
  const minGames = Math.min(...games);
  return Math.round((minGames / maxGames) * 100);
}

export function pctSpread(pcts: Pick<ReturnType<typeof getScoreComponents>, 'games'>[]): number[] {
  return pcts
    .map(gamesPercent)
    .filter((p): p is number => p !== undefined)
    .sort((a, b) => a - b)
    .map((p) => parseFloat(p.toFixed(2)));
}
