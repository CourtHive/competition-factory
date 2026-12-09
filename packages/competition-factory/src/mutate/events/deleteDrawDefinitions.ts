import { addNotice, getAuditAuthorityServer, getSaveDrawDeletions, hasTopic } from '@Global/state/globalState';
import { checkAndNotifyUnpublishTournament } from '@Mutate/publishing/checkAndNotifyUnpublishTournament';
import { deleteDrawNotice, deleteMatchUpsNotice } from '@Mutate/notifications/drawNotifications';
import { checkAndUpdateSchedulingProfile } from '@Mutate/tournaments/schedulingProfile';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { eventAttributesKey, modifyEventNoticeIfChanged } from './eventChangeNotice';
import { getPositionAssignments } from '@Query/structure/getPositionAssignments';
import { isTournamentPublished } from '@Query/publishing/isTournamentPublished';
import { addEventTimeItem, addTimeItem } from '@Mutate/timeItems/addTimeItem';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { getEventTimeItem, getTimeItem } from '@Query/base/timeItems';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { findExtension } from '@Helpers/extensions/findExtension';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { addExtension } from '@Mutate/extensions/addExtension';
import { publishEvent } from '@Mutate/publishing/publishEvent';
import type { PublishEventArgs } from '@Mutate/publishing/publishEvent';
import { definedAttributes } from '@Tools/definedAttributes';
import { getDrawStructures } from '@Acquire/findStructure';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { findEvent } from '@Acquire/findEvent';
import { isObject } from '@Tools/objects';

// constants and types
import { MISSING_TOURNAMENT_RECORD, SCORES_PRESENT } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, PositionAssignment, Tournament } from '@Types/tournamentTypes';
import type { EventPublishStatus, PolicyDefinitions } from '@Types/factoryTypes';
import { DRAW_DELETIONS, FLIGHT_PROFILE } from '@Constants/extensionConstants';
import { STRUCTURE_SELECTED_STATUSES } from '@Constants/entryStatusConstants';
import { PUBLIC, PUBLISH, STATUS } from '@Constants/timeItemConstants';
import type { DrawPublishingDetails } from '@Types/publishingTypes';
import { AUDIT, UNPUBLISH_TOURNAMENT } from '@Constants/topicConstants';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { DELETE_DRAW_DEFINITIONS } from '@Constants/auditConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SUCCESS } from '@Constants/resultConstants';

type DrawDeletionAudit = {
  action: string;
  payload: { drawDefinitions: DrawDefinition[]; eventId?: string; auditData?: object };
};

type DrawDeletionDispatch = {
  deletedDrawsDetail: Record<string, unknown>[];
  appliedPolicies?: PolicyDefinitions;
  auditTrail: DrawDeletionAudit[];
  auditData?: object;
  tournamentId: string;
  event: Event;
};

