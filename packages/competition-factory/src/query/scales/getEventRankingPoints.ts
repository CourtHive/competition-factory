import { getPolicyDefinitions } from '@Query/extensions/getAppliedPolicies';
import { getTournamentPoints } from '@Query/scales/getTournamentPoints';
import { getParticipants } from '@Query/participants/getParticipants';
import { policyRegistry } from '@Global/policyRegistry';

// constants and types
import { EventTypeUnion, TierClassification, Tournament } from '@Types/tournamentTypes';
import type { NamedPointAward, PointAward, RankingPolicy } from '@Types/rankingTypes';
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';
import { PolicyDefinitions } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { DOUBLES } from '@Constants/eventConstants';
import {
  MISSING_EVENT,
  MISSING_POLICY_DEFINITION,
  MISSING_TOURNAMENT_RECORD,
  type ErrorType,
} from '@Constants/errorConditionConstants';

type GetEventRankingPointsArgs = {
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord: Tournament;
  policyName?: string;
  eventId: string;
  level?: number;
};

/**
 * Declared rather than inferred, because the inferred union was not stable.
 *
 * When TypeScript builds a union from these two object literals it may or may
 * not add `error?: undefined` to the success branch, and which it does varied
 * between builds of identical source — one line of churn in every published
 * `.d.ts`. Stating the type pins it.
 *
 * `error?: undefined` is retained deliberately: it is what lets a caller
 * destructure `error` off the result without first narrowing the union, which
 * is how every consumer of this shape is written.
 *
 * The error branch is `ErrorType`, not any one constant: this function returns
 * MISSING_TOURNAMENT_RECORD, MISSING_EVENT and MISSING_POLICY_DEFINITION, and
 * naming a single one of them would compile (they share a shape) while telling
 * the reader something untrue.
 */
type GetEventRankingPointsResult =
  | { error: ErrorType; info?: unknown }
  | {
      success: boolean;
      eventAwards: NamedPointAward[];
      eventName: string | undefined;
      eventType: EventTypeUnion | undefined;
      isDoubles: boolean;
      error?: undefined;
    };

/**
 * Generates ranking points scoped to a single event.
 *
 * Returns a flat array of participant point awards enriched with
 * participantName and participantId for direct display in a table.
 *
 * Unlike getTournamentPoints (which returns personPoints keyed by personId),
 * this returns an array oriented toward event-level display.
 */
