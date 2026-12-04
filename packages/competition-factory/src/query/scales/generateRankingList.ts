import { computeAwardWindow, isAwardInWindow, rollingPeriodDaysFrom, type AwardWindow } from './awardWindow';
import { applyRetentionAfterAging, RankingParticipantContext } from './retentionAfterAging';
import { applyAuthorityRules, type AuthorityRules } from './authorityRules';
import { DEFAULT_POINT_COMPONENTS } from '@Constants/rankingConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { applyEligibleSourceWindow } from './eligibleSourceWindow';
import { decorateResult } from '@Functions/global/decorateResult';
import { paramRefusal } from '@Helpers/parameters/paramRefusal';
import { processBucketResults } from './processBucketResults';
import type { ResultType } from '@Types/factoryTypes';
import { applyPointDecay } from './applyPointDecay';
import type {
  RankingListBucketBreakdown,
  RankingListWarning,
  CategoryAggregationRule,
  TiebreakCriterion,
  LevelPointsCountback,
  AggregationRules,
  RankingListAward,
  RankingListEntry,
  PointComponent,
  CountingBucket,
  PointPoolModel,
  CategoryScope,
  SourceFilter,
} from '@Types/rankingTypes';

// Re-exported so deep importers of this module keep resolving the type; it is
// the same declaration `@Types/rankingTypes` exports, not a second one.
export type { RankingListEntry, RankingListAward };

type CategoryFilter = {
  ageCategoryCodes?: string[];
  genders?: string[];
  eventTypes?: string[];
};

type GenerateRankingListArgs = AuthorityRules & {
  pointAwards: RankingListAward[];
  aggregationRules?: AggregationRules;
  categoryFilter?: CategoryFilter;
  asOfDate?: string;
  /**
   * Per RankingPolicy.pointPoolModel:
   * - 'per-category' (default): apply categoryFilter + categoryAggregation rules.
   * - 'shared': skip categoryAggregation entirely; categoryFilter still applies
   *   as an eligibility filter on the same pool.
   */
  pointPoolModel?: PointPoolModel;
  /**
   * Receives each policy rule that could not be applied as written (e.g. an
   * `eligibleSourceWindow` over a category that cannot be ordered). The rule is
   * skipped; this is how a caller learns it was.
   */
  onWarning?: (warning: RankingListWarning) => void;
  /**
   * Per-participant facts the awards do not carry. `birthDate` drives
   * `retentionMonthsAfterAging`; without it that rule is not applied and a
   * warning says so.
   */
  participantContext?: RankingParticipantContext;
  /**
   * Head-to-head record between two persons, for the `headToHead` tiebreak
   * criterion: negative when `personIdA` should rank ahead of `personIdB`,
   * positive when behind, 0 when level or unknown. Without it the criterion
   * resolves nothing.
   */
  headToHead?: (personIdA: string, personIdB: string) => number;
};

/**
 * Without `pointAwards` as an array, refuses with `MISSING_VALUE` or `INVALID_VALUES` rather than throwing, so a direct
 * call and an engine call answer alike.
 */
