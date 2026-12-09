import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { getDrawPublishStatus } from '@Query/event/getDrawPublishStatus';
import { TournamentRecords } from '@Types/factoryTypes';
import { isObject } from '@Tools/objects';

type GetCompetitionPublishedDrawDetailsArgs = {
  tournamentRecords: TournamentRecords;
  /** the publish status key the draw details are read under; each key is published independently */
  status?: string;
};

export function getCompetitionPublishedDrawDetails({
  tournamentRecords,
  status,
}: GetCompetitionPublishedDrawDetailsArgs) {
  const detailsMap: { [key: string]: any } = {};
  const drawIds: string[] = [];

  for (const tournamentRecord of Object.values(tournamentRecords)) {
    for (const event of tournamentRecord.events ?? []) {
      const eventPubStatus = getEventPublishStatus({ event, status });
      const drawDetails = eventPubStatus?.drawDetails;

      if (isObject(drawDetails)) {
        Object.assign(detailsMap, drawDetails);
        drawIds.push(...Object.keys(drawDetails!).filter((drawId) => getDrawPublishStatus({ drawId, drawDetails })));
      } else if (eventPubStatus?.drawIds?.length) {
        // LEGACY - deprecate
        drawIds.push(...eventPubStatus.drawIds);
      }
    }
  }

  return { drawIds, detailsMap };
}
