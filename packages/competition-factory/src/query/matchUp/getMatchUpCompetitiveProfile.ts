import { resolveCompetitiveBands, resolveDeltaBands } from './resolveCompetitiveBands';
import { getBand, getScoreComponents, pctSpread } from './scoreComponents';
import { DeltaBand, resolveDeltaBand } from './resolveDeltaBand';
import { getMatchUpRatingDelta } from './getMatchUpRatingDelta';

// constants and types
import { ErrorType, INVALID_VALUES, MISSING_MATCHUP } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import { PolicyDefinitions } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

type GetMatchUpCompetitivenessArgs = {
  policyDefinitions?: PolicyDefinitions;
  singlesForDoubles?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  deltaBands?: DeltaBand[];
  scaleAccessor?: string;
  participantId?: string;
  sideNumber?: number;
  ascending?: boolean;
  scaleName?: string;
  profileBands?: { [band: string]: number };
  structure?: Structure;
  matchUp: MatchUp;
  event?: Event;
};

/**
 * Bands a completed matchUp on both competitive axes.
 *
 * REALIZED (always): `competitiveness` + `pctSpread` from the score spread —
 * unsigned, 0-100, three policy thresholds.
 *
 * SIGNED EXPOSURE (opt-in): `signedDelta` + `deltaBand` from the two sides'
 * rating delta — signed, unbounded, N policy boundaries. Engages ONLY when
 * `scaleName` is supplied, which is also what makes this change invisible to
 * every existing caller: without it the returned object is unchanged.
 *
 * Bands resolve through `resolveCompetitiveBands`: `profileBands`, then a passed
 * `policyDefinitions`, then the policy attached to the structure, draw, event or
 * tournament (nearest first; an inContext matchUp's ids locate them), then the default.
 */
export function getMatchUpCompetitiveProfile({
  singlesForDoubles,
  policyDefinitions,
  tournamentRecord,
  drawDefinition,
  scaleAccessor,
  participantId,
  profileBands,
  deltaBands,
  sideNumber,
  ascending,
  scaleName,
  structure,
  matchUp,
  event,
}: GetMatchUpCompetitivenessArgs): {
  perspectiveSideNumber?: number;
  competitiveness?: string;
  signedDelta?: number;
  deltaBand?: string;
  pctSpread?: number;
  success?: boolean;
  error?: ErrorType;
  info?: string;
} {
  if (!matchUp) return { error: MISSING_MATCHUP };
  const { score, winningSide } = matchUp;

  if (!winningSide) return { error: INVALID_VALUES };

  const scope = { policyDefinitions, tournamentRecord, drawDefinition, structure, matchUp, event };
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- falsy profileBands fall back to the policy bands too
  const bandProfiles = profileBands || resolveCompetitiveBands(scope);

  const scoreComponents = getScoreComponents({ score });
  const spread = pctSpread([scoreComponents]);
  const competitiveness = getBand(spread, bandProfiles);
  const pctSpreadValue = Array.isArray(spread) ? spread[0] : spread;

  const realized = { ...SUCCESS, competitiveness, pctSpread: pctSpreadValue };

  if (!scaleName) return realized;

  const { perspectiveSideNumber, signedDelta, error, info } = getMatchUpRatingDelta({
    singlesForDoubles,
    scaleAccessor,
    participantId,
    sideNumber,
    ascending,
    scaleName,
    matchUp,
  });
  // An unresolvable orientation is a caller configuration error, surfaced
  // rather than folded into a partial result.
  if (error) return { error, info };
  if (signedDelta === undefined) return { ...realized, perspectiveSideNumber };

  const bands = deltaBands ?? resolveDeltaBands(scope);
  // No deltaBands in policy: the delta, and no band. Never a guessed default.
  if (!bands) return { ...realized, perspectiveSideNumber, signedDelta };

  const bandResult = resolveDeltaBand(signedDelta, bands, scaleName);
  if (bandResult.error) return { error: bandResult.error, info: bandResult.info };

  return { ...realized, perspectiveSideNumber, signedDelta, deltaBand: bandResult.band };
}
