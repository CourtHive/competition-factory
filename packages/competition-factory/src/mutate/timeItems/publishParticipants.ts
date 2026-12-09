import { resolveTournamentRecords } from '@Helpers/parameters/resolveTournamentRecords';
import { embargoRefusal } from '@Validators/embargoRefusal';
import { addNotice } from '@Global/state/globalState';
import { getTimeItem } from '@Query/base/timeItems';
import { addTimeItem } from './addTimeItem';

// constants
import { MISSING_TOURNAMENT_RECORD, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { PUBLIC, PUBLISH, STATUS } from '@Constants/timeItemConstants';
import { PUBLISH_PARTICIPANTS } from '@Constants/topicConstants';
import type { TournamentPublishState } from '@Types/viewTypes';
import type { TournamentRecords } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';

type PublishParticipantsArgs = {
  tournamentRecords?: TournamentRecords;
  tournamentRecord?: Tournament;
  tournamentId?: string;
  removePriorValues?: boolean;
  /** the publish status written under (default PUBLIC) */
  status?: string;
  /** an ISO instant before which the participants are withheld */
  embargo?: string;
  /** the caller's own display settings, stored as given */
  columns?: unknown;
  language?: string;
};

export function publishParticipants(params: PublishParticipantsArgs) {
  const tournamentRecords = resolveTournamentRecords(params);

  if (!Object.keys(tournamentRecords).length) return { error: MISSING_TOURNAMENT_RECORDS };

  for (const tournamentRecord of Object.values(tournamentRecords)) {
    const result = publish({ ...params, tournamentRecord });
    if (result.error) return result;
  }

  return { ...SUCCESS };
}

function publish({
  removePriorValues,
  tournamentRecord,
  status = PUBLIC,
  embargo,
  columns,
  language,
}: Omit<PublishParticipantsArgs, 'tournamentRecords'>) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const itemType = `${PUBLISH}.${STATUS}`;
  const { timeItem } = getTimeItem({ element: tournamentRecord, itemType });
  const itemValue = (timeItem?.itemValue as Record<string, TournamentPublishState>) || { [status]: {} };
  const participants: any = { published: true };
  const refusal = embargoRefusal(embargo);
  if (refusal) return refusal;
  if (embargo) participants.embargo = embargo;
  if (columns) participants.columns = columns;
  // a record already published under another status holds no entry for this one yet
  itemValue[status] ??= {};
  itemValue[status].participants = participants;
  if (language) itemValue[status].language = language;
  const updatedTimeItem = { itemValue, itemType };

  addTimeItem({
    timeItem: updatedTimeItem,
    element: tournamentRecord,
    removePriorValues,
  });

  addNotice({
    payload: { tournamentId: tournamentRecord.tournamentId },
    topic: PUBLISH_PARTICIPANTS,
  });

  return { ...SUCCESS };
}