export function generateRankingList(params: GenerateRankingListArgs): RankingListEntry[];
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function generateRankingList(params?: Partial<GenerateRankingListArgs>): RankingListEntry[] | ResultType;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function generateRankingList(params?: Partial<GenerateRankingListArgs>): RankingListEntry[] | ResultType {
  if (!Array.isArray(params?.pointAwards))
    return paramRefusal('pointAwards', params?.pointAwards, 'generateRankingList');
  const {
    pointAwards: awards,
    authorityFilter,
    authorityWeights,
    aggregationRules = {},
    categoryFilter,
    asOfDate,
    pointPoolModel = 'per-category',
    onWarning,
    participantContext,
    headToHead,
  } = params as GenerateRankingListArgs;
  const {
    countingBuckets,
    tiebreakCriteria = [],
    minCountableResults = 0,
    maxResultsPerLevel,
    bestOfCount,
    categoryAggregation = [],
  } = aggregationRules;

  // a criterion the ranking cannot apply is refused rather than read as a tie
  const unknownCriterion = Array.isArray(tiebreakCriteria)
    ? tiebreakCriteria.find((criterion) => !isTiebreakCriterion(criterion))
    : tiebreakCriteria;
  if (unknownCriterion !== undefined) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: { param: 'tiebreakCriteria', criterion: unknownCriterion },
      stack: 'generateRankingList',
    });
  }

  // the rank list's authority rules first, so native and carried awards are scoped and weighted alike (authorityRules.ts)
  const pointAwards = applyAuthorityRules(awards, { authorityFilter, authorityWeights });

  // the one rolling window, for native and carried awards alike (awardWindow.ts)
  const window = computeAwardWindow(asOfDate, rollingPeriodDaysFrom(aggregationRules));

  // Native awards — those matching the categoryFilter directly.
  const nativeFiltered = filterAwards(pointAwards, categoryFilter, window);
  const nativeByPerson = groupByPerson(nativeFiltered);

  // Carried contributions from categoryAggregation rules whose target matches
  // the categoryFilter. Skipped entirely under shared-pool model.
  const carriedByPerson: Record<string, RankingListAward[]> =
    pointPoolModel === 'shared'
      ? {}
      : expandCarriedContributions({
          pointAwards,
          rules: categoryAggregation,
          categoryFilter,
          window,
          asOfDate,
          onWarning,
          participantContext,
        });

  // Participation gating — only meaningful under 'per-category'.
  const eligiblePersonIds = applyParticipationGating({
    nativeByPerson,
    carriedByPerson,
    rules: pointPoolModel === 'shared' ? [] : categoryAggregation,
    categoryFilter,
  });

  // Compute per-person entries on the combined bag.
  const entries: RankingListEntry[] = [];
  for (const personId of eligiblePersonIds) {
    const native = nativeByPerson[personId] ?? [];
    const carried = carriedByPerson[personId] ?? [];
    const entry = computePersonEntry({
      countingBuckets,
      minCountableResults,
      maxResultsPerLevel,
      bestOfCount,
      personId,
      // Decay last, on the combined bag: a carried award ages from its own
      // endDate exactly as a native one does.
      awards: applyPointDecay([...native, ...carried], aggregationRules, asOfDate),
    });
    entries.push(entry);
  }

  sortAndRankEntries(entries, tiebreakCriteria, headToHead);

  return entries;
}

function filterAwards(
  pointAwards: RankingListAward[],
  categoryFilter: CategoryFilter | undefined,
  window: AwardWindow,
): RankingListAward[] {
  let filtered = pointAwards;

  if (categoryFilter) {
    filtered = filtered.filter((award) => {
      if (categoryFilter.ageCategoryCodes?.length) {
        const code = award.category?.ageCategoryCode;
        if (!code || !categoryFilter.ageCategoryCodes.includes(code)) return false;
      }
      if (categoryFilter.genders?.length) {
        const gender = award.category?.gender || award.gender;
        if (!gender || !categoryFilter.genders.includes(gender)) return false;
      }
      return !(
        categoryFilter.eventTypes?.length &&
        (!award.eventType || !categoryFilter.eventTypes.includes(award.eventType))
      );
    });
  }

  return filtered.filter((award) => isAwardInWindow(award, window));
}

function groupByPerson(filtered: RankingListAward[]): Record<string, RankingListAward[]> {
  const byPerson: Record<string, RankingListAward[]> = {};
  for (const award of filtered) {
    const key = award.personId;
    if (!key) continue;
    if (!byPerson[key]) byPerson[key] = [];
    byPerson[key].push(award);
  }
  return byPerson;
}

// ─── Cross-category aggregation ──────────────────────────────────────

function expandCarriedContributions({
  pointAwards,
  rules,
  categoryFilter,
  window,
  asOfDate,
  onWarning,
  participantContext,
}: {
  pointAwards: RankingListAward[];
  rules: CategoryAggregationRule[];
  categoryFilter: CategoryFilter | undefined;
  window: AwardWindow;
  asOfDate: string | undefined;
  onWarning?: (warning: RankingListWarning) => void;
  participantContext?: RankingParticipantContext;
}): Record<string, RankingListAward[]> {
  const carriedByPerson: Record<string, RankingListAward[]> = {};
  if (!rules.length) return carriedByPerson;

  for (const rule of rules) {
    if (!ruleTargetMatchesFilter(rule.target, categoryFilter)) continue;

    // Collect source awards: match rule.source AND survive excludedSourceFilters.
    const sourceAwards = pointAwards.filter(
      (a) => awardMatchesScope(a, rule.source) && !sourceFilterDisqualifies(a, rule.excludedSourceFilters),
    );

    // Restrict to the age groups the rule's eligibleSourceWindow admits;
    // undefined means the window could not be evaluated and the rule is skipped.
    const targetCode = resolveTargetCode(rule.target, categoryFilter);
    const windowed = applyEligibleSourceWindow({
      targetCode,
      awards: sourceAwards,
      onWarning,
      rule,
    });
    if (!windowed) continue;

    // Younger-category results a player brought up with them expire after
    // the rule's retention period.
    const retained = applyRetentionAfterAging({
      awards: windowed,
      participantContext,
      targetCode,
      onWarning,
      asOfDate,
      rule,
    });

    // Apply rolling window before per-person grouping.
    const inWindow = retained.filter((award) => isAwardInWindow(award, window));

    // Group, multiply, cap per (personId, rule).
    const perPersonForRule: Record<string, RankingListAward[]> = {};
    for (const award of inWindow) {
      const personId = award.personId;
      if (!personId) continue;
      const carried = buildCarriedAward(award, rule);
      if (!perPersonForRule[personId]) perPersonForRule[personId] = [];
      perPersonForRule[personId].push(carried);
    }

    // Apply maxCarriedResults cap — keep top-N by `points` per person per rule.
    for (const [personId, carriedAwards] of Object.entries(perPersonForRule)) {
      const ranked = [...carriedAwards].sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
      const capped = rule.maxCarriedResults ? ranked.slice(0, rule.maxCarriedResults) : ranked;
      if (!carriedByPerson[personId]) carriedByPerson[personId] = [];
      carriedByPerson[personId].push(...capped);
    }
  }

  return carriedByPerson;
}

