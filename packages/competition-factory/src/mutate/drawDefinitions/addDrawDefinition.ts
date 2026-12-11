import type { DrawCompositionConstraints } from '@Query/drawDefinition/getDrawCompositionConstraints';
import { checkDrawCompositionLimits } from '@Query/drawDefinition/checkDrawCompositionLimits';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { addNotice, hasTopic } from '@Global/state/globalState';
import { nonTeamDrawTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { getMatchUpId } from '@Functions/global/extractors';
import { storeGoesTo } from '@Query/matchUps/addGoesTo';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { ensureInt } from '@Tools/ensureInt';
import { isNumeric } from '@Tools/math';
import {
  addDrawNotice,
  addMatchUpsNotice,
  deleteMatchUpsNotice,
  modifyDrawNotice,
  stampUnannounced,
} from '@Mutate/notifications/drawNotifications';

// constants and types
import { DrawDefinition, Entry, Event, Tournament } from '@Types/tournamentTypes';
import { STRUCTURE_SELECTED_STATUSES } from '@Constants/entryStatusConstants';
import { DELETE_DRAW_DEFINITIONS } from '@Constants/auditConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { FLIGHT_PROFILE } from '@Constants/extensionConstants';
import { Flight, ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { AUDIT } from '@Constants/topicConstants';
import {
  DRAW_ID_EXISTS,
  INVALID_DRAW_DEFINITION,
  INVALID_VALUES,
  MISSING_DRAW_DEFINITION,
  MISSING_EVENT,
  SCORES_PRESENT,
} from '@Constants/errorConditionConstants';

type AddDrawDefinitionArgs = {
  constraintOverrides?: DrawCompositionConstraints;
  flight?: { flightNumber: number };
  suppressNotifications?: boolean;
  tournamentRecord?: Tournament;
  modifyEventEntries?: boolean;
  drawDefinition: DrawDefinition;
  existingDrawCount?: number;
  allowReplacement?: boolean;
  checkEntryStatus?: boolean;
  tournamentId?: string;
  force?: boolean; // permit replacing a draw that has scores present
  event: Event;
};

export function addDrawDefinition(
  params: AddDrawDefinitionArgs,
): ResultType & { modifiedEventEntryStatusCount?: number } {
  const {
    flight: flightDefinition,
    suppressNotifications,
    modifyEventEntries, // event.entries[{entryStatus}] are modified to match draw.entries[{entryStatus}]
    existingDrawCount,
    allowReplacement,
    checkEntryStatus, // optional boolean to enable checking that flight.drawEntries match event.entries
    tournamentRecord,
    force,
    event,
  } = params;
  if (!params.drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!event) return { error: MISSING_EVENT };

  // the event stores its own copy of the draw: every later write to the stored draw (policies attached, positions,
  // updatedAt, drawOrder) would otherwise be made to the caller's object, which the caller may go on to read or send
  const drawDefinition = makeDeepCopy(params.drawDefinition, false, true);

  // a draw that carries a tieFormat is a TEAM draw: added to an event that is not TEAM it is refused
  const tieFormatRefusal = nonTeamDrawTieFormatRefusal({ drawDefinition, event });
  if (tieFormatRefusal) return decorateResult({ result: tieFormatRefusal, stack: 'addDrawDefinition' });

  const eventDrawDefinitions = event.drawDefinitions ?? [];
  const { drawId, drawName, entries: drawEntries } = drawDefinition;
  const { entries: eventEntries } = event;
  let modifiedEventEntryStatusCount = 0;

  if (existingDrawCount !== undefined && existingDrawCount !== eventDrawDefinitions.length)
    return { error: INVALID_VALUES, info: 'drawDefintions count mismatch' };

  const { flightProfile } = getFlightProfile({ event });
  const relevantFlight =
    flightDefinition && flightProfile?.flights?.find((flight) => flight.flightNumber === flightDefinition.flightNumber);

  // if there is a source drawId specified, the source draw must exist
  const sourceDrawId = flightProfile?.links?.find((link) => link?.target?.drawId === drawId)?.source?.drawId;
  const sourceDrawIdError =
    sourceDrawId && !eventDrawDefinitions.some((drawDefinition) => drawDefinition.drawId === sourceDrawId);

  if (sourceDrawIdError)
    return decorateResult({
      result: { error: MISSING_DRAW_DEFINITION },
      info: { sourceDrawId },
    });

  const flightConflict = relevantFlight && relevantFlight.drawId !== drawDefinition.drawId;
  if (flightConflict) {
    return decorateResult({
      result: { error: INVALID_DRAW_DEFINITION },
      info: { relevantFlight },
    });
  }

  const validationResult = validateDrawEntries({
    drawEntries,
    eventEntries,
    relevantFlight,
    checkEntryStatus,
  });
  if (validationResult?.error) return validationResult;

  const { matchingEventEntries } = validationResult;

  if (eventEntries && !matchingEventEntries)
    return decorateResult({
      result: {
        info: 'Draw entries do not match event entryStatuses',
        context: { matchingEventEntries, eventEntries },
        error: INVALID_DRAW_DEFINITION,
      },
    });

  const limitsResult = checkDrawCompositionLimits({
    constraintOverrides: params.constraintOverrides,
    tournamentRecord,
    drawDefinition,
    event,
  });
  if (limitsResult.error) return limitsResult;

  // Refuse before writing: an existing drawId is only replaced when permitted and unscored.
  const existingDrawDefinition = eventDrawDefinitions.find((dd) => dd.drawId === drawId);
  if (existingDrawDefinition) {
    if (!allowReplacement) return { error: DRAW_ID_EXISTS };
    // Refuse to overwrite a draw whose matchUps have scores unless explicitly forced (or the
    // scoring policy permits it) — mirrors deleteDrawDefinitions so a replace can't silently
    // wipe completed results. The AUDIT snapshot below still fires when the replace proceeds.
    if (replacementBlockedByScores({ existingDrawDefinition, tournamentRecord, event, force }))
      return { error: SCORES_PRESENT };
  }

  event.drawDefinitions ??= [];

  if (modifyEventEntries) {
    modifiedEventEntryStatusCount = applyModifiedEventEntries({ drawEntries, eventEntries });
  }

  const flightNumbers =
    flightProfile?.flights
      ?.map(({ flightNumber }) => !Number.isNaN(Number(flightNumber)) && ensureInt(flightNumber))
      ?.filter((flightNumber): flightNumber is number => !!flightNumber) ?? [];

  const drawOrders =
    (eventDrawDefinitions.map(({ drawOrder }) => drawOrder && ensureInt(drawOrder))?.filter(Boolean) as number[]) || [];

  let drawOrder = Math.max(0, ...drawOrders, ...flightNumbers) + 1;

  const flight = flightProfile?.flights?.find((flight) => flight.drawId === drawId);

  let value;
  if (flight && flightProfile) {
    // if this drawId was defined in a flightProfile...
    // ...update the flight.drawName with the drawName in the drawDefinition
    flight.drawName = drawDefinition.drawName;
    value = { ...flightProfile };

    drawOrder = placeFlightDraw({ flight, drawOrders }) ?? drawOrder;
  } else {
    const flights = flightProfile?.flights ?? [];
    flights.push({
      manuallyAdded: true, // this drawDefinition was not part of automated split
      flightNumber: Math.max(0, ...flightNumbers) + 1,
      // a draw added without entries still gets an array, as `addFlight` gives one: readers map over it
      // the flight's own copy: the draw's entries array itself was stored, so a later write to either changed both
      drawEntries: (drawEntries ?? []).map((entry) => ({ ...entry })),
      drawName,
      drawId,
    });
    value = {
      ...flightProfile,
      flights,
    };
  }

  setFirstClassOrExtension({ element: event, attribute: 'flightProfile', name: FLIGHT_PROFILE, value });
  Object.assign(drawDefinition, { drawOrder });

  const tournamentId = tournamentRecord?.tournamentId;
  const eventId: string = event.eventId;

  // A draw built outside the factory may carry no `winnerMatchUpId` / `loserMatchUpId`. It is stored with the edges
  // the factory would have generated, before the notices, so they announce the draw as stored.
  storeGoesTo(drawDefinition);

  if (existingDrawDefinition) {
    replaceExistingDraw({
      existingDrawDefinition,
      suppressNotifications,
      drawDefinition,
      tournamentId,
      eventId,
      event,
      drawId,
    });
  } else {
    addNewDraw({ suppressNotifications, tournamentRecord, drawDefinition, tournamentId, eventId, event });
  }

  return { ...SUCCESS, modifiedEventEntryStatusCount };
}

type ValidateDrawEntriesArgs = {
  checkEntryStatus?: boolean;
  relevantFlight?: Flight;
  eventEntries?: Entry[];
  drawEntries?: Entry[];
};

function validateDrawEntries({
  checkEntryStatus,
  relevantFlight,
  eventEntries,
  drawEntries,
}: ValidateDrawEntriesArgs): ResultType & { drawEntriesPresentInFlight?: boolean; matchingEventEntries?: boolean } {
  const drawEntriesPresentInFlight = drawEntries?.every(({ participantId, entryStatus }) => {
    const flightEntry = relevantFlight?.drawEntries.find((entry) => entry.participantId === participantId);
    return !entryStatus || flightEntry?.entryStatus === entryStatus;
  });

  const matchingEventEntries =
    !checkEntryStatus ||
    (eventEntries &&
      drawEntries?.every(({ participantId, entryStatus, entryStage }) => {
        const eventEntry = eventEntries.find(
          (ee) => ee.participantId === participantId && (!ee.entryStage || ee.entryStage === entryStage),
        );
        return eventEntry?.entryStatus === entryStatus;
      }));

  if (relevantFlight && !drawEntriesPresentInFlight) {
    return decorateResult({
      result: { error: INVALID_DRAW_DEFINITION },
      context: { drawEntriesPresentInFlight, matchingEventEntries, relevantFlight },
      info: 'Draw entries are not present in flight or do not match entryStatuses',
    });
  }

  return { drawEntriesPresentInFlight, matchingEventEntries };
}

function applyModifiedEventEntries({ drawEntries, eventEntries }: { drawEntries?: Entry[]; eventEntries?: Entry[] }) {
  let count = 0;
  drawEntries?.filter(Boolean).forEach((drawEntry) => {
    if (drawEntry?.entryStatus && STRUCTURE_SELECTED_STATUSES.includes(drawEntry?.entryStatus)) {
      const eventEntry = eventEntries?.filter(Boolean).find((ee) => ee.participantId === drawEntry.participantId);
      if (eventEntry && drawEntry.entryStatus && eventEntry?.entryStatus !== drawEntry.entryStatus) {
        eventEntry.entryStatus = drawEntry.entryStatus;
        count += 1;
      }
    }
  });
  return count;
}

function replaceExistingDraw({
  existingDrawDefinition,
  suppressNotifications,
  drawDefinition,
  tournamentId,
  eventId,
  event,
  drawId,
}: {
  existingDrawDefinition: DrawDefinition;
  suppressNotifications?: boolean;
  drawDefinition: DrawDefinition;
  tournamentId?: string;
  eventId: string;
  event: Event;
  drawId: string;
}) {
  const existingMatchUps = allDrawMatchUps({ drawDefinition: existingDrawDefinition })?.matchUps;
  const existingMatchUpIds: string[] = existingMatchUps?.map(getMatchUpId) ?? [];
  const incomingMatchUps = allDrawMatchUps({ drawDefinition })?.matchUps;

  // Capture a recoverable snapshot of the OUTGOING draw before it is discarded.
  // Without this a replace is silent data-loss: unlike deleteDrawDefinitions the
  // replace path emits no AUDIT snapshot, so a populated/scored draw overwritten via
  // allowReplacement was previously unrecoverable. Reuses the DELETE_DRAW_DEFINITIONS
  // audit contract so the server's AuditService records it identically
  // (metadata.deletedDrawSnapshot -> /audit/deleted-draws + restore-draw). Emitted
  // regardless of suppressNotifications (data-safety, not a UI notice) and gated on the
  // outgoing draw actually having matchUps so empty-scaffold regenerations stay quiet.
  if (existingMatchUpIds.length) {
    dispatchDrawReplacementAudit({ existingDrawDefinition, tournamentId, eventId: eventId ?? event?.eventId });
  }

  if (!suppressNotifications) {
    if (existingMatchUpIds?.length) {
      deleteMatchUpsNotice({
        matchUpIds: existingMatchUpIds,
        action: 'modifyDrawDefinition',
        tournamentId,
        eventId,
      });
    }
    if (incomingMatchUps?.length) {
      addMatchUpsNotice({ matchUps: incomingMatchUps, tournamentId, eventId });
    }
  } else {
    // unannounced, and stamped as an announced replacement is
    stampUnannounced({ drawDefinition, tournamentId, matchUps: incomingMatchUps });
  }

  // the replacement itself, whatever is announced: it sat inside the notification guard, so a replacement with
  // suppressNotifications wrote the flight and drawOrder, kept the OLD draw, and reported success
  event.drawDefinitions = event.drawDefinitions!.map((d) => (d.drawId === drawId ? drawDefinition : d));

  if (!suppressNotifications) {
    const structureIds = drawDefinition.structures?.map(({ structureId }) => structureId);
    modifyDrawNotice({ drawDefinition, tournamentId, structureIds, eventId });
    // the event's flightProfile (a first-class/extension index of draws) is mutated above,
    // so the event entity itself changed — cover it with MODIFY_EVENT.
    modifyEventNotice({ tournamentId, event });
  }
}

function replacementBlockedByScores({
  existingDrawDefinition,
  tournamentRecord,
  event,
  force,
}: {
  existingDrawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  event: Event;
  force?: boolean;
}) {
  const matchUps = allDrawMatchUps({ drawDefinition: existingDrawDefinition })?.matchUps ?? [];
  const scoresPresent = matchUps.some(({ score }) => checkScoreHasValue({ score }));
  if (!scoresPresent) return false;
  const { appliedPolicies } = getAppliedPolicies({ tournamentRecord, event });
  const allowReplacementWithScores =
    force ?? appliedPolicies?.[POLICY_TYPE_SCORING]?.allowDeletionWithScoresPresent?.drawDefinitions;
  return !allowReplacementWithScores;
}

function dispatchDrawReplacementAudit({
  existingDrawDefinition,
  tournamentId,
  eventId,
}: {
  existingDrawDefinition: DrawDefinition;
  tournamentId?: string;
  eventId: string;
}) {
  // Mirror deleteDrawDefinitions' AUDIT emission so an overwritten draw is recoverable
  // through the same subscriber path. Only dispatched when a subscriber is present.
  if (!hasTopic(AUDIT)) return;
  const auditTrail = [
    { action: DELETE_DRAW_DEFINITIONS, payload: { drawDefinitions: [existingDrawDefinition], eventId } },
  ];
  addNotice({ topic: AUDIT, payload: { tournamentId, detail: auditTrail } });
}

function addNewDraw({
  suppressNotifications,
  tournamentRecord,
  drawDefinition,
  tournamentId,
  eventId,
  event,
}: {
  suppressNotifications?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  tournamentId?: string;
  eventId: string;
  event: Event;
}) {
  event.drawDefinitions!.push(drawDefinition);

  if (suppressNotifications) {
    // unannounced, and stamped as an announced draw is: suppressing the notices left the draw unstamped and the record's
    // factory stamp unmoved, though the draw was stored
    const { matchUps } = allDrawMatchUps({ drawDefinition, event });
    stampUnannounced({ drawDefinition, tournamentId: tournamentRecord?.tournamentId, matchUps });
  } else {
    const { matchUps } = allDrawMatchUps({ drawDefinition, event });
    matchUps &&
      addMatchUpsNotice({
        tournamentId: tournamentRecord?.tournamentId,
        matchUps,
      });

    addDrawNotice({ drawDefinition, tournamentId, eventId });
    // adding a draw mutates the event's flightProfile (see setFirstClassOrExtension
    // above), so the event entity changed too — cover it with MODIFY_EVENT.
    modifyEventNotice({ tournamentId, event });
  }
}

// The draw takes the flight's display order, else its number, when that order is free. The flight's number is its
// level and is never overwritten (award points are looked up by it); a numeric string is coerced to its number,
// since compared as given it never matched a drawOrder and became a string drawOrder
function placeFlightDraw({ flight, drawOrders }: { flight: Flight; drawOrders: number[] }): number | undefined {
  const flightNumber = isNumeric(flight.flightNumber) ? ensureInt(flight.flightNumber) : undefined;
  const flightDrawOrder = isNumeric(flight.drawOrder) ? ensureInt(flight.drawOrder) : undefined;
  if (flightNumber) flight.flightNumber = flightNumber;
  return [flightDrawOrder, flightNumber].find((order) => order && !drawOrders.includes(order));
}
