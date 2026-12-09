// constants and types
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import type { CategoryUnion } from '@Types/tournamentTypes';

// keyed by the union, so the compiler holds it complete without the enum at run time
const CATEGORY_TYPES: Record<CategoryUnion, true> = { AGE: true, BOTH: true, RATING: true };

/** a CategoryEnum member */
export const isCategoryType = (value: unknown): value is CategoryUnion =>
  typeof value === 'string' && Object.hasOwn(CATEGORY_TYPES, value);

/** A category's `type`, when given, is a CategoryEnum member: anything else was stored as given. */
export function categoryTypeRefusal(
  category: unknown,
): { error: ErrorType; context: { categoryType: unknown } } | undefined {
  const type = typeof category === 'object' && category !== null && 'type' in category ? category.type : undefined;
  if (type === undefined || isCategoryType(type)) return undefined;
  return { error: INVALID_VALUES, context: { categoryType: type } };
}
