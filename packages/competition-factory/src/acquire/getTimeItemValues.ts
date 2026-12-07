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
  // applied in chronological order (an undated item as the oldest), so the latest value wins whatever the storage
  // order; the same order the time-item lookup uses
  return [...element.timeItems].sort(byCreatedAt).reduce(mapItem('itemType', 'itemValue'), {});
}

function byCreatedAt(a: TimeItem, b: TimeItem) {
  const time = (item: TimeItem) => {
    const value = item?.createdAt ? new Date(item.createdAt).getTime() : Number.NaN;
    return Number.isNaN(value) ? -Infinity : value;
  };
  const [aTime, bTime] = [time(a), time(b)];
  return aTime === bTime ? 0 : aTime - bTime;
}