function ruleTargetMatchesFilter(target: CategoryScope, categoryFilter: CategoryFilter | undefined): boolean {
  if (!categoryFilter) return true; // No filter means the rule applies wherever.
  const ageOverlap =
    !categoryFilter.ageCategoryCodes?.length ||
    !target.ageCategoryCodes?.length ||
    target.ageCategoryCodes.some((code) => categoryFilter.ageCategoryCodes!.includes(code));
  if (!ageOverlap) return false;
  const genderOverlap =
    !categoryFilter.genders?.length ||
    !target.genders?.length ||
    target.genders.some((g) => categoryFilter.genders!.includes(g));
  return genderOverlap;
}

// The one target category a list is being generated for: the rule's target
// code that the categoryFilter names, or the rule's only target code.
function resolveTargetCode(target: CategoryScope, categoryFilter: CategoryFilter | undefined): string | undefined {
  const codes = target.ageCategoryCodes ?? [];
  const filterCodes = new Set(categoryFilter?.ageCategoryCodes ?? []);
  const filtered = codes.filter((code) => filterCodes.has(code));
  if (filtered.length === 1) return filtered[0];
  return codes.length === 1 ? codes[0] : undefined;
}

function awardMatchesScope(award: RankingListAward, source: CategoryScope): boolean {
  if (source.ageCategoryCodes?.length) {
    const code = award.category?.ageCategoryCode;
    if (!code || !source.ageCategoryCodes.includes(code)) return false;
  }
  if (source.genders?.length) {
    const gender = award.category?.gender || award.gender;
    if (!gender || !source.genders.includes(gender)) return false;
  }
  if (source.categoryNames?.length) {
    const name = award.category?.categoryName;
    if (!name || !source.categoryNames.includes(name)) return false;
  }
  if (source.ratingTypes?.length) {
    const rt = award.category?.ratingType;
    if (!rt || !source.ratingTypes.includes(rt)) return false;
  }
  return true;
}

function sourceFilterDisqualifies(award: RankingListAward, filters: SourceFilter[] | undefined): boolean {
  if (!filters?.length) return false;
  return filters.some((f) => {
    if (f.levels?.length && award.level !== undefined && f.levels.includes(award.level)) return true;
    if (f.drawTypes?.length && award.drawType && f.drawTypes.includes(award.drawType)) return true;
    if (f.eventTiers?.length && award.eventTier && f.eventTiers.includes(award.eventTier)) return true;
    // ageEligibility is participant-DOB dependent and is deferred until
    // personService integration; treat as non-disqualifying for now.
    return false;
  });
}

function buildCarriedAward(source: RankingListAward, rule: CategoryAggregationRule): RankingListAward {
  // rerateTo is deferred — needs AwardProfile lookup. Multiplier path only here.
  const multiplier = rule.multiplier ?? 1;
  const components: PointComponent[] = rule.carryComponents ?? [
    'positionPoints',
    'perWinPoints',
    'qualityWinPoints',
    'bonusPoints',
  ];

  const carried: RankingListAward = {
    ...source,
    carriedFromRule: rule.ruleName,
    subjectToBucketLimits: rule.subjectToBucketLimits ?? true,
  };

  // Zero out components not in carryComponents.
  const allComponents: PointComponent[] = ['positionPoints', 'perWinPoints', 'qualityWinPoints', 'bonusPoints'];
  for (const c of allComponents) {
    if (!components.includes(c)) {
      carried[c] = 0;
    }
  }

  // Apply multiplier.
  carried.points = Math.round((source.points ?? 0) * multiplier);
  for (const c of components) {
    if (typeof source[c] === 'number') {
      carried[c] = Math.round(source[c] * multiplier);
    }
  }
  if (typeof source.linePoints === 'number') {
    carried.linePoints = Math.round(source.linePoints * multiplier);
  }

  return carried;
}

