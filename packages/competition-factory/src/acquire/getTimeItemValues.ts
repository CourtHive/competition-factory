import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { TimeItem } from '@Types/tournamentTypes';

export function getTimeItemValues({ element }: { element?: { timeItems?: unknown } | null }): Record<string, unknown> {
  if (!element) return { error: INVALID_VALUES };
  if (!element.timeItems) return {};
  if (!Array.isArray(element.timeItems)) return { error: INVALID_VALUES };
  const mapItem = (key: 'itemType', value: 'itemValue') => (a: Record<string, unknown>, i: TimeItem) => {
    if (!i[key]) return a;
    a[i[key]] = i[value];
    return a;
  };
  // TODO(B10): Values follow storage order, so an older entry appended later replaces the newer value.
  return element.timeItems.reduce(mapItem('itemType', 'itemValue'), {});
}
