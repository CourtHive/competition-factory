import type { RankingListAward, MandatoryRule } from '@Types/rankingTypes';

export type ScoredAward = {
  award: RankingListAward;
  value: number;
};

type ProcessBucketResultsArgs = {
  awards: RankingListAward[];
  pointComponents: string[];
  bestOfCount: number;
  maxResultsPerLevel?: Record<number, number>;
  mandatoryRules?: MandatoryRule[];
  weight?: number;
  bestPerSeries?: { levels?: number[] };
};

export function processBucketResults({
  awards,
  pointComponents,
  bestOfCount,
  maxResultsPerLevel,
  mandatoryRules,
  weight,
  bestPerSeries,
}: ProcessBucketResultsArgs): {
  counting: ScoredAward[];
  dropped: ScoredAward[];
  bucketTotal: number;
} {
  // 1. Score each award by summing pointComponents, and split off the awards
  //    that are exempt from this bucket's limits.
  //
  //    A categoryAggregation rule with `subjectToBucketLimits: false` says its
  //    carried contribution sums ON TOP of the cap rather than competing for a
  //    slot. That split belongs here, in the helper all three callers share:
  //    `generateRankingList` used to do it inline (twice) and
  //    `getParticipantPoints` did not do it at all, so the two reported
  //    different totals for the same awards.
  const scoredAwards: ScoredAward[] = [];
  const additive: ScoredAward[] = [];
  for (const award of awards) {
    let value = 0;
    for (const component of pointComponents) {
      value += typeof award[component] === 'number' ? award[component] : 0;
    }
    (award.subjectToBucketLimits === false ? additive : scoredAwards).push({ award, value });
  }

  // 2. Sort descending by score
  scoredAwards.sort((a, b) => b.value - a.value);

  // 2b. One result per tournament series: the best edition counts, the others are dropped
  const { kept: eligible, dropped: seriesDropped } = bestOfEachSeries(scoredAwards, bestPerSeries);

  // 3. Apply maxResultsPerLevel caps
  let capped = eligible;
  let levelDropped: ScoredAward[] = [...seriesDropped];
  if (maxResultsPerLevel) {
    const levelCounts: Record<number, number> = {};
    capped = [];
    for (const sa of eligible) {
      const lvl = sa.award.level;
      if (lvl === undefined || !maxResultsPerLevel[lvl]) {
        capped.push(sa);
      } else {
        levelCounts[lvl] = (levelCounts[lvl] || 0) + 1;
        if (levelCounts[lvl] <= maxResultsPerLevel[lvl]) {
          capped.push(sa);
        } else {
          levelDropped.push(sa);
        }
      }
    }
  }

  // 4. Mandatory selection + optional fill
  if (mandatoryRules?.length) {
    return weighted(
      withAdditive(processMandatory(capped, levelDropped, bestOfCount, mandatoryRules), additive),
      weight,
    );
  }

  // No mandatory rules — standard bestOfCount
  const counting = bestOfCount > 0 ? capped.slice(0, bestOfCount) : capped;
  const dropped = [...(bestOfCount > 0 ? capped.slice(bestOfCount) : []), ...levelDropped];
  const bucketTotal = counting.reduce((sum, sa) => sum + sa.value, 0);

  return weighted(withAdditive({ counting, dropped, bucketTotal }, additive), weight);
}

/**
 * Keep only the best-valued award of each tournament series (awards arrive sorted best first). An award with no
 * tournamentSeriesId, or at a level outside `levels`, is always kept.
 */
