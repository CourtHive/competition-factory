import type { SchedulingCategoryTimes } from '@Types/factoryTypes';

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
    .map((times) =>
      // TODO(B10): This sort reorders the caller's timing table. A catch-all can precede a category-type match.
      times
        .sort((a, b) => (b.categoryNames?.length || 0) - (a.categoryNames?.length || 0))
        .find(
          ({ categoryTypes, categoryNames }) =>
            (!categoryNames?.length && !categoryTypes?.length) ||
            categoryNames?.includes(categoryName!) ||
            categoryTypes?.includes(categoryType!),
        ),
    )
    .find(Boolean);
}
