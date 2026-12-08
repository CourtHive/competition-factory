import type { SchedulingCategoryTimes } from '@Types/factoryTypes';

/**
 * The first times block that has an entry for the category. Within a block the most specific entry wins whatever its
 * position: one naming the category (entries listing more names first, as before), then one naming its type, then a
 * catch-all naming neither. The blocks are read, never reordered.
 */
export function findCategoryTiming<T extends SchedulingCategoryTimes>({
  timesBlockArray,
  categoryName,
  categoryType,
}: {
  timesBlockArray: (T[] | undefined)[];
  categoryName?: string;
  categoryType?: string;
}) {
  return timesBlockArray
    .filter((f): f is T[] => Array.isArray(f))
    .map((times) => {
      const entries = times
        .filter((entry) => entry && typeof entry === 'object')
        .toSorted((a, b) => (b.categoryNames?.length ?? 0) - (a.categoryNames?.length ?? 0));
      return (
        entries.find(({ categoryNames }) => categoryName !== undefined && categoryNames?.includes(categoryName)) ??
        entries.find(({ categoryTypes }) => categoryType !== undefined && categoryTypes?.includes(categoryType)) ??
        entries.find(({ categoryTypes, categoryNames }) => !categoryNames?.length && !categoryTypes?.length)
      );
    })
    .find(Boolean);
}