function bestOfEachSeries(
  scoredAwards: ScoredAward[],
  bestPerSeries: { levels?: number[] } | undefined,
): { kept: ScoredAward[]; dropped: ScoredAward[] } {
  if (!bestPerSeries) return { kept: scoredAwards, dropped: [] };

  const { levels } = bestPerSeries;
  const seen = new Set<string>();
  const kept: ScoredAward[] = [];
  const dropped: ScoredAward[] = [];
  for (const sa of scoredAwards) {
    const { tournamentSeriesId: series, level } = sa.award;
    const applies = series && (!levels || levels.includes(level as number));
    if (applies && seen.has(series)) {
      dropped.push(sa);
    } else {
      if (applies) seen.add(series);
      kept.push(sa);
    }
  }
  return { kept, dropped };
}

/**
 * Scale the bucket's total by its policy weight (ITF Junior counts a quarter of the six best doubles results).
 * Selection is by unweighted value, so a uniform weight cannot change which results count; the awards keep their
 * own points and only the total is scaled.
 */
function weighted(
  result: { counting: ScoredAward[]; dropped: ScoredAward[]; bucketTotal: number },
  weight: number | undefined,
): { counting: ScoredAward[]; dropped: ScoredAward[]; bucketTotal: number } {
  if (weight === undefined || weight === 1) return result;
  return { ...result, bucketTotal: result.bucketTotal * weight };
}

/**
 * Fold the bucket-limit-exempt awards back in: they always count, are never
 * dropped, and their value is added to the total. Appended after the selected
 * awards so the order callers already observed is unchanged.
 */
function withAdditive(
  result: { counting: ScoredAward[]; dropped: ScoredAward[]; bucketTotal: number },
  additive: ScoredAward[],
): { counting: ScoredAward[]; dropped: ScoredAward[]; bucketTotal: number } {
  if (!additive.length) return result;

  return {
    counting: [...result.counting, ...additive],
    dropped: result.dropped,
    bucketTotal: result.bucketTotal + additive.reduce((sum, sa) => sum + sa.value, 0),
  };
}

function processMandatory(
  capped: ScoredAward[],
  levelDropped: ScoredAward[],
  bestOfCount: number,
  mandatoryRules: MandatoryRule[],
): {
  counting: ScoredAward[];
  dropped: ScoredAward[];
  bucketTotal: number;
} {
  // Build set of indices already claimed by mandatory rules
  const mandatoryIndices = new Set<number>();

  for (const rule of mandatoryRules) {
    const levelSet = new Set(rule.levels);

    // Collect indices of matching awards (already sorted descending by value)
    const matchingIndices: number[] = [];
    for (let i = 0; i < capped.length; i++) {
      const lvl = capped[i].award.level;
      if (lvl !== undefined && levelSet.has(lvl)) {
        matchingIndices.push(i);
      }
    }

    // If rule has bestOfCount, take only best N; otherwise all
    const selected = rule.bestOfCount ? matchingIndices.slice(0, rule.bestOfCount) : matchingIndices;
    for (const idx of selected) {
      mandatoryIndices.add(idx);
    }
  }

  // Separate mandatory counting from remaining pool
  const mandatoryCounting: ScoredAward[] = [];
  const remaining: ScoredAward[] = [];

  for (let i = 0; i < capped.length; i++) {
    if (mandatoryIndices.has(i)) {
      mandatoryCounting.push(capped[i]);
    } else {
      remaining.push(capped[i]);
    }
  }

  // Fill optional slots: remaining capacity after mandatory results
  let optionalCounting: ScoredAward[];
  let optionalDropped: ScoredAward[];

  if (bestOfCount > 0) {
    const optionalSlots = Math.max(0, bestOfCount - mandatoryCounting.length);
    optionalCounting = remaining.slice(0, optionalSlots);
    optionalDropped = remaining.slice(optionalSlots);
  } else {
    // bestOfCount=0 means count all
    optionalCounting = remaining;
    optionalDropped = [];
  }

  const counting = [...mandatoryCounting, ...optionalCounting];
  const dropped = [...optionalDropped, ...levelDropped];
  const bucketTotal = counting.reduce((sum, sa) => sum + sa.value, 0);

  return { counting, dropped, bucketTotal };
}
