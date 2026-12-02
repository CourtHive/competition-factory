import { isVisiblyPublished } from '@Query/publishing/isEmbargoed';
import { competitionNow } from '@Tools/clock';

export function getDrawPublishStatus({ drawDetails, drawId, ignoreEmbargo = false }) {
  const details = drawDetails?.[drawId]?.publishingDetail;
  if (ignoreEmbargo) return !!details?.published;
  return isVisiblyPublished(details, competitionNow());
}
