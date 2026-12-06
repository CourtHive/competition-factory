import { isVisiblyPublished } from '@Query/publishing/isEmbargoed';
import { competitionNow } from '@Tools/clock';

import type { EventPublishStatus } from '@Types/factoryTypes';

export function getDrawPublishStatus({
  drawDetails,
  drawId,
  ignoreEmbargo = false,
}: {
  drawDetails?: EventPublishStatus['drawDetails'];
  drawId: string;
  ignoreEmbargo?: boolean;
}) {
  const details = drawDetails?.[drawId]?.publishingDetail;
  if (ignoreEmbargo) return !!details?.published;
  return isVisiblyPublished(details, competitionNow());
}