function applyParticipationGating({
  nativeByPerson,
  carriedByPerson,
  rules,
  categoryFilter,
}: {
  nativeByPerson: Record<string, RankingListAward[]>;
  carriedByPerson: Record<string, RankingListAward[]>;
  rules: CategoryAggregationRule[];
  categoryFilter: CategoryFilter | undefined;
}): string[] {
  const allPersonIds = new Set<string>([...Object.keys(nativeByPerson), ...Object.keys(carriedByPerson)]);
  const eligible: string[] = [];

  // Find rules that gate the target — these constrain who appears in the output.
  const gatingRules = rules.filter((r) => ruleTargetMatchesFilter(r.target, categoryFilter));

  for (const personId of allPersonIds) {
    const nativeCount = nativeByPerson[personId]?.length ?? 0;

    const passes = gatingRules.every((rule) => {
      if (rule.requireParticipationInTarget && nativeCount === 0) return false;
      if (rule.minResultsFromTarget !== undefined && nativeCount < rule.minResultsFromTarget) return false;
      return true;
    });

    if (passes) eligible.push(personId);
  }

  return eligible;
}

// ─── Per-person + sort/rank (unchanged from prior implementation) ────

function computePersonEntry({
  countingBuckets,
  minCountableResults,
  maxResultsPerLevel,
  bestOfCount,
  personId,
  awards,
}: {
  countingBuckets: CountingBucket[] | undefined;
  minCountableResults: number;
  maxResultsPerLevel: Record<number, number> | undefined;
  bestOfCount: number | undefined;
  personId: string;
  awards: RankingListAward[];
}): RankingListEntry {
  let totalPoints = 0;
  let allCountingResults: RankingListAward[] = [];
  let allDroppedResults: RankingListAward[] = [];
  let bucketBreakdown: RankingListBucketBreakdown[] | undefined;
  let bucketTotals: Record<string, number> | undefined;

  if (countingBuckets?.length) {
    bucketBreakdown = [];
    bucketTotals = {};

    for (const [bucketIndex, bucket] of countingBuckets.entries()) {
      const { eventTypes, maxResultsPerLevel: bucketMaxPerLevel, mandatoryRules, weight, bestPerSeries } = bucket;

      // `bucketName` is optional on the policy. Fall back to a positional label
      // so `bucketTotals` never carries an `undefined` key and both views of
      // the bucket agree on what to call it.
      const bucketName = bucket.bucketName ?? `bucket-${bucketIndex}`;
      const pointComponents = bucket.pointComponents ?? DEFAULT_POINT_COMPONENTS;
      const bucketBestOf = bucket.bestOfCount ?? 0;

      let bucketAwards = awards;
      if (eventTypes?.length) {
        bucketAwards = bucketAwards.filter((a) => a.eventType && (eventTypes as string[]).includes(a.eventType));
      }

      // processBucketResults owns the bucket-limited vs additive split.
      const {
        counting,
        dropped,
        bucketTotal: subTotal,
      } = processBucketResults({
        awards: bucketAwards,
        pointComponents,
        bestOfCount: bucketBestOf,
        maxResultsPerLevel: bucketMaxPerLevel,
        mandatoryRules,
        weight,
        bestPerSeries,
      });

      totalPoints += subTotal;
      allCountingResults.push(...counting.map((sa) => sa.award));
      allDroppedResults.push(...dropped.map((sa) => sa.award));

      bucketBreakdown.push({
        bucketName,
        countingResults: counting.map((sa) => sa.award),
        droppedResults: dropped.map((sa) => sa.award),
        bucketTotal: subTotal,
      });

      // Accumulate rather than assign: two buckets sharing a name is a policy
      // error, but summing keeps the reported total truthful instead of
      // silently discarding one of them.
      bucketTotals[bucketName] = (bucketTotals[bucketName] ?? 0) + subTotal;
    }
  } else {
    const { counting, dropped, bucketTotal } = processBucketResults({
      awards,
      pointComponents: DEFAULT_POINT_COMPONENTS,
      bestOfCount: bestOfCount || 0,
      maxResultsPerLevel,
    });

    totalPoints = bucketTotal;
    allCountingResults = counting.map((sa) => sa.award);
    allDroppedResults = dropped.map((sa) => sa.award);
  }

  const entry: RankingListEntry = {
    personId,
    totalPoints,
    rank: 0,
    meetsMinimum: allCountingResults.length >= minCountableResults,
    countingResults: allCountingResults,
    droppedResults: allDroppedResults,
  };

  if (bucketBreakdown) entry.bucketBreakdown = bucketBreakdown;
  if (bucketTotals) entry.bucketTotals = bucketTotals;
  return entry;
}

