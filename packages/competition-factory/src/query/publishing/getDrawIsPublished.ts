import { isVisiblyPublished } from '@Query/publishing/isEmbargoed';
import { competitionNow } from '@Tools/clock';

import type { EventPublishStatus } from '@Types/factoryTypes';

export function getDrawIsPublished({ publishStatus, drawId }: { publishStatus?: EventPublishStatus; drawId: string }) {
  if (publishStatus?.drawDetails) {
    return isVisiblyPublished(publishStatus.drawDetails?.[drawId]?.publishingDetail, competitionNow());
  } else if (publishStatus?.drawIds) {
    return publishStatus.drawIds.includes(drawId);
  }
  return true;
}
