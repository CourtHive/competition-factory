import { getEventTimeItem } from '@Query/base/timeItems';

// constants
import { PUBLIC, PUBLISH, STATUS } from '@Constants/timeItemConstants';
import type { EventPublishStatus } from '@Types/factoryTypes';
import type { Event } from '@Types/tournamentTypes';

type GetEventPublishStatusArgs = {
  event?: Event;
  status?: string;
};
export function getEventPublishStatus({
  event,
  status = PUBLIC,
}: GetEventPublishStatusArgs): EventPublishStatus | undefined {
  const itemType = `${PUBLISH}.${STATUS}`;
  return (
    getEventTimeItem({
      itemType,
      event,
    } as Parameters<typeof getEventTimeItem>[0])?.timeItem?.itemValue as Record<string, EventPublishStatus> | undefined
  )?.[status];
}
