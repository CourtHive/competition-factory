import { devLog } from '@Tools/runtime';
import { plainRecord } from '@Tools/plainRecord';
/**
 * Statistics Counter Builder
 *
 * Groups points by category for statistics calculation.
 * Builds the counters structure that matches v3 API format.
 */

import { PointWithMetadata, StatCounters, StatisticsOptions } from './types';
import { categorizePoint } from './pointParser';

/**
 * Build statistics counters from point history
 *
 * Groups points into categories for each team/player:
 * - aces, doubleFaults
 * - winners, unforcedErrors, forcedErrors
 * - pointsWon, pointsServed
 * - servesWon, servesLost, returns
 * - serves1stIn, serves2ndIn, serves1stWon, serves2ndWon
 * - gamesWon
 * - breakpointsFaced, breakpointsSaved
 *
 * @param points - Array of points with metadata
 * @param options - Statistics options (set filter, etc.)
 * @returns Counters grouped by team and category
 */
/** Per-side category maps are built with a null prototype (categories include point.hand); callers get plain ones. */
function plainCounters(counters: StatCounters): StatCounters {
  for (const group of [counters.players, counters.teams])
    for (const side of [0, 1] as const) if (group[side]) group[side] = plainRecord(group[side]);
  return counters;
}

export function buildCounters(points: PointWithMetadata[], options?: StatisticsOptions): StatCounters {
  const counters: StatCounters = {
    players: {},
    teams: {},
  };

  // Initialize structures
  for (let i = 0; i < 2; i++) {
    // categories include caller-supplied values such as point.hand, so no prototype to write through to
    counters.players[i] = Object.create(null);
    counters.teams[i] = Object.create(null);
  }

  // Filter by set if specified
  let filteredPoints = points;
  if (options?.setFilter !== undefined) {
    filteredPoints = points.filter((p) => p.set === options.setFilter);
  }

  // Process each point
  let lastPoint: PointWithMetadata | undefined;

  filteredPoints.forEach((point) => {
    // side 0 or 1 only: the winner indexes the counters, and points arrive from callers (CodeQL #197)
    if (point.winner !== 0 && point.winner !== 1) {
      devLog?.({ method: 'counters', issue: 'point missing winner', point });
      return;
    }

    const { winner: winnerCategories, loser: loserCategories } = categorizePoint(point);
    const winner = point.winner;
    const loser = (1 - winner) as 0 | 1;

    applyCategories(counters, winner, winnerCategories, point);
    applyCategories(counters, loser, loserCategories, point);
    trackServeStats(counters, point);
    trackHandBreakdown(counters, point, winner);
    trackShotHands(counters, point);
    trackGameCompletion(counters, point, lastPoint);
    trackBreakpoints(counters, point, winner);

    lastPoint = point;
  });

  return plainCounters(counters);
}

function pushToCategory(
  container: Record<number, Record<string, PointWithMetadata[]>>,
  side: number,
  category: string,
  item: PointWithMetadata,
) {
  // Select a side explicitly. Both buckets are null-prototype category maps.
  if (side !== 0 && side !== 1) return;
  const categories = side === 0 ? container[0] : container[1];
  (categories[category] ??= []).push(item);
}

function applyCategories(counters: StatCounters, side: number, categories: string[], point: PointWithMetadata) {
  categories.forEach((category) => {
    pushToCategory(counters.teams, side, category, point);
    pushToCategory(counters.players, side, category, point);
  });
}

function trackServeStats(counters: StatCounters, point: PointWithMetadata) {
  if (point.server === undefined) return;
  const server = point.server;
  pushToCategory(counters.teams, server, 'pointsServed', point);

  if (point.serve === 1) {
    pushToCategory(counters.teams, server, 'serves1stIn', point);
  } else if (point.serve === 2) {
    pushToCategory(counters.teams, server, 'serves2ndIn', point);
  }
}

// the results whose final shot was the point loser's: an error, a fault, a ball in the net or out
const LOSER_SHOT_RESULTS = new Set(['Unforced Error', 'Forced Error', 'Double Fault', 'Net', 'Out']);

/**
 * The hand of the point's final shot is counted, as the raw point, for the side that hit it: `shotBy` when the point
 * names it, else the loser for a result that ends on the loser's shot and the winner otherwise.
 */
