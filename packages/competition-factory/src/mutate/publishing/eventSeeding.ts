import { modifyEventPublishStatus } from '@Mutate/events/modifyEventPublishStatus';
import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { requireParams } from '@Helpers/parameters/requireParams';
import { definedAttributes } from '@Tools/definedAttributes';
import { addNotice } from '@Global/state/globalState';

// constants and types
import { PUBLISH_EVENT_SEEDING, UNPUBLISH_EVENT_SEEDING } from '@Constants/topicConstants';
import type { Event, StageTypeUnion, Tournament } from '@Types/tournamentTypes';
import { TOURNAMENT_RECORD, EVENT } from '@Constants/attributeConstants';
import type { EventPublishedSeeding } from '@Types/factoryTypes';
import { PUBLIC } from '@Constants/timeItemConstants';
import { SUCCESS } from '@Constants/resultConstants';

type SeedingScaleNames = EventPublishedSeeding['seedingScaleNames'];

type PublishEventSeedingArgs = {
  removePriorValues?: boolean;
  stageSeedingScaleNames?: { [stage: string]: string };
  /** a list of scale names, or a map of them keyed as the caller chooses; stored as a map */
  seedingScaleNames?: SeedingScaleNames;
  tournamentRecord: Tournament;
  status?: string;
  drawIds?: string[];
  event: Event;
};
export function publishEventSeeding({
  removePriorValues = true,
  stageSeedingScaleNames,
  seedingScaleNames,
  tournamentRecord,
  status = PUBLIC,
  drawIds = [],
  event,
}: PublishEventSeedingArgs) {
  const paramsCheck = requireParams({ tournamentRecord, event }, [TOURNAMENT_RECORD, EVENT]);
  if (paramsCheck.error) return paramsCheck;

  const eventPubStatus = getEventPublishStatus({ event, status });

  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty string or map is replaced, as before
  const updatedSeedingScaleNames = (eventPubStatus?.seeding?.seedingScaleNames || seedingScaleNames) && {
    ...keyedScaleNames(eventPubStatus?.seeding?.seedingScaleNames),
    ...keyedScaleNames(seedingScaleNames),
  };

  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty string or map is replaced, as before
  const updatedStageSeedingScaleNames = (eventPubStatus?.seeding?.stageSeedingScaleNames || stageSeedingScaleNames) && {
    ...eventPubStatus?.seeding?.stageSeedingScaleNames,
    ...stageSeedingScaleNames,
  };

  const seeding = definedAttributes({
    stageSeedingScaleNames: updatedStageSeedingScaleNames,
    seedingScaleNames: updatedSeedingScaleNames,
    published: true,
    drawIds,
  });

  modifyEventPublishStatus({
    statusObject: { seeding },
    removePriorValues,
    status,
    event,
  });

  addNotice({
    topic: PUBLISH_EVENT_SEEDING,
    payload: {
      tournamentId: tournamentRecord.tournamentId,
      eventId: event.eventId,
      drawIds,
    },
  });

  return { ...SUCCESS };
}

/**
 * A list of scale names is keyed by the names themselves, so names published by successive calls are all kept: keyed
 * by position, a second list overwrote the first.
 */
function keyedScaleNames(scaleNames?: SeedingScaleNames): { [key: string]: string } | undefined {
  if (!Array.isArray(scaleNames)) return scaleNames;
  return Object.fromEntries(
    scaleNames.filter((scaleName) => typeof scaleName === 'string').map((name) => [name, name]),
  );
}

type UnPublishEventSeedingArgs = {
  removePriorValues?: boolean;
  seedingScaleNames?: string[];
  tournamentRecord: Tournament;
  status?: string;
  drawIds?: string[];
  stages?: StageTypeUnion[];
  event: Event;
};
export function unPublishEventSeeding({
  removePriorValues = true,
  seedingScaleNames,
  tournamentRecord,
  status = PUBLIC,
  drawIds,
  stages,
  event,
}: UnPublishEventSeedingArgs) {
  const paramsCheck = requireParams({ tournamentRecord, event }, [TOURNAMENT_RECORD, EVENT]);
  if (paramsCheck.error) return paramsCheck;

  const eventPubStatus = getEventPublishStatus({ event, status });

  // an event published without seeding has none to unpublish: a no-op, as for an event never published
  const seeding = eventPubStatus?.seeding;
  if (seeding) {
    if (Array.isArray(stages) && seeding.stageSeedingScaleNames) {
      for (const stage of stages) {
        if (seeding.stageSeedingScaleNames[stage]) {
          delete seeding.stageSeedingScaleNames[stage];
        }
      }
    }

    if (Array.isArray(seedingScaleNames) && seeding.seedingScaleNames) {
      // publishEventSeeding stores a map (a list it is given is keyed by the names); an older record may hold a list
      const stored = seeding.seedingScaleNames;
      seeding.seedingScaleNames = Array.isArray(stored)
        ? stored.filter((scaleName) => !seedingScaleNames.includes(scaleName))
        : Object.fromEntries(Object.entries(stored).filter(([, scaleName]) => !seedingScaleNames.includes(scaleName)));
    }

    if (Array.isArray(drawIds) && seeding.drawIds) {
      seeding.drawIds = seeding.drawIds.filter((drawId) => !drawIds.includes(drawId));
    }

    if (
      (!Object.values(seeding.stageSeedingScaleNames ?? {}).length &&
        !Object.values(seeding.seedingScaleNames ?? {}).length &&
        !seeding.drawIds?.length) ||
      (!stages && !seedingScaleNames && !drawIds?.length)
    ) {
      delete seeding.stageSeedingScaleNames;
      delete seeding.seedingScaleNames;
      delete seeding.drawIds;
      seeding.published = false;
    }

    modifyEventPublishStatus({
      statusObject: { seeding },
      removePriorValues,
      status,
      event,
    });
  }

  addNotice({
    topic: UNPUBLISH_EVENT_SEEDING,
    payload: {
      tournamentId: tournamentRecord.tournamentId,
      eventId: event.eventId,
    },
  });

  return { ...SUCCESS };
}
