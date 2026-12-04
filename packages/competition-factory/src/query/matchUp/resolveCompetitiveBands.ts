import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { findStructure } from '@Acquire/findStructure';
import { findEvent } from '@Acquire/findEvent';

import POLICY_COMPETITIVE_BANDS_DEFAULT from '@Fixtures/policies/POLICY_COMPETITIVE_BANDS_DEFAULT';
import { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import { POLICY_TYPE_COMPETITIVE_BANDS } from '@Constants/policyConstants';
import type { CompetitiveBandsPolicy } from '@Types/policyShapes';
import { PolicyDefinitions } from '@Types/factoryTypes';
import { DeltaBand } from './resolveDeltaBand';

// an inContext matchUp carries the ids of where it sits
type MatchUpIds = { eventId?: string; drawId?: string; structureId?: string };

type ResolveCompetitiveBandsArgs = {
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  matchUp?: MatchUp | MatchUpIds;
  structure?: Structure;
  event?: Event;
};

/**
 * The competitive bands policy that applies at one place in a tournament.
 *
 * Precedence: a policy the caller passes in `policyDefinitions`, then the policy attached to the
 * structure, the draw, the event and the tournament (nearest first), then the default fixture.
 * When `event`, `drawDefinition` or `structure` are not given, a `matchUp` carrying
 * `eventId`/`drawId`/`structureId` (an inContext matchUp) locates them in `tournamentRecord`.
 */
function appliedBandsPolicy({
  tournamentRecord,
  drawDefinition,
  structure,
  matchUp,
  event,
}: ResolveCompetitiveBandsArgs): CompetitiveBandsPolicy | undefined {
  if (!tournamentRecord) return undefined;

  const { eventId, drawId, structureId } = (matchUp ?? {}) as MatchUpIds;

  if ((!event && eventId) || (!drawDefinition && drawId)) {
    const found = findEvent({ tournamentRecord, eventId, drawId });
    event = event ?? found.event;
    drawDefinition = drawDefinition ?? found.drawDefinition;
  }
  if (!structure && drawDefinition && structureId) {
    structure = findStructure({ drawDefinition, structureId }).structure;
  }

  const { appliedPolicies } = getAppliedPolicies({
    policyTypes: [POLICY_TYPE_COMPETITIVE_BANDS],
    tournamentRecord,
    drawDefinition,
    structure,
    event,
  });
  return appliedPolicies?.[POLICY_TYPE_COMPETITIVE_BANDS] as CompetitiveBandsPolicy | undefined;
}

export function resolveCompetitiveBands(params: ResolveCompetitiveBandsArgs) {
  const explicit = params.policyDefinitions?.[POLICY_TYPE_COMPETITIVE_BANDS];
  if (explicit?.profileBands) return explicit.profileBands;

  const applied = appliedBandsPolicy(params);
  if (applied?.profileBands) return applied.profileBands;

  return POLICY_COMPETITIVE_BANDS_DEFAULT[POLICY_TYPE_COMPETITIVE_BANDS].profileBands;
}

/**
 * The SIGNED exposure axis's `deltaBands`, resolved explicit-argument first,
 * then from applied policies (structure -> draw -> event -> tournament scope).
 *
 * Deliberately asymmetric with `resolveCompetitiveBands` above: there is NO
 * fixture fallback. A caller that has not opted into `deltaBands` gets no
 * bands, and the signed APIs then return the delta with no band rather than a
 * guessed default. The realized thresholds (20/50) are long-standing and
 * load-bearing for existing consumers; the default delta boundaries are an
 * explicitly arbitrary cut taken from one corpus, so stamping band labels
 * derived from them onto everybody's data would be asserting something we have
 * not established. Opting in is one import:
 * `POLICY_COMPETITIVE_BANDS_DEFAULT`, via `fixtures.policies`.
 */
export function resolveDeltaBands(params: ResolveCompetitiveBandsArgs): DeltaBand[] | undefined {
  const explicit = params.policyDefinitions?.[POLICY_TYPE_COMPETITIVE_BANDS];
  if (explicit?.deltaBands) return explicit.deltaBands;

  return appliedBandsPolicy(params)?.deltaBands;
}