type DeleteDrawDefinitionArgs = {
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord: Tournament;
  /** passed to publishEvent when a published draw is deleted and `autoPublish` is true */
  eventDataParams?: Partial<PublishEventArgs>;
  autoPublish?: boolean;
  drawIds?: string[];
  auditData?: object;
  eventId?: string;
  force?: boolean;
  event?: Event;
};
export function deleteDrawDefinitions(params: DeleteDrawDefinitionArgs) {
  if (!params.tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  const stack = 'deleteDrawDefinitions';

  let drawIds = params.drawIds ?? [];
  let event = params.event;
  const { autoPublish = true, tournamentRecord, auditData, eventId, force } = params;

  const { appliedPolicies } = getAppliedPolicies({ tournamentRecord, event });
  const policyDefinitions = { ...appliedPolicies, ...params.policyDefinitions };

  const drawId = Array.isArray(drawIds) ? drawIds[0] : undefined;

  if (!event) {
    const result = findEvent({ tournamentRecord, eventId, drawId });
    if (result.error) return result;
    event = result.event;
  }

  const deletedDrawsDetail: Record<string, unknown>[] = [];
  const matchUpIds: string[] = [];
  const auditTrail: DrawDeletionAudit[] = [];

  if (!event?.drawDefinitions)
    return decorateResult({
      info: 'event has no drawDefinition',
      result: { ...SUCCESS },
      stack,
    });

  const eventDrawIds = event.drawDefinitions.map(({ drawId }) => drawId);
  // if drawIds were not provided, assume that the intent is to delete all drawDefinitions
  if (!drawIds.length) drawIds = eventDrawIds;

  drawIds = drawIds.filter((drawId) => eventDrawIds.includes(drawId));

  if (!drawIds.length)
    return decorateResult({
      info: 'nothing to do; no matching drawIds in event.',
      result: { ...SUCCESS },
      stack,
    });

  // the flight profile, publish state and deletion telemetry written below are all event attributes
  const eventBefore = eventAttributesKey(event);
  const flightProfile = makeDeepCopy(getFlightProfile({ event }).flightProfile, false, true);

  const positionAssignmentMap = ({ participantId, drawPosition, qualifier, bye }: PositionAssignment) => ({
    bye,
    qualifier,
    drawPosition,
    participantId,
  });

  const allowDeletionWithScoresPresent =
    force ?? appliedPolicies?.[POLICY_TYPE_SCORING]?.allowDeletionWithScoresPresent?.drawDefinitions;

  // Deleting the last published draw unpublishes the tournament without any unpublish call, so capture
  // the roll-up now and announce the transition below; consumers refresh their published flag on it.
  const wasTournamentPublished = hasTopic(UNPUBLISH_TOURNAMENT) && isTournamentPublished(tournamentRecord);

  const drawIdsWithScoresPresent: string[] = [];
  const filteredDrawDefinitions = event.drawDefinitions.filter((drawDefinition) => {
    if (drawIds.includes(drawDefinition.drawId)) {
      const matchUps = allDrawMatchUps({ event, drawDefinition })?.matchUps ?? [];

      const scoresPresent = matchUps.some(({ score }) => checkScoreHasValue({ score }));
      if (scoresPresent && !allowDeletionWithScoresPresent) {
        drawIdsWithScoresPresent.push(drawDefinition.drawId);
        return true;
      }

      const { drawId, drawType, drawName } = drawDefinition;
      const flight = flightProfile?.flights?.find((flight) => flight.drawId === drawDefinition.drawId);

      if (flight) {
        flight.drawEntries = flight.drawEntries?.filter((entry) =>
          STRUCTURE_SELECTED_STATUSES.includes(entry.entryStatus!),
        );
      }

      const mainStructure = getDrawStructures({
        stageSequence: 1,
        drawDefinition,
        stage: MAIN,
      })?.structures?.[0];

      const pa: any = mainStructure
        ? getPositionAssignments({
            structureId: mainStructure.structureId,
            tournamentRecord,
            drawDefinition,
          })
        : undefined;

      const positionAssignments = pa?.positionAssignments?.map(positionAssignmentMap);

      const qualifyingStructures = getDrawStructures({
        stage: QUALIFYING,
        drawDefinition,
      })?.structures;

      const qualifyingPositionAssignments = qualifyingStructures?.length
        ? qualifyingStructures.map((qualifyingStructure) => {
            const stageSequence = qualifyingStructure.stageSequence;
            const pa: any = getPositionAssignments({
              structureId: qualifyingStructure.structureId,
              tournamentRecord,
              drawDefinition,
            });
            const positionAssignments = pa?.positionAssignments.map(positionAssignmentMap);
            return { positionAssignments, stageSequence };
          })
        : undefined;

      const audit = {
        action: DELETE_DRAW_DEFINITIONS,
        payload: {
          drawDefinitions: [drawDefinition],
          eventId: eventId ?? event?.eventId,
          auditData,
        },
      };
      auditTrail.push(audit);

      deletedDrawsDetail.push(
        definedAttributes({
          tournamentId: tournamentRecord.tournamentId,
          eventId: eventId ?? event?.eventId,
          qualifyingPositionAssignments,
          positionAssignments,
          auditData,
          drawType,
          drawName,
          drawId,
        }),
      );
      matchUps?.forEach(({ matchUpId }) => matchUpIds.push(matchUpId));
    }
    return !drawIds.includes(drawDefinition.drawId);
  });

  if (drawIdsWithScoresPresent.length && !force) {
    return decorateResult({
      context: { drawIdsWithScoresPresent },
      result: { error: SCORES_PRESENT },
      stack,
    });
  }

  event.drawDefinitions = filteredDrawDefinitions;

  if (flightProfile) {
    setFirstClassOrExtension({
      element: event,
      attribute: 'flightProfile',
      name: FLIGHT_PROFILE,
      value: flightProfile,
    });
  }

  // cleanup references to drawId in schedulingProfile extension
  checkAndUpdateSchedulingProfile({ tournamentRecord });

  // every status key holds its own publish entry: the deleted draws leave each of them, in one write
  const { publishedDrawsDeleted, error } = removeDeletedDrawsFromPublishStatus({ deletedDrawIds: drawIds, event });
  if (error) return { error };

  if (wasTournamentPublished) checkAndNotifyUnpublishTournament({ tournamentRecord });

  if (auditTrail.length) {
    dispatchDrawDeletionAudit({
      tournamentId: tournamentRecord.tournamentId,
      deletedDrawsDetail,
      appliedPolicies,
      auditTrail,
      auditData,
      event,
    });
  }
  if (matchUpIds.length) {
    deleteMatchUpsNotice({
      tournamentId: tournamentRecord?.tournamentId,
      matchUpIds,
    });
  }

  // the notice names the draw's tournament and event, as deleteEvents' does, so a subscriber can find what held it
  drawIds.forEach((drawId) =>
    deleteDrawNotice({ tournamentId: tournamentRecord?.tournamentId, eventId: event?.eventId, drawId }),
  );

  // the deleted draws' flightProfile entries were pruned from the event above, its publish state
  // may have dropped them, and the deletion may be recorded on it (a DRAW_DELETIONS timeItem or a
  // telemetry extension): any of these modifies the event — cover it with MODIFY_EVENT.
  modifyEventNoticeIfChanged({ tournamentId: tournamentRecord?.tournamentId, before: eventBefore, event });

  if (autoPublish && publishedDrawsDeleted) {
    const result = publishEvent({
      ...params.eventDataParams,
      drawIdsToRemove: drawIds,
      policyDefinitions,
      tournamentRecord,
      event,
    });
    if (result.error) return { ...SUCCESS, info: result.error };
  }

  return { ...SUCCESS };
}

function removeDeletedDrawsFromPublishStatus({ deletedDrawIds, event }: { deletedDrawIds: string[]; event: Event }) {
  const itemType = `${PUBLISH}.${STATUS}`;
  const itemValue = getEventTimeItem({ event, itemType })?.timeItem?.itemValue as
    Record<string, EventPublishStatus> | undefined;
  if (!isObject(itemValue)) return {};

  let changed = false;
  const updatedItemValue: Record<string, EventPublishStatus> = {};
  for (const [status, publishStatus] of Object.entries(itemValue!)) {
    const updated = isObject(publishStatus) ? withoutDeletedDraws(publishStatus, deletedDrawIds) : undefined;
    if (updated) changed = true;
    updatedItemValue[status] = updated ?? publishStatus;
  }
  if (!changed) return {};

  // the auto-publish that follows republishes the PUBLIC entry, so it reports deletions from that entry only
  const publishedDrawsDeleted = listedDrawIds(itemValue![PUBLIC]).some((drawId) => deletedDrawIds.includes(drawId));
  const result = addEventTimeItem({
    timeItem: { itemType, itemValue: updatedItemValue },
    removePriorValues: true,
    event,
  });
  return result.error ? { error: result.error } : { publishedDrawsDeleted };
}

function listedDrawIds(publishStatus?: EventPublishStatus): string[] {
  if (!isObject(publishStatus)) return [];
  return publishStatus!.drawIds ?? (publishStatus!.drawDetails && Object.keys(publishStatus!.drawDetails)) ?? [];
}

// undefined when the entry names none of the deleted draws
function withoutDeletedDraws(
  publishStatus: EventPublishStatus,
  deletedDrawIds: string[],
): EventPublishStatus | undefined {
  const isDeleted = (drawId: string) => deletedDrawIds.includes(drawId);
  const listed = listedDrawIds(publishStatus);
  const publishedDrawsDeleted = listed.some(isDeleted);
  const displayedDraws = publishStatus.displaySettings?.draws;
  const displayedDrawsDeleted = isObject(displayedDraws) && Object.keys(displayedDraws!).some(isDeleted);
  if (!publishedDrawsDeleted && !displayedDrawsDeleted) return undefined;

  const updated: EventPublishStatus = { ...publishStatus };
  if (publishedDrawsDeleted) {
    const drawDetails: Record<string, DrawPublishingDetails> = {};
    for (const drawId of listed.filter((drawId) => !isDeleted(drawId))) {
      // a draw listed as published without details keeps its published state where the publish status reads it
      drawDetails[drawId] = publishStatus.drawDetails?.[drawId] ?? { publishingDetail: { published: true } };
    }
    updated.drawDetails = drawDetails;
    if (Array.isArray(publishStatus.drawIds)) updated.drawIds = publishStatus.drawIds.filter((id) => !isDeleted(id));
  }
  if (displayedDrawsDeleted) {
    const draws = Object.fromEntries(Object.entries(displayedDraws!).filter(([drawId]) => !isDeleted(drawId)));
    updated.displaySettings = { ...publishStatus.displaySettings, draws };
  }
  // seeding.drawIds is left as it is: an empty list there publishes seeding for EVERY draw, so pruning the last
  // deleted drawId would widen what is published; a deleted drawId left in it names no draw and shows nothing
  return updated;
}

function dispatchDrawDeletionAudit({
  tournamentId,
  deletedDrawsDetail,
  appliedPolicies,
  auditTrail,
  auditData,
  event,
}: DrawDeletionDispatch) {
  // Always dispatch the AUDIT notice so subscribers (notably the server's
  // AuditService when auditAuthorityServer is set) can capture the detail.
  const subscribed = hasTopic(AUDIT);
  if (subscribed) {
    addNotice({ topic: AUDIT, payload: { tournamentId, detail: auditTrail } });
  }
  // Suppress all local writes when the server is the audit authority or
  // saveDrawDeletions is off (default in 5.0.0).
  if (getAuditAuthorityServer() || !getSaveDrawDeletions()) return;

  if (subscribed) {
    const result = getTimeItem({ element: event, itemType: DRAW_DELETIONS });
    const itemValue = ((result?.timeItem?.itemValue as number | undefined) || 0) + 1;
    addTimeItem({ element: event, timeItem: { itemType: DRAW_DELETIONS, itemValue }, removePriorValues: true });
  } else {
    addDrawDeletionTelemetry({ appliedPolicies, event, deletedDrawsDetail, auditData });
  }
}

function addDrawDeletionTelemetry({
  deletedDrawsDetail,
  appliedPolicies,
  auditData,
  event,
}: Omit<DrawDeletionDispatch, 'auditTrail' | 'tournamentId'>) {
  // true by default
  if (appliedPolicies?.audit?.[DRAW_DELETIONS] === false) return;

  const { extension } = findExtension({
    name: DRAW_DELETIONS,
    element: event,
  });

  const deletionData = { ...auditData, deletedDrawsDetail };
  const updatedExtension = {
    value: Array.isArray(extension?.value) ? extension?.value.concat(deletionData) : [deletionData],
    name: DRAW_DELETIONS,
  };
  addExtension({ element: event, extension: updatedExtension });
}
