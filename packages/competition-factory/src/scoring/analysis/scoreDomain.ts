import type { CompetitionProfile } from '@Types/competitionProfile';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import type { ScoreDomain } from '@Types/policyShapes';
import type { Set } from '@Types/tournamentTypes';

// constants
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';

/** Game and tiebreak scores are whole numbers from 0 unless a scoring policy or a draw's competition profile says otherwise. */
export const DEFAULT_SCORE_DOMAIN: ScoreDomain = { min: 0, integer: true };

/** A draw's competitionProfile scoreDomain takes precedence over the scoring policy's, which takes precedence over the default. */
export function resolveScoreDomain({
  competitionProfile,
  appliedPolicies,
}: {
  competitionProfile?: CompetitionProfile;
  appliedPolicies?: PolicyDefinitions;
}): ScoreDomain {
  return competitionProfile?.scoreDomain ?? appliedPolicies?.[POLICY_TYPE_SCORING]?.scoreDomain ?? DEFAULT_SCORE_DOMAIN;
}

/** Whether a recorded score value lies in the domain; an absent value is not a score and is not checked. */
export function isInScoreDomain(value: unknown, scoreDomain: ScoreDomain = DEFAULT_SCORE_DOMAIN): boolean {
  if (value === undefined || value === null) return true;
  // a feed may send a score as a numeric string ('0'): it is read as its number, as the score validator always has
  const numeric = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return false;
  if (scoreDomain.integer && !Number.isInteger(numeric)) return false;
  if (typeof scoreDomain.min === 'number' && numeric < scoreDomain.min) return false;
  return !(typeof scoreDomain.max === 'number' && numeric > scoreDomain.max);
}

const SCORE_ATTRIBUTES = ['side1Score', 'side2Score', 'side1TiebreakScore', 'side2TiebreakScore'] as const;

/** The first game or tiebreak score in the sets that lies outside the domain, if any. */
export function scoreDomainViolation(
  sets: Set[] | undefined,
  scoreDomain: ScoreDomain,
): { setNumber?: number; attribute: string; value: unknown } | undefined {
  for (const set of sets ?? []) {
    for (const attribute of SCORE_ATTRIBUTES) {
      if (!isInScoreDomain(set[attribute], scoreDomain))
        return { setNumber: set.setNumber, attribute, value: set[attribute] };
    }
  }
  return undefined;
}