type TiebreakContext = {
  headToHead?: (personIdA: string, personIdB: string) => number;
  /** How many entries share each totalPoints value. */
  tiedCount: Map<number, number>;
};

function sortAndRankEntries(
  entries: RankingListEntry[],
  tiebreakCriteria: TiebreakCriterion[] | string[],
  headToHead?: (personIdA: string, personIdB: string) => number,
) {
  entries.sort((a, b) => b.totalPoints - a.totalPoints);

  const tiedCount = new Map<number, number>();
  for (const entry of entries) tiedCount.set(entry.totalPoints, (tiedCount.get(entry.totalPoints) ?? 0) + 1);
  const context: TiebreakContext = { headToHead, tiedCount };

  if (tiebreakCriteria.length) {
    entries.sort((a, b) => {
      if (a.totalPoints !== b.totalPoints) return b.totalPoints - a.totalPoints;
      for (const criterion of tiebreakCriteria) {
        const result = applyTiebreaker(criterion, a, b, context);
        if (result !== 0) return result;
      }
      return 0;
    });
  }

  let currentRank = 1;
  for (let i = 0; i < entries.length; i++) {
    if (i > 0 && entries[i].totalPoints === entries[i - 1].totalPoints) {
      const tieResolved = tiebreakCriteria.some((c) => applyTiebreaker(c, entries[i - 1], entries[i], context) !== 0);

      entries[i].rank = tieResolved ? currentRank : entries[i - 1].rank;
    } else {
      entries[i].rank = currentRank;
    }
    currentRank = i + 2;
  }
}

const TIEBREAK_CRITERIA = new Set(['headToHead', 'mostWins', 'highestSingleResult', 'mostCountingResults']);

function isTiebreakCriterion(criterion: unknown): boolean {
  if (typeof criterion === 'string') return TIEBREAK_CRITERIA.has(criterion);
  const levelPoints = (criterion as LevelPointsCountback | undefined)?.levelPoints;
  return !!criterion && typeof criterion === 'object' && Array.isArray(levelPoints) && levelPoints.length > 0;
}

function applyTiebreaker(
  criterion: TiebreakCriterion | string,
  a: RankingListEntry,
  b: RankingListEntry,
  context: TiebreakContext,
): number {
  if (typeof criterion === 'object') return levelPointsCountback(criterion, a, b);

  switch (criterion) {
    case 'headToHead': {
      // Only between exactly two tied entries: across three or more, pairwise
      // results can be circular (A beat B, B beat C, C beat A), which gives no
      // consistent order, so a larger tie is left to the remaining criteria.
      if (!context.headToHead || context.tiedCount.get(a.totalPoints) !== 2) return 0;
      return Math.sign(context.headToHead(a.personId, b.personId));
    }
    case 'highestSingleResult': {
      const aMax = Math.max(0, ...a.countingResults.map((r) => r.points || 0));
      const bMax = Math.max(0, ...b.countingResults.map((r) => r.points || 0));
      return bMax - aMax;
    }
    case 'mostCountingResults': {
      return b.countingResults.length - a.countingResults.length;
    }
    case 'mostWins': {
      const aWins = a.countingResults.reduce((sum, r) => sum + (r.winCount || 0), 0);
      const bWins = b.countingResults.reduce((sum, r) => sum + (r.winCount || 0), 0);
      return bWins - aWins;
    }
    default:
      return 0;
  }
}

// The first level, in the order given, at which one entry's counting results earned more points than the other's.
function levelPointsCountback(criterion: LevelPointsCountback, a: RankingListEntry, b: RankingListEntry): number {
  const { levelPoints = [], eventTypes } = criterion;
  const pointsAt = (entry: RankingListEntry, level: number) =>
    entry.countingResults
      .filter(
        (r) => r.level === level && (!eventTypes?.length || (eventTypes as string[]).includes(r.eventType as string)),
      )
      .reduce((sum, r) => sum + (r.points || 0), 0);

  for (const level of levelPoints) {
    const difference = pointsAt(b, level) - pointsAt(a, level);
    if (difference !== 0) return difference;
  }
  return 0;
}
