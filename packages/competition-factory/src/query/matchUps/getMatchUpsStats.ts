import { getBand, getScoreComponents, pctSpread } from '@Query/matchUp/scoreComponents';
import { resolveCompetitiveBands } from '@Query/matchUp/resolveCompetitiveBands';
import { validMatchUps } from '@Validators/validMatchUp';

// constants and types
import { COMPETITIVE, DECISIVE, RETIRED, ROUTINE, WALKOVER } from '@Constants/statsConstants';
import { DEFAULTED, WALKOVER as WALKOVER_STATUS } from '@Constants/matchUpStatusConstants';
import { MISSING_MATCHUPS } from '@Constants/errorConditionConstants';
import type { Tournament } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

type GetMatchUpsStatsArgs = {
  profileBands?: { [band: string]: number };
  tournamentRecord?: Tournament;
  matchUps: HydratedMatchUp[];
};
/** the percentage of matchUps in each competitive band, and of walkovers and retirements */
export type CompetitiveBands = { [band in 'COMPETITIVE' | 'ROUTINE' | 'DECISIVE' | 'WALKOVER' | 'RETIRED']?: number };

export function getMatchUpsStats({ profileBands, tournamentRecord, matchUps }: GetMatchUpsStatsArgs): ResultType & {
  competitiveBands?: CompetitiveBands;
} {
  if (!validMatchUps(matchUps)) return { error: MISSING_MATCHUPS };

  // each matchUp is banded by the policy that applies where it sits (draw > event > tournament)
  const bandsFor = (matchUp: HydratedMatchUp) =>
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- falsy profileBands fall back to the policy bands too
    profileBands || resolveCompetitiveBands({ tournamentRecord, matchUp });

  const relevantMatchUps = matchUps.filter(({ winningSide }) => winningSide);

  const walkoverCount = relevantMatchUps.filter(
    ({ matchUpStatus }) => matchUpStatus === WALKOVER_STATUS || matchUpStatus === DEFAULTED,
  ).length;

  const pctspd: { [key: string]: number } = {
    [COMPETITIVE]: 0,
    [ROUTINE]: 0,
    [DECISIVE]: 0,
    [WALKOVER]: walkoverCount,
  };
  for (const matchUp of relevantMatchUps) {
    const spread = pctSpread([getScoreComponents(matchUp)]);
    if (!spread.length) continue; // no games: counted above as a walkover or default
    pctspd[getBand(spread, bandsFor(matchUp))] += 1;
  }
  const total: number = Object.keys(pctspd).reduce((a, k) => (pctspd[k] || 0) + a, 0);

  const competitiveBands = Object.keys(pctspd).map((k) => {
    const value = Number.parseFloat((pctspd[k] / total).toFixed(4));
    return {
      [k]: value * 100,
    };
  });

  const retiredCount = relevantMatchUps.filter(({ matchUpStatus }) => matchUpStatus === RETIRED).length;

  competitiveBands.push({
    [RETIRED]: Number.parseFloat((retiredCount / total).toFixed(4)) * 100,
  });

  return {
    competitiveBands: Object.assign({}, ...competitiveBands),
    ...SUCCESS,
  };
}
