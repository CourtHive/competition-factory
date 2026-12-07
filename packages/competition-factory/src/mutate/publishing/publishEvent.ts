import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { modifyEventPublishStatus } from '@Mutate/events/modifyEventPublishStatus';
import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { decorateResult } from '@Functions/global/decorateResult';
import { addNotice, getTopics } from '@Global/state/globalState';
import { getEventData } from '@Query/event/getEventData';
import type { GetEventDataArgs } from '@Query/event/getEventData';

// constants and types
import { DRAW_DEFINITION_NOT_FOUND, INVALID_EMBARGO, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { EVENT, OBJECT, OF_TYPE, TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import type { DrawPublishingDetails, PublishingDetail, ScheduledRoundDetail } from '@Types/publishingTypes';
import { type EventPublishStatus, PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import { Event, Tournament } from '@Types/tournamentTypes';
import { PUBLISH_EVENT } from '@Constants/topicConstants';
import { PUBLIC } from '@Constants/timeItemConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { isValidEmbargoDate } from '@Tools/dateTime';
import type { EventData } from '@Types/viewTypes';

export type PublishEventArgs = {
  includePositionAssignments?: boolean; // include positionAssignments in eventData
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord: Tournament;
  removePriorValues?: boolean;
  returnEventData?: boolean;
  /** passed to getEventData when `returnEventData` is true */
  eventDataParams?: Partial<GetEventDataArgs>;
  drawIds?: string[];
  status?: string;
  event?: Event;

  drawDetails?: { [key: string]: DrawPublishingDetails }; // if no keys, all published

  drawIdsToRemove?: string[];
  drawIdsToAdd?: string[];
};

export function publishEvent(params: PublishEventArgs): ResultType & { eventData?: EventData } {
  const paramsCheck = checkRequiredParameters(params, [
    { [TOURNAMENT_RECORD]: true, [EVENT]: true },
    { eventDataParams: false, [OF_TYPE]: OBJECT },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const {
    includePositionAssignments,
    removePriorValues,
    tournamentRecord,
    status = PUBLIC,
    event,

    drawIdsToRemove,
    drawIdsToAdd,
  } = params;

  const { appliedPolicies } = getAppliedPolicies({ tournamentRecord, event });
  const policyDefinitions = {
    ...appliedPolicies,
    ...params.policyDefinitions,
  };

  const eventDrawIds = event?.drawDefinitions?.map(({ drawId }) => drawId) ?? [];

  const keyedDrawIds = params.drawDetails ? Object.keys(params.drawDetails) : [];
  const specifiedDrawIds = keyedDrawIds.length ? [] : params.drawIds;

  const drawIdsToValidate = (drawIdsToAdd ?? []).concat(
    ...(drawIdsToRemove ?? []),
    ...(specifiedDrawIds ?? []),
    ...keyedDrawIds,
  );

  const drawIdValidation = validateDrawIds({ drawIdsToValidate, eventDrawIds });
  if (drawIdValidation?.error) return drawIdValidation;

  const embargoValidation = validateEmbargoValues(params.drawDetails);
  if (embargoValidation?.error) return embargoValidation;

  const pubStatus = getEventPublishStatus({ event, status });

  const drawDetails = buildExistingDrawDetails({ pubStatus, eventDrawIds });

  applyDrawIdPublishState({
    drawDetails,
    eventDrawIds,
    drawIdsToValidate,
    drawIdsToRemove,
    drawIdsToAdd,
    specifiedDrawIds,
  });

  for (const drawId of eventDrawIds) {
    if (params.drawDetails?.[drawId]) {
      const result = mergeDrawDetail({
        priorPublishingDetail: pubStatus?.drawDetails?.[drawId]?.publishingDetail,
        newDetail: params.drawDetails[drawId],
        drawDetails,
        drawId,
        event,
      });
      if (result?.error) return result;
    }
  }

  modifyEventPublishStatus({
    statusObject: { drawDetails },
    removePriorValues,
    status,
    event,
  });

  const { topics } = getTopics();
  const notify = topics.includes(PUBLISH_EVENT);

  const eventData =
    notify || params.returnEventData
      ? getEventData({
          includePositionAssignments,
          ...params.eventDataParams,
          usePublishState: true,
          tournamentRecord,
          policyDefinitions,
          event,
        })?.eventData
      : undefined;

  // announced (and so factory-stamped) whether or not anything subscribes: gated on the subscription, the stored
  // record depended on who was listening. Only a subscriber's payload carries the event data, which is costly to build.
  addNotice({
    // eventId is carried on the envelope, NOT only inside eventData.eventInfo. Consumers that need
    // just the id (cache eviction, fan-out routing) previously had to reach through the whole
    // payload for it — which is what keeps `eventData` mandatory.
    payload: { eventData, eventId: event?.eventId, tournamentId: tournamentRecord.tournamentId },
    topic: PUBLISH_EVENT,
  });

  return { ...SUCCESS, eventData };
}

function validateDrawIds({ drawIdsToValidate, eventDrawIds }: { drawIdsToValidate: string[]; eventDrawIds: string[] }) {
  const invalidDrawIds = drawIdsToValidate.filter((drawId) => !eventDrawIds.includes(drawId));
  if (invalidDrawIds.length) {
    return decorateResult({
      result: { error: DRAW_DEFINITION_NOT_FOUND },
      context: { invalidDrawIds },
    });
  }
  return undefined;
}

function hasInvalidEmbargo(embargo?: string): boolean {
  return !!embargo && !isValidEmbargoDate(embargo);
}

function validateEmbargoValues(drawDetailsParam: PublishEventArgs['drawDetails']) {
  if (!drawDetailsParam) return undefined;

  for (const drawId of Object.keys(drawDetailsParam)) {
    const detail = drawDetailsParam[drawId];
    if (hasInvalidEmbargo(detail.publishingDetail?.embargo)) {
      return { error: INVALID_EMBARGO };
    }

    const stageError = validateDetailEmbargoes(detail.stageDetails);
    if (stageError) return stageError;

    const structureError = validateStructureDetailEmbargoes(detail.structureDetails);
    if (structureError) return structureError;
  }
  return undefined;
}

function validateDetailEmbargoes(details?: Record<string, ScheduledRoundDetail>) {
  if (!details) return undefined;
  for (const key of Object.keys(details)) {
    if (hasInvalidEmbargo(details[key].embargo)) {
      return { error: INVALID_EMBARGO };
    }
  }
  return undefined;
}

function validateStructureDetailEmbargoes(structureDetails: DrawPublishingDetails['structureDetails']) {
  if (!structureDetails) return undefined;
  for (const id of Object.keys(structureDetails)) {
    const sd = structureDetails[id];
    if (hasInvalidEmbargo(sd.embargo)) {
      return { error: INVALID_EMBARGO };
    }
    if (sd.scheduledRounds) {
      const roundError = validateDetailEmbargoes(sd.scheduledRounds);
      if (roundError) return roundError;
    }
  }
  return undefined;
}

function buildExistingDrawDetails({
  pubStatus,
  eventDrawIds,
}: {
  pubStatus?: EventPublishStatus;
  eventDrawIds: string[];
}) {
  return Object.keys(pubStatus?.drawDetails ?? {})
    .filter((drawId) => eventDrawIds.includes(drawId))
    .reduce<Record<string, DrawPublishingDetails>>((details, drawId) => {
      details[drawId] = pubStatus!.drawDetails![drawId];
      return details;
    }, {});
}

function applyDrawIdPublishState({
  drawDetails,
  eventDrawIds,
  drawIdsToValidate,
  drawIdsToRemove,
  drawIdsToAdd,
  specifiedDrawIds,
}: {
  drawDetails: Record<string, DrawPublishingDetails>;
  eventDrawIds: string[];
  drawIdsToValidate: string[];
  drawIdsToRemove?: string[];
  drawIdsToAdd?: string[];
  specifiedDrawIds?: string[];
}) {
  for (const drawId of eventDrawIds) {
    if (!drawIdsToValidate.length || drawIdsToValidate.includes(drawId)) {
      if (drawIdsToRemove?.includes(drawId) || (specifiedDrawIds?.length && !specifiedDrawIds.includes(drawId))) {
        drawDetails[drawId] = {
          ...drawDetails[drawId],
          publishingDetail: { published: false },
        };
      } else if (drawIdsToAdd?.includes(drawId) || specifiedDrawIds?.includes(drawId) || !specifiedDrawIds?.length) {
        drawDetails[drawId] = {
          ...drawDetails[drawId],
          publishingDetail: { published: true },
        };
      }
    }
  }
}

/**
 * The draw's own publishingDetail after a drawDetails write.
 *
 * - Given: used as given, and an explicit `published: false` is honoured. This read
 *   `if (structureIdsToAdd || stagesToAdd)`, always true because both default to `[]`, so every
 *   drawDetails write published the draw whatever it said.
 * - Omitted: the draw's prior detail stands, embargo included. A write that only touches structures
 *   or stages is not a decision about the draw, and resetting it to `{}` silently lifted the draw
 *   embargo.
 *
 * Keying a draw publishes it unless `published: false` is explicit, and adding structures or stages
 * always does, as before.
 */
type ResolvePublishingDetailArgs = {
  priorPublishingDetail?: PublishingDetail;
  newDetail: DrawPublishingDetails;
  structureIdsToAdd: string[];
  stagesToAdd: string[];
};

function resolvePublishingDetail({
  priorPublishingDetail,
  structureIdsToAdd,
  stagesToAdd,
  newDetail,
}: ResolvePublishingDetailArgs): PublishingDetail {
  const publishingDetail = { ...(newDetail.publishingDetail ?? priorPublishingDetail) };
  if (publishingDetail.published === undefined || structureIdsToAdd.length || stagesToAdd.length) {
    publishingDetail.published = true;
  }
  return publishingDetail;
}

function mergeDrawDetail({
  priorPublishingDetail,
  drawDetails,
  newDetail,
  drawId,
  event,
}: {
  priorPublishingDetail?: PublishingDetail;
  newDetail: DrawPublishingDetails;
  drawDetails: Record<string, DrawPublishingDetails>;
  drawId: string;
  event?: Event;
}) {
  // copies: the stage and structure changes below write into these, and the objects a caller supplied are theirs
  const suppliedStructureDetails = newDetail.structureDetails ?? drawDetails[drawId].structureDetails;
  const structureDetails = suppliedStructureDetails && { ...suppliedStructureDetails };
  const stageDetails = { ...(newDetail.stageDetails ?? drawDetails[drawId].stageDetails) };

  const { structureIdsToRemove = [], structureIdsToAdd = [], stagesToRemove = [], stagesToAdd = [] } = newDetail;

  const publishingDetail = resolvePublishingDetail({
    priorPublishingDetail,
    structureIdsToAdd,
    stagesToAdd,
    newDetail,
  });

  drawDetails[drawId] = {
    publishingDetail,
    structureDetails,
    stageDetails,
  };

  if (structureIdsToAdd.length || structureIdsToRemove.length) {
    const result = applyStructureChanges({
      drawDetails,
      drawId,
      structureIdsToAdd,
      structureIdsToRemove,
      structureDetails,
      event,
    });
    if (result?.error) return result;
  }

  const drawStages = (
    event?.drawDefinitions?.find((drawDefinition) => drawDefinition.drawId === drawId)?.structures ?? []
  ).map(({ stage }) => stage);

  applyStageChanges({ stageDetails, stagesToAdd, stagesToRemove, drawStages });

  if (stagesToAdd.length || stagesToRemove.length) {
    drawDetails[drawId].stageDetails = stageDetails;
  }

  return undefined;
}

function applyStructureChanges({
  drawDetails,
  drawId,
  structureIdsToAdd,
  structureIdsToRemove,
  structureDetails,
  event,
}: {
  drawDetails: Record<string, DrawPublishingDetails>;
  drawId: string;
  structureIdsToAdd: string[];
  structureIdsToRemove: string[];
  structureDetails: DrawPublishingDetails['structureDetails'];
  event?: Event;
}) {
  const drawStructureIds = (
    event?.drawDefinitions?.find((drawDefinition) => drawDefinition.drawId === drawId)?.structures ?? []
  ).map(({ structureId }) => structureId);
  const structureIdsToValidate = (structureIdsToAdd ?? []).concat(structureIdsToRemove ?? []);
  const invalidStructureIds = structureIdsToValidate.filter((structureId) => !drawStructureIds.includes(structureId));
  if (invalidStructureIds.length) {
    return decorateResult({
      result: { error: STRUCTURE_NOT_FOUND },
      context: { invalidStructureIds },
    });
  }

  structureDetails = structureDetails ?? {};
  for (const structureId of drawStructureIds) {
    if (structureIdsToRemove.includes(structureId)) {
      structureDetails[structureId] = { published: false };
    } else {
      structureDetails[structureId] = { published: true };
    }
  }

  drawDetails[drawId].structureDetails = structureDetails;
  return undefined;
}

function applyStageChanges({
  stageDetails,
  stagesToAdd,
  stagesToRemove,
  drawStages,
}: {
  stageDetails: NonNullable<DrawPublishingDetails['stageDetails']>;
  stagesToAdd: string[];
  stagesToRemove: string[];
  // A stored structure may omit its stage. The two property lookups below use it as a key.
  drawStages;
}) {
  if (stagesToAdd.length) {
    for (const stage of stagesToAdd) {
      stageDetails[stage] = { published: true };
    }

    for (const stage of drawStages) {
      if (!stageDetails[stage]) {
        stageDetails[stage] = { published: false };
      }
    }
  }
  if (stagesToAdd.length || stagesToRemove.length) {
    for (const stage of stagesToRemove) {
      stageDetails[stage] = { published: false };
    }

    for (const stage of drawStages) {
      if (!stageDetails[stage]) {
        stageDetails[stage] = { published: true };
      }
    }
  }
}
