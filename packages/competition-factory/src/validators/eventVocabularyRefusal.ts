// constants and types
import { CategoryEnum, SurfaceCategoryEnum, TournamentLevelEnum } from '@Types/tournamentTypes';
import type { CategoryUnion, SurfaceCategoryUnion, TournamentLevelUnion } from '@Types/tournamentTypes';
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';

const CATEGORY_TYPES: readonly string[] = Object.values(CategoryEnum);
const SURFACE_CATEGORIES: readonly string[] = Object.values(SurfaceCategoryEnum);
const TOURNAMENT_LEVELS: readonly string[] = Object.values(TournamentLevelEnum);

export const isCategoryType = (value: unknown): value is CategoryUnion =>
  typeof value === 'string' && CATEGORY_TYPES.includes(value);
export const isSurfaceCategory = (value: unknown): value is SurfaceCategoryUnion =>
  typeof value === 'string' && SURFACE_CATEGORIES.includes(value);
export const isTournamentLevel = (value: unknown): value is TournamentLevelUnion =>
  typeof value === 'string' && TOURNAMENT_LEVELS.includes(value);

export type EventVocabularyRefusal = { error: ErrorType; context: Record<string, unknown> };

/** A category's `type`, when given, is a CategoryEnum member: anything else was stored as given. */
export function categoryTypeRefusal(category: unknown): EventVocabularyRefusal | undefined {
  const type = typeof category === 'object' && category !== null && 'type' in category ? category.type : undefined;
  if (type === undefined || isCategoryType(type)) return undefined;
  return { error: INVALID_VALUES, context: { categoryType: type, validCategoryTypes: [...CATEGORY_TYPES] } };
}

/**
 * An event's closed vocabularies, each when given: its category's type, its surfaceCategory and its eventLevel. A value
 * outside its vocabulary was stored as given, and every reader that compares it then matched nothing.
 */
export function eventVocabularyRefusal(event: {
  surfaceCategory?: unknown;
  eventLevel?: unknown;
  category?: unknown;
}): EventVocabularyRefusal | undefined {
  const categoryRefusal = categoryTypeRefusal(event.category);
  if (categoryRefusal) return categoryRefusal;
  const { surfaceCategory, eventLevel } = event;
  if (surfaceCategory !== undefined && !isSurfaceCategory(surfaceCategory))
    return { error: INVALID_VALUES, context: { surfaceCategory, validSurfaceCategories: [...SURFACE_CATEGORIES] } };
  if (eventLevel !== undefined && !isTournamentLevel(eventLevel))
    return { error: INVALID_VALUES, context: { eventLevel, validEventLevels: [...TOURNAMENT_LEVELS] } };
  return undefined;
}
