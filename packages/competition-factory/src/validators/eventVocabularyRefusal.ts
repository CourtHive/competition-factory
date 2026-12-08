import { categoryTypeRefusal } from './categoryTypeRefusal';

// constants and types
import type { SurfaceCategoryUnion, TournamentLevelUnion } from '@Types/tournamentTypes';
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';

// each vocabulary keyed by its union, so the compiler holds it complete; the enums are not imported at run time, which
// would bring the whole types module into every bundle that validates an event
const SURFACE_CATEGORY_KEYS: Record<SurfaceCategoryUnion, true> = {
  ARTIFICIAL: true,
  CARPET: true,
  CLAY: true,
  GRASS: true,
  HARD: true,
};
const TOURNAMENT_LEVEL_KEYS: Record<TournamentLevelUnion, true> = {
  CLUB: true,
  DISTRICT: true,
  INTERNATIONAL: true,
  LOCAL: true,
  NATIONAL: true,
  RECREATIONAL: true,
  REGIONAL: true,
  ZONAL: true,
};
const SURFACE_CATEGORIES: readonly string[] = Object.keys(SURFACE_CATEGORY_KEYS);
const TOURNAMENT_LEVELS: readonly string[] = Object.keys(TOURNAMENT_LEVEL_KEYS);

export const isSurfaceCategory = (value: unknown): value is SurfaceCategoryUnion =>
  typeof value === 'string' && SURFACE_CATEGORIES.includes(value);
export const isTournamentLevel = (value: unknown): value is TournamentLevelUnion =>
  typeof value === 'string' && TOURNAMENT_LEVELS.includes(value);

export { categoryTypeRefusal, isCategoryType } from './categoryTypeRefusal';

export type EventVocabularyRefusal = { error: ErrorType; context: Record<string, unknown> };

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