export function getEventRankingPoints({
  policyDefinitions,
  tournamentRecord,
  policyName,
  eventId,
  level,
}: GetEventRankingPointsArgs): GetEventRankingPointsResult {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (!eventId) return { error: MISSING_EVENT };

  const event = tournamentRecord.events?.find((e) => e.eventId === eventId);
  if (!event) return { error: MISSING_EVENT };

  // the same precedence getTournamentPoints uses: passed, then attached (the event's, else the tournament's), then by name
  const { policyDefinitions: attachedPolicies } = getPolicyDefinitions({
    policyTypes: [POLICY_TYPE_RANKING_POINTS],
    tournamentRecord,
    event,
  });
  const pointsPolicy =
    policyDefinitions?.[POLICY_TYPE_RANKING_POINTS] ??
    attachedPolicies?.[POLICY_TYPE_RANKING_POINTS] ??
    (policyName ? policyRegistry.lookup({ policyType: POLICY_TYPE_RANKING_POINTS, name: policyName }) : undefined);
  if (!pointsPolicy) {
    return { error: MISSING_POLICY_DEFINITION };
  }

  // Auto-resolve numeric level from tier if not explicitly passed.
  // eventTier overrides tournamentTier.
  const resolvedLevel = level ?? resolveLevelFromTier(event.eventTier ?? tournamentRecord.tournamentTier, pointsPolicy);

  // the resolved policy is passed on, so an event-level policy is not replaced by the tournament's
  const effectivePolicyDefinitions = { ...policyDefinitions, [POLICY_TYPE_RANKING_POINTS]: pointsPolicy };

  const result = getTournamentPoints({
    participantFilters: { eventIds: [eventId] },
    policyDefinitions: effectivePolicyDefinitions as PolicyDefinitions,
    level: resolvedLevel,
    tournamentRecord,
  });

  if (result.error) return result;

  const { personPoints = {}, pairPoints = {}, teamPoints = {} } = result;

  // Build participant lookup: participantId → { name, personId }
  const { participants } = getParticipants({ tournamentRecord });
  const personToParticipant: Record<string, { participantId: string; participantName: string }> = {};
  const participantLookup: Record<string, { participantName: string; personId?: string }> = {};

  for (const p of participants ?? []) {
    participantLookup[p.participantId] = {
      participantName: p.participantName ?? '',
      personId: p.person?.personId,
    };
    if (p.person?.personId) {
      personToParticipant[p.person.personId] = {
        participantId: p.participantId,
        participantName: p.participantName ?? '',
      };
    }
  }

  // Collect awards relevant to this event's draws
  const eventDrawIds = new Set((event.drawDefinitions ?? []).map((d) => d.drawId));

  const eventAwards: NamedPointAward[] = [];

  collectPersonAwards({ personPoints, personToParticipant, eventDrawIds, eventAwards });
  collectLookupAwards({ points: pairPoints, participantLookup, eventDrawIds, eventAwards });
  collectLookupAwards({ points: teamPoints, participantLookup, eventDrawIds, eventAwards });

  // Sort by points descending (a team line award has no position points and sorts as 0), then by participantName
  const sortPoints = (award: NamedPointAward) => ('points' in award ? award.points : 0) || 0;
  eventAwards.sort(
    (a, b) => sortPoints(b) - sortPoints(a) || (a.participantName ?? '').localeCompare(b.participantName ?? ''),
  );

  // Determine if this is a doubles event (for display purposes)
  const isDoubles = event.eventType === DOUBLES;

  return {
    eventAwards,
    eventName: event.eventName,
    eventType: event.eventType,
    isDoubles,
    ...SUCCESS,
  };
}

type AwardCollection = {
  eventAwards: NamedPointAward[];
  eventDrawIds: Set<string>;
};
type DrawAwards = Record<string, Pick<PointAward, 'drawId'>[]>;

function collectPersonAwards({
  personPoints,
  personToParticipant,
  eventDrawIds,
  eventAwards,
}: AwardCollection & {
  personPoints: DrawAwards;
  personToParticipant: Record<string, { participantId: string; participantName: string }>;
}) {
  for (const [personId, awards] of Object.entries(personPoints)) {
    const participant = personToParticipant[personId];
    if (!participant) continue;

    for (const award of awards as any[]) {
      if (!eventDrawIds.has(award.drawId)) continue;
      // a team line award carries linePoints and no position breakdown: NamedPointAward admits it as a LinePointAward
      eventAwards.push({
        ...award,
        participantId: participant.participantId,
        participantName: participant.participantName,
        personId,
      });
    }
  }
}

/**
 * Resolve a numeric ranking level from a TierClassification. Prefer the policy's
 * `tierToLevel[system][value]` mapping; fall back to the tier's own
 * `numericRank` when the policy declares no mapping for that system/value. This
 * lets a federation that stamps the level directly on the tier (e.g. an ingest
 * adapter setting `numericRank` to the resolved level) drive ranking points
 * without every policy enumerating that federation's categories. Returns
 * undefined when neither source yields a level.
 */
function resolveLevelFromTier(
  tier: TierClassification | undefined,
  policy: Pick<RankingPolicy, 'tierToLevel'>,
): number | undefined {
  if (!tier?.system || !tier?.value) return undefined;
  const mapped = policy?.tierToLevel?.[tier.system]?.[tier.value];
  return mapped ?? tier.numericRank;
}

function collectLookupAwards({
  points,
  participantLookup,
  eventDrawIds,
  eventAwards,
}: AwardCollection & { points: DrawAwards; participantLookup: Record<string, { participantName: string }> }) {
  for (const [participantId, awards] of Object.entries(points)) {
    const info = participantLookup[participantId];
    if (!info) continue;

    for (const award of awards as any[]) {
      if (!eventDrawIds.has(award.drawId)) continue;
      eventAwards.push({
        ...award,
        participantId,
        participantName: info.participantName,
      });
    }
  }
}
