import { isVisiblyPublished } from '@Query/publishing/isEmbargoed';
import { competitionNow } from '@Tools/clock';

export function getDrawIsPublished({ publishStatus, drawId }) {
  if (publishStatus?.drawDetails) {
    return isVisiblyPublished(publishStatus.drawDetails?.[drawId]?.publishingDetail, competitionNow());
  } else if (publishStatus?.drawIds) {
    return publishStatus.drawIds.includes(drawId);
  }
  return true;
}
