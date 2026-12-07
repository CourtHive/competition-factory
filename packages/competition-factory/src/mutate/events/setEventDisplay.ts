import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { modifyEventPublishStatus } from './modifyEventPublishStatus';
import { decorateResult } from '@Functions/global/decorateResult';
import { isObject, objShallowEqual } from '@Tools/objects';

// constants and types
import { MISSING_EVENT, MISSING_TOURNAMENT_RECORD, MISSING_VALUE } from '@Constants/errorConditionConstants';
import type { AttributeFilterTemplate } from '@Types/policyShapes';
import { Event, Tournament } from '@Types/tournamentTypes';
import { PUBLIC } from '@Constants/timeItemConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type ScheduleDetails = {
  attributes: { [key: string]: boolean }; // true indicates display; false indicates excise from data
  dates: string[]; // empty array should be fallback for date not found?
};
type DisplayAttributes = {
  participantAttributes?: AttributeFilterTemplate; // attributeFilter template: true indicates display; false indicates excise from data
  scheduleDetails?: ScheduleDetails[];
  [key: string]: unknown; // for extensibility and 3rd party use
  theme?: string;
};

type DisplaySettings = {
  draws: {
    [key: string]: DisplayAttributes; // drawIds as keys
    default: DisplayAttributes;
  };
  [key: string]: unknown; // for extensibility and 3rd party use
};

type SetEventDisplaySettings = {
  displaySettings: DisplaySettings;
  tournamentRecord: Tournament;
  removePriorValues?: boolean;
  eventId?: string;
  status?: string;
  event: Event;
};
export function setEventDisplay({
  removePriorValues,
  tournamentRecord,
  displaySettings,
  status = PUBLIC,
  event,
}: SetEventDisplaySettings): ResultType {
  if (!tournamentRecord) return decorateResult({ result: { error: MISSING_TOURNAMENT_RECORD } });
  if (!event) return decorateResult({ result: { error: MISSING_EVENT } });
  if (!isObject(displaySettings)) return decorateResult({ result: { error: MISSING_VALUE } });

  // combine ScheduleDetails that are equivalent, into new objects: the caller's displaySettings are never changed
  const combinedSettings: DisplaySettings = { ...displaySettings };
  if (isObject(displaySettings.draws)) {
    combinedSettings.draws = { ...displaySettings.draws };
    for (const key of Object.keys(displaySettings.draws)) {
      const details = displaySettings.draws[key]?.scheduleDetails ?? [];
      if (details.length) {
        const scheduleDetails: ScheduleDetails[] = [];
        for (const detail of details) {
          const existingDetail = scheduleDetails.find((sd) => objShallowEqual(sd.attributes, detail.attributes));
          if (existingDetail?.dates && detail.dates) {
            existingDetail.dates.push(...detail.dates);
          } else {
            scheduleDetails.push(Array.isArray(detail?.dates) ? { ...detail, dates: [...detail.dates] } : detail);
          }
        }
        combinedSettings.draws[key] = { ...displaySettings.draws[key], scheduleDetails };
      }
    }
  }

  const result = modifyEventPublishStatus({
    statusObject: { displaySettings: combinedSettings },
    removePriorValues,
    status,
    event,
  });
  if (result.error) return result;

  modifyEventNotice({ event, tournamentId: tournamentRecord.tournamentId });

  return { ...SUCCESS };
}
