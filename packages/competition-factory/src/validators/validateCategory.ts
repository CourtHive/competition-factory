import { parseCategoryAgeDetails, type CategoryAgeDetails } from '@Helpers/categories/parseCategoryAgeDetails';
import { decorateResult } from '@Functions/global/decorateResult';
import { categoryTypeRefusal } from './eventVocabularyRefusal';
import { competitionUtcDate } from '@Tools/clock';
import { isObject } from '@Tools/objects';
import { isNumeric } from '@Tools/math';

// constants and types
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';

function isCategoryObject(value: unknown): value is Record<string, unknown> {
  return isObject(value);
}

export function validateCategory({ category }: { category?: unknown }): ResultType & CategoryAgeDetails {
  if (!isCategoryObject(category)) return { error: INVALID_VALUES };
  const typeRefusal = categoryTypeRefusal(category);
  if (typeRefusal) return decorateResult({ result: { error: typeRefusal.error }, context: typeRefusal.context });

  // no tournament here, so the competition's UTC date, as the engine method resolves it without one
  const categoryDetails = parseCategoryAgeDetails({ category, today: () => ({ date: competitionUtcDate() }) });
  if (categoryDetails.error) return { error: categoryDetails.error };

  const { ratingMax, ratingMin } = category;

  if (ratingMax && !isNumeric(ratingMax))
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { ratingMax },
    });

  if (ratingMin && !isNumeric(ratingMin))
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { ratingMin },
    });

  return { ...categoryDetails };
}
