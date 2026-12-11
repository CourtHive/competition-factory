import { addDrawNotice } from '@Mutate/notifications/drawNotifications';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { nowIso } from '@Tools/clock';

// constants
import { DRAW_DEFINITION_NOT_FOUND, INVALID_TIME_ITEM, MISSING_TIME_ITEM } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import type { DrawDefinition, TimeItem } from '@Types/tournamentTypes';

type AddDrawDefinitionTimeItemArgs = {
  drawDefinition?: DrawDefinition;
  timeItem?: TimeItem;
};
export function addDrawDefinitionTimeItem({ drawDefinition, timeItem: given }: AddDrawDefinitionTimeItemArgs) {
  if (!drawDefinition) return { error: DRAW_DEFINITION_NOT_FOUND };
  if (!given) return { error: MISSING_TIME_ITEM };
  // the draw stores its own copy: its createdAt stamp would otherwise be written to the caller's object
  const timeItem = makeDeepCopy(given, false, true);

  const timeItemAttributes = timeItem && Object.keys(timeItem);
  const requiredAttributes = ['itemType', 'itemValue'];
  const validTimeItem =
    requiredAttributes.filter((attribute) => timeItemAttributes.includes(attribute)).length ===
    requiredAttributes.length;

  if (!validTimeItem) return { error: INVALID_TIME_ITEM };

  drawDefinition.timeItems ??= [];
  // Honour a `createdAt` already on the caller's timeItem rather than stamping
  // over it — same convention as `addTimeItem`. timeItem `createdAt` is an
  // ordering key, so an entry recorded at a venue and synced later must keep its
  // own time. Inert when nothing is supplied.
  timeItem.createdAt ??= nowIso();
  drawDefinition.timeItems.push(timeItem);

  addDrawNotice({ drawDefinition });

  return { ...SUCCESS };
}
