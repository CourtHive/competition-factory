import { getTournamentPublishStatus } from '@Query/tournaments/getTournamentPublishStatus';
import { isValidTournamentRecord } from '@Validators/isValidTournamentRecord';
import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { getDrawPublishStatus } from '@Query/event/getDrawPublishStatus';
import { isEmbargoed } from '@Query/publishing/isEmbargoed';
import { getDrawId } from '@Functions/global/extractors';

// constants and types
import { DRAW_DEFINITION_NOT_FOUND, EVENT_NOT_FOUND, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { PUBLIC } from '@Constants/timeItemConstants';
import { ResultType } from '@Types/factoryTypes';
import { findEvent } from '@Acquire/findEvent';
import { isString } from '@Tools/objects';

type GetPublishStateArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  eventIds?: string[];
  drawIds?: string[];
  eventId?: string;
  status?: string;
  drawId?: string;
  event?: Event;
};

export function getPublishState(params: GetPublishStateArgs): ResultType & { publishState?: any } {
  // `status` is the publish STATUS key every read below is taken from (PUBLIC unless the caller names another)
  const { tournamentRecord, drawDefinition, eventIds, eventId, drawIds, drawId, event, status = PUBLIC } = params ?? {};
  if (tournamentRecord && !isValidTournamentRecord(tournamentRecord)) return { error: INVALID_VALUES };

  if (eventId && !event) return { error: EVENT_NOT_FOUND };

  if (Array.isArray(eventIds) && eventIds?.length) {
    const publishState: any = {};
    for (const eventId of eventIds) {
      if (!isString(eventId)) return { error: INVALID_VALUES };
      const event: Event | undefined = findEvent({ tournamentRecord, eventId })?.event;
      if (!event) return { error: EVENT_NOT_FOUND };
      const pubStatus: any = getPubStatus({ event, status });
      publishState[eventId] = pubStatus;
    }
    return { ...SUCCESS, publishState };
  }

  if (event) {
    return getEventPublishState({ event, drawId, drawIds, drawDefinition, status });
  }

  const publishState: any = {};
  const { publishedEventIds, tournamentPublished: eventsPublished } = buildEventPublishState({
    publishState,
    tournamentRecord,
    status,
  });

  const embargoes: EmbargoEntry[] = [];

  if (tournamentRecord) {
    buildTournamentPublishState({
      tournamentPublished: eventsPublished,
      publishedEventIds,
      tournamentRecord,
      publishState,
      embargoes,
      status,
    });
  }

  collectEventEmbargoes({ tournamentRecord, embargoes, status });

  if (embargoes.length) publishState.embargoes = embargoes;

  return { ...SUCCESS, publishState };
}

// one row of publishState.embargoes
type EmbargoEntry = { type: string; id?: string; embargo: string; embargoActive: boolean };

type EventPublishStateArgs = {
  drawDefinition?: DrawDefinition;
  drawIds?: string[];
  drawId?: string;
  status: string;
  event: Event;
};
function getEventPublishState({ event, drawId, drawIds, drawDefinition, status }: EventPublishStateArgs) {
  const pubStatus: any = getPubStatus({ event, status });
  let publishState: any = {};

  if (drawId) {
    if (!drawDefinition) return { error: DRAW_DEFINITION_NOT_FOUND };
    return {
      publishState: {
        status: {
          published: !!pubStatus.status.publishedDrawIds?.includes(drawId),
          drawDetail: pubStatus.status.drawDetails?.[drawId],
        },
        ...SUCCESS,
      },
    };
  }

  if (Array.isArray(drawIds) && drawIds?.length) {
    const eventDrawIds = event.drawDefinitions?.map(getDrawId) ?? [];
    for (const id of drawIds) {
      if (!isString(id)) return { error: INVALID_VALUES };
      if (!eventDrawIds.includes(id)) return { error: DRAW_DEFINITION_NOT_FOUND };
      publishState[id] = {
        status: {
          published: !!pubStatus.status.publishedDrawIds.includes(id),
          drawDetail: pubStatus.status.drawDetails?.[id],
        },
      };
    }
  } else {
    publishState = pubStatus;
  }

  return { ...SUCCESS, publishState };
}

function buildEventPublishState({
  tournamentRecord,
  publishState,
  status,
}: {
  tournamentRecord?: Tournament;
  publishState: Record<string, any>;
  status: string;
}) {
  const publishedEventIds: string[] = [];
  let tournamentPublished = false;

  for (const event of tournamentRecord?.events ?? []) {
    const pubStatus: any = getPubStatus({ event, status });
    publishState[event.eventId] = pubStatus;
    if (pubStatus.status.published) {
      publishedEventIds.push(event.eventId);
      tournamentPublished = true;
    }
    for (const { drawId } of event.drawDefinitions ?? []) {
      const published = pubStatus.status?.publishedDrawIds?.includes(drawId);
      if (published) publishState[drawId] = { status: { published } };
    }
  }

  return { publishedEventIds, tournamentPublished };
}

