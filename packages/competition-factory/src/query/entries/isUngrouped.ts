import { UNGROUPED, UNPAIRED } from '@Constants/entryStatusConstants';

export function isUngrouped(entryStatus: string | undefined) {
  return ([UNPAIRED, UNGROUPED] as (string | undefined)[]).includes(entryStatus);
}