function trackHandBreakdown(counters: StatCounters, point: PointWithMetadata, winner: 0 | 1) {
  if (!point.hand) return;
  const named = point.shotBy === 0 || point.shotBy === 1 ? point.shotBy : undefined;
  const hitter = named ?? (point.result && LOSER_SHOT_RESULTS.has(point.result) ? 1 - winner : winner);
  pushToCategory(counters.teams, hitter, point.hand, point);
}

/**
 * Every recorded shot of the rally, counted by hand for the player who hit it: `forehandShots` and `backhandShots`
 * count shots, where the hand categories above count each point once, by its final shot. A stroke that names no hand
 * (an overhead smash, a trick shot) is not counted.
 */
function trackShotHands(counters: StatCounters, point: PointWithMetadata) {
  for (const shot of point.shots ?? []) {
    const stroke = shot?.stroke ?? '';
    let category: string | undefined;
    if (stroke.startsWith('Forehand')) category = 'forehandShots';
    else if (stroke.startsWith('Backhand')) category = 'backhandShots';
    if (category) pushToCategory(counters.teams, shot.player, category, point);
  }
}

function trackGameCompletion(
  counters: StatCounters,
  point: PointWithMetadata,
  lastPoint: PointWithMetadata | undefined,
) {
  if (!isGameComplete(point, lastPoint) || lastPoint?.winner === undefined) return;
  const gameWinner = lastPoint.winner;
  pushToCategory(counters.teams, gameWinner, 'gamesWon', lastPoint);
  pushToCategory(counters.players, gameWinner, 'gamesWon', lastPoint);
}

function trackBreakpoints(counters: StatCounters, point: PointWithMetadata, winner: number) {
  if (!point.breakpoint) return;
  const server = point.server!;
  pushToCategory(counters.teams, server, 'breakpointsFaced', point);
  if (winner === server) {
    pushToCategory(counters.teams, server, 'breakpointsSaved', point);
  }
}

function isGameComplete(currentPoint: PointWithMetadata, lastPoint: PointWithMetadata | undefined): boolean {
  if (!lastPoint) return false;

  // If we have explicit game numbers, check if they changed
  if (currentPoint.game !== undefined && lastPoint.game !== undefined) {
    return currentPoint.game !== lastPoint.game;
  }

  // Otherwise, can't determine
  return false;
}

/**
 * Get summary statistics from counters
 *
 * @param counters - Statistics counters
 * @returns Summary with totals and breakdowns
 */
export function getCountersSummary(counters: StatCounters): {
  totalPoints: number;
  byTeam: number[];
  byCategory: Record<string, number>;
} {
  const summary = {
    totalPoints: 0,
    byTeam: [0, 0] as number[],
    byCategory: {} as Record<string, number>,
  };

  // Count points per team
  for (let team = 0; team < 2; team++) {
    if (counters.teams[team].pointsWon) {
      const count = counters.teams[team].pointsWon.length;
      summary.byTeam[team] = count;
      summary.totalPoints += count;
    }
  }

  // Count by category (aggregate both teams)
  const allCategories = new Set<string>();
  for (let team = 0; team < 2; team++) {
    Object.keys(counters.teams[team]).forEach((cat) => allCategories.add(cat));
  }

  allCategories.forEach((category) => {
    summary.byCategory[category] = 0;
    for (let team = 0; team < 2; team++) {
      if (counters.teams[team][category]) {
        summary.byCategory[category] += counters.teams[team][category].length;
      }
    }
  });

  return summary;
}

/**
 * Filter counters to specific set
 *
 * @param counters - Full match counters
 * @param setNumber - Set to filter to (0-based)
 * @returns Counters filtered to set
 */
export function filterCountersBySet(counters: StatCounters, setNumber: number): StatCounters {
  const filtered: StatCounters = {
    players: {},
    teams: {},
  };

  for (let i = 0; i < 2; i++) {
    filtered.players[i] = Object.create(null);
    filtered.teams[i] = Object.create(null);
  }

  // Filter each category
  for (let team = 0; team < 2; team++) {
    Object.keys(counters.teams[team]).forEach((category) => {
      const points = counters.teams[team][category];
      const setPoints = points.filter((p) => p.set === setNumber);

      if (setPoints.length > 0) {
        filtered.teams[team][category] = setPoints;
        filtered.players[team][category] = setPoints; // Same for now
      }
    });
  }

  return plainCounters(filtered);
}