function buildTournamentPublishState({
  publishState,
  tournamentRecord,
  tournamentPublished,
  publishedEventIds,
  embargoes,
  status,
}: {
  tournamentPublished: boolean;
  tournamentRecord: Tournament;
  publishedEventIds: string[];
  embargoes: EmbargoEntry[];
  publishState: Record<string, any>;
  status: string;
}) {
  const pubStatus: any = getTournamentPublishStatus({ tournamentRecord, status });
  publishState.tournament = pubStatus ?? {};
  // information, order of play and participants are each a tournament-level component; any one of them,
  // or any event with a published draw, makes the tournament published
  if (pubStatus?.info?.published || pubStatus?.orderOfPlay?.published || pubStatus?.participants?.published) {
    tournamentPublished = true;
  }
  publishState.tournament.status = { published: tournamentPublished, publishedEventIds };

  // Information is listed alongside the other embargoes for reporting, but it is the one embargo that
  // actually WITHHOLDS the tournament from a listing — see `getTournamentVisibleFrom`. The others are
  // intent-only at tournament level: an embargoed order of play still leaves the tournament listed.
  if (pubStatus?.info?.embargo) {
    embargoes.push({
      type: 'information',
      embargo: pubStatus.info.embargo,
      embargoActive: isEmbargoed(pubStatus.info),
    });
  }
  if (pubStatus?.orderOfPlay?.embargo) {
    embargoes.push({
      type: 'orderOfPlay',
      embargo: pubStatus.orderOfPlay.embargo,
      embargoActive: isEmbargoed(pubStatus.orderOfPlay),
    });
  }
  // one entry per date released on its own clock; `id` is the date
  for (const [date, embargo] of Object.entries(pubStatus?.orderOfPlay?.dateEmbargoes ?? {})) {
    embargoes.push({
      type: 'orderOfPlayDate',
      id: date,
      embargo: embargo as string,
      embargoActive: isEmbargoed({ embargo: embargo as string }),
    });
  }
  if (pubStatus?.participants?.embargo) {
    embargoes.push({
      type: 'participants',
      embargo: pubStatus.participants.embargo,
      embargoActive: isEmbargoed(pubStatus.participants),
    });
  }

  return tournamentPublished;
}

function collectEventEmbargoes({
  tournamentRecord,
  embargoes,
  status,
}: {
  tournamentRecord?: Tournament;
  embargoes: EmbargoEntry[];
  status: string;
}) {
  for (const event of tournamentRecord?.events ?? []) {
    const eventPubStatus = getEventPublishStatus({ event, status });
    const drawDetails = eventPubStatus?.drawDetails ?? {};
    for (const [drawId, detail] of Object.entries(drawDetails) as [string, any][]) {
      collectDrawEmbargoes({ drawId, detail, embargoes });
    }
  }
}

function collectDrawEmbargoes({ drawId, detail, embargoes }) {
  if (detail?.publishingDetail?.embargo) {
    embargoes.push({
      type: 'draw',
      id: drawId,
      embargo: detail.publishingDetail.embargo,
      embargoActive: isEmbargoed(detail.publishingDetail),
    });
  }
  for (const [stage, stageDetail] of Object.entries(detail?.stageDetails ?? {}) as [string, any][]) {
    if (stageDetail?.embargo) {
      embargoes.push({
        type: 'stage',
        id: `${drawId}:${stage}`,
        embargo: stageDetail.embargo,
        embargoActive: isEmbargoed(stageDetail),
      });
    }
  }
  for (const [structureId, structureDetail] of Object.entries(detail?.structureDetails ?? {}) as [string, any][]) {
    if (structureDetail?.embargo) {
      embargoes.push({
        type: 'structure',
        id: structureId,
        embargo: structureDetail.embargo,
        embargoActive: isEmbargoed(structureDetail),
      });
    }
    collectScheduledRoundEmbargoes({ structureId, structureDetail, embargoes });
  }
}

function collectScheduledRoundEmbargoes({ structureId, structureDetail, embargoes }) {
  if (!structureDetail?.scheduledRounds) return;

  for (const [roundNumber, roundDetail] of Object.entries(structureDetail.scheduledRounds) as [string, any][]) {
    if (roundDetail?.embargo) {
      embargoes.push({
        type: 'scheduledRound',
        id: `${structureId}:round${roundNumber}`,
        embargo: roundDetail.embargo,
        embargoActive: isEmbargoed(roundDetail),
      });
    }
  }
}

function getPubStatus({ event, status }: { event: Event; status: string }): any {
  const eventPubStatus = getEventPublishStatus({ event, status });
  if (!eventPubStatus) return { status: { published: false } };

  const publishedSeeding = {
    published: undefined, // seeding can be present for all entries in an event when no flights have been defined
    seedingScaleNames: [],
    drawIds: [], // seeding can be specific to drawIds
  };

  if (eventPubStatus.seeding) {
    Object.assign(publishedSeeding, eventPubStatus.seeding);
  }

  const drawDetails = eventPubStatus.drawDetails ?? {};
  for (const drawId of event.drawDefinitions?.map(getDrawId) ?? []) {
    if (!drawDetails[drawId]) {
      drawDetails[drawId] = {
        publishingDetail: { published: false },
      };
    }
  }

  // `0` when drawDetails has no keys, which reads like undefined below
  const drawDetailPublishedIds = (drawDetails &&
    Object.keys(drawDetails).length &&
    Object.keys(drawDetails).filter((drawId) => getDrawPublishStatus({ drawDetails, drawId, ignoreEmbargo: true }))) as
    string[] | undefined;

  const publishedDrawIds = drawDetailPublishedIds?.length ? drawDetailPublishedIds : (eventPubStatus.drawIds ?? []);

  // support legacy data where drawIds are not present in drawDetails
  if (publishedDrawIds?.length && !drawDetailPublishedIds?.length) {
    for (const drawId of publishedDrawIds) {
      drawDetails[drawId] = {
        publishingDetail: { published: true },
      };
    }
  }

  const published = publishedDrawIds?.length > 0;

  return {
    status: {
      publishedDrawIds,
      publishedSeeding,
      drawDetails,
      published,
    },
  };
}
