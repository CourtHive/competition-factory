import type { TimeItem } from '@Types/tournamentTypes';

function getTimeStamp(item: TimeItem) {
  return !item.createdAt ? 0 : new Date(item.createdAt).getTime();
}

type LastVisibleTimeItemValueArgs = {
  visibilityThreshold?: string;
  timeItems: TimeItem[];
  itemType: string;
};
export function latestVisibleTimeItemValue<V = unknown>({ timeItems, itemType }: LastVisibleTimeItemValueArgs) {
  const latestVisible = timeItems
    .filter((timeItem) => timeItem && timeItem.itemType === itemType)
    .sort((a, b) => getTimeStamp(a) - getTimeStamp(b))
    .pop();

  const timeStamp = latestVisible && getTimeStamp(latestVisible);

  return { itemValue: latestVisible?.itemValue as V | undefined, timeStamp };
}
