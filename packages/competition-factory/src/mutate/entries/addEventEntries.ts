import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { modifyEventEntriesNotice } from '@Mutate/notifications/entriesNotifications';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { isCompetitorRole } from '@Helpers/participants/participantRoleOf';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { isRotatingPartnerDraw } from '@Validators/rotatingPartnerDraw';
import { addDrawEntries } from '@Mutate/drawDefinitions/addDrawEntries';
import { entityIdMismatch } from '@Helpers/parameters/entityIdMismatch';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { decorateResult } from '@Functions/global/decorateResult';
import { refreshEntryPositions } from './refreshEntryPositions';
import { isValidExtension } from '@Validators/isValidExtension';
import { addExtension } from '@Mutate/extensions/addExtension';
import { entriesKey } from '@Mutate/events/eventChangeNotice';
import { definedAttributes } from '@Tools/definedAttributes';
import { removeEventEntries } from './removeEventEntries';
import { isUngrouped } from '@Query/entries/isUngrouped';
import { coercedGender } from '@Helpers/coercedGender';
import { isMixed } from '@Validators/isMixed';
import { isAny } from '@Validators/isAny';

import {
  CategoryRejection,
  getEventDateRange,
  getParticipantName,
  validateParticipantCategory,
} from '@Query/entries/categoryValidation';

// constants and types
import POLICY_MATCHUP_ACTIONS_DEFAULT from '@Fixtures/policies/POLICY_MATCHUP_ACTIONS_DEFAULT';
import { DIRECT_ACCEPTANCE, UNGROUPED, UNPAIRED, VALID_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { DOUBLES_EVENT, HYBRID_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { INDIVIDUAL, PAIR, TEAM } from '@Constants/participantConstants';
import { POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import { ROUND_TARGET } from '@Constants/extensionConstants';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import { MAIN, validStages } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { unique } from '@Tools/arrays';
import {
  DRAW_DEFINITION_NOT_FOUND,
  EVENT_NOT_FOUND,
  INVALID_ENTRY_STATUS,
  INVALID_PARTICIPANT_IDS,
  INVALID_STAGE,
  INVALID_VALUES,
  MISSING_EVENT,
  MISSING_PARTICIPANT_IDS,
} from '@Constants/errorConditionConstants';
import {
  DrawDefinition,
  EntryStatusUnion,
  Event,
  Extension,
  Participant,
  StageTypeUnion,
  Tournament,
} from '@Types/tournamentTypes';

/**
 * Add entries into an event; optionally add to specified drawDefinition/flightProfile, if possible.
 */

type AddEventEntriesArgs = {
  policyDefinitions?: PolicyDefinitions;
  suppressDuplicateEntries?: boolean;
  entryStatus?: EntryStatusUnion;
  drawDefinition?: DrawDefinition;
  autoEntryPositions?: boolean;
  tournamentRecord?: Tournament;
  entryStageSequence?: number;
  ignoreStageSpace?: boolean;
  entryStage?: StageTypeUnion;
  participantIds?: string[];
  extensions?: Extension[];
  enforceCategory?: boolean;
  enforceGender?: boolean;
  extension?: Extension;
  roundTarget?: number;
  drawId?: string;
  event: Event;
};

function isValidSinglesGender(participant: any, event: Event, genderEnforced: boolean, mismatchedGender: any[]) {
  if (
    event.gender &&
    genderEnforced &&
    !(isMixed(event.gender) || isAny(event.gender)) &&
    coercedGender(event.gender) !== coercedGender(participant.person?.sex)
  ) {
    mismatchedGender.push({
      participantId: participant.participantId,
      sex: participant.person?.sex,
    });
    return false;
  }
  return true;
}

function getValidParticipantIds({
  participantIds,
  typedParticipantIds,
  checkTypedParticipants,
}: {
  participantIds: string[];
  typedParticipantIds: string[];
  checkTypedParticipants: boolean;
}): string[] {
  return participantIds.filter(
    (participantId) => !checkTypedParticipants || typedParticipantIds.includes(participantId),
  );
}

function getTypedParticipantIdsHelper({
  rotatingPartners,
  tournamentRecord,
  participantIds,
  event,
  entryStatus,
  genderEnforced,
  mismatchedGender,
}: {
  rotatingPartners: boolean;
  tournamentRecord?: Tournament;
  participantIds: string[];
  event: Event;
  entryStatus: EntryStatusUnion;
  genderEnforced: boolean;
  mismatchedGender: any[];
}): string[] {
  function isValidSinglesParticipant(participant: any, event: Event, entryStatus: EntryStatusUnion) {
    return (
      isMatchUpEventType(SINGLES)(event.eventType) &&
      participant.participantType === INDIVIDUAL &&
      !isUngrouped(entryStatus)
    );
  }

  function isValidDoublesParticipant(participant: any, event: Event, entryStatus: EntryStatusUnion) {
    return event.eventType === DOUBLES && participant.participantType === PAIR && !isUngrouped(entryStatus);
  }

  function isValidUngroupedDoublesIndividual(
    participant: any,
    event: Event,
    entryStatus: EntryStatusUnion,
    genderEnforced: boolean,
    mismatchedGender: any[],
  ) {
    if (event.eventType === DOUBLES && participant.participantType === INDIVIDUAL && isUngrouped(entryStatus)) {
      if (
        event.gender &&
        genderEnforced &&
        !(isMixed(event.gender) || isAny(event.gender)) &&
        coercedGender(event.gender) !== coercedGender(participant.person?.sex)
      ) {
        mismatchedGender.push({
          participantId: participant.participantId,
          sex: participant.person?.sex,
        });
        return false;
      }
      return true;
    }
    return false;
  }

  function isValidHybridParticipant(participant: any, event: Event, entryStatus: EntryStatusUnion) {
    return (
      event.eventType === HYBRID_EVENT &&
      [INDIVIDUAL, PAIR].includes(participant.participantType) &&
      !isUngrouped(entryStatus)
    );
  }

  function isValidTeamParticipant(participant: any, event: Event, entryStatus: EntryStatusUnion) {
    return (
      (event.eventType as string) === TEAM &&
      (participant.participantType === TEAM || (isUngrouped(entryStatus) && participant.participantType === INDIVIDUAL))
    );
  }

  return (
    tournamentRecord?.participants
      ?.filter((participant) => {
        if (!participantIds.includes(participant.participantId)) return false;

        // Only competitors compete.
        //
        // Every eligibility predicate below gates on `participantType` and none consulted
        // `participantRole`, so an OFFICIAL, a COACH, a PHYSIO or a TRANSPORT driver was as enterable
        // into a draw as a player — they are all INDIVIDUAL participants. Nothing prevented a referee
        // being drawn against a competitor.
        //
        // `isCompetitorRole` reads an absent role as COMPETITOR: PAIR participants and older or hand-built
        // records may carry no `participantRole` at all, and rejecting those would break entry for
        // existing tournaments. The hole being closed is a participant carrying a NON-competitor role;
        // an absent role stays permitted.
        if (!isCompetitorRole(participant)) return false;

        if (rotatingPartners) {
          return (
            participant.participantType === INDIVIDUAL &&
            isValidSinglesGender(participant, event, genderEnforced, mismatchedGender)
          );
        }

        if (isValidSinglesParticipant(participant, event, entryStatus)) {
          return isValidSinglesGender(participant, event, genderEnforced, mismatchedGender);
        }

        if (isValidDoublesParticipant(participant, event, entryStatus)) {
          return true;
        }

        if (isValidUngroupedDoublesIndividual(participant, event, entryStatus, genderEnforced, mismatchedGender)) {
          return true;
        }

        if (isValidHybridParticipant(participant, event, entryStatus)) {
          return true;
        }

        return isValidTeamParticipant(participant, event, entryStatus);
      })
      .map((participant) => participant.participantId) ?? []
  );
}

function validateCompoundParticipantCategory(
  participant: Participant,
  tournamentRecord: Tournament,
  event: Event,
  startDate: string,
  endDate: string,
): CategoryRejection | null {
  const individualRejections: CategoryRejection[] = [];

  for (const individualId of participant.individualParticipantIds ?? []) {
    const individualParticipant = tournamentRecord.participants?.find((p) => p.participantId === individualId);
    if (!individualParticipant) continue;

    const rejection = validateParticipantCategory(
      individualParticipant,
      event.category!,
      event,
      startDate,
      endDate,
      tournamentRecord,
    );
    if (rejection) individualRejections.push(rejection);
  }

  if (!individualRejections.length) return null;

  return {
    participantId: participant.participantId,
    participantName: getParticipantName(participant),
    rejectionReasons: individualRejections.flatMap((r) =>
      r.rejectionReasons.map((reason) => ({
        ...reason,
        reason: `${r.participantName}: ${reason.reason}`,
      })),
    ),
  };
}

function isCompoundParticipant(participant: Participant): boolean {
  return (
    (participant.participantType === PAIR || participant.participantType === TEAM) &&
    !!participant.individualParticipantIds?.length
  );
}

function filterCategoryValidParticipantIds({
  typedParticipantIds,
  categoryRejections,
  tournamentRecord,
  startDate,
  endDate,
  event,
}: {
  typedParticipantIds: string[];
  tournamentRecord: Tournament;
  event: Event;
  startDate: string;
  endDate: string;
  categoryRejections: CategoryRejection[];
}): string[] {
  const categoryValidParticipantIds: string[] = [];

  for (const participantId of typedParticipantIds) {
    const participant = tournamentRecord.participants?.find((p) => p.participantId === participantId);

    if (!participant) continue;

    if (event.category) {
      const rejection = isCompoundParticipant(participant)
        ? validateCompoundParticipantCategory(participant, tournamentRecord, event, startDate, endDate)
        : validateParticipantCategory(participant, event.category, event, startDate, endDate, tournamentRecord);

      if (rejection) {
        categoryRejections.push(rejection);
      } else {
        categoryValidParticipantIds.push(participantId);
      }
    } else {
      // If no category, treat as valid
      categoryValidParticipantIds.push(participantId);
    }
  }

  return categoryValidParticipantIds;
}

function validateCategoryHelper({
  enforceCategory,
  event,
  tournamentRecord,
  typedParticipantIds,
  categoryRejections,
}: {
  enforceCategory: boolean;
  event: Event;
  tournamentRecord?: Tournament;
  typedParticipantIds: string[];
  categoryRejections: CategoryRejection[];
}): string[] {
  if (enforceCategory && event.category && tournamentRecord) {
    const dateRange = getEventDateRange(event, tournamentRecord);

    if (!('error' in dateRange)) {
      const { startDate, endDate } = dateRange;

      // Filter typedParticipantIds based on category validation
      return filterCategoryValidParticipantIds({
        typedParticipantIds,
        tournamentRecord,
        event,
        startDate,
        endDate,
        categoryRejections,
      });
    }
  }
  return typedParticipantIds;
}

function createEntriesHelper({
  validParticipantIds,
  existingIds,
  entryStatus,
  entryStage,
  extensions,
  extension,
  roundTarget,
  entryStageSequence,
  addedParticipantIdEntries,
  event,
}: {
  validParticipantIds: string[];
  existingIds: Set<string>;
  entryStatus: EntryStatusUnion;
  entryStage: StageTypeUnion;
  extensions?: Extension[];
  extension?: Extension;
  roundTarget?: number;
  entryStageSequence?: number;
  addedParticipantIdEntries: string[];
  event: Event;
}) {
  validParticipantIds.forEach((participantId) => {
    if (!existingIds.has(participantId)) {
      const entry = definedAttributes({
        participantId,
        entryStatus,
        entryStage,
        extensions,
      });

      if (extension) {
        addExtension({ element: entry, extension });
      }

      if (roundTarget) {
        setFirstClassOrExtension({
          element: entry,
          attribute: 'roundTarget',
          name: ROUND_TARGET,
          value: roundTarget,
        });
      }
      if (entryStageSequence) entry.entryStageSequence = entryStageSequence;
      addedParticipantIdEntries.push(entry.participantId);
      event.entries?.push(entry);
    }
  });
}

function removeUngroupedParticipantIdsHelper({
  tournamentRecord,
  removedEntries,
  event,
}: {
  tournamentRecord?: Tournament;
  removedEntries: any[];
  event: Event;
}) {
  if (event.eventType && [DOUBLES_EVENT, TEAM_EVENT].includes(event.eventType)) {
    const enteredParticipantIds = new Set((event.entries ?? []).map((entry) => entry.participantId));
    const ungroupedIndividualParticipantIds = (event.entries ?? [])
      .filter((entry) => isUngrouped(entry.entryStatus))
      .map((entry) => entry.participantId);
    const tournamentParticipants = tournamentRecord?.participants ?? [];
    const groupedIndividualParticipantIds = new Set(
      tournamentParticipants
        .filter(
          (participant) =>
            enteredParticipantIds.has(participant.participantId) &&
            participant.participantType &&
            [PAIR, TEAM].includes(participant.participantType),
        )
        .map((participant) => participant.individualParticipantIds)
        .flat(Infinity),
    );
    const rotatingRosterIds = new Set(
      (event.drawDefinitions ?? [])
        .filter((draw) => isRotatingPartnerDraw(draw, event))
        .flatMap((draw) => (draw.entries ?? []).map((entry) => entry.participantId)),
    );
    const ungroupedParticipantIdsToRemove = ungroupedIndividualParticipantIds.filter(
      (participantId) => groupedIndividualParticipantIds.has(participantId) && !rotatingRosterIds.has(participantId),
    );
    if (ungroupedParticipantIdsToRemove.length) {
      removedEntries.push(...ungroupedParticipantIdsToRemove);
      removeEventEntries({
        participantIds: ungroupedParticipantIdsToRemove,
        autoEntryPositions: false, // because the method will be called below if necessary
        event,
      });
    }
  }
}

// Helper to validate params and return error if needed
function validateAddEventEntriesParams(params: AddEventEntriesArgs, stack: string) {
  if (!Array.isArray(params.participantIds))
    return decorateResult({ result: { error: INVALID_PARTICIPANT_IDS }, stack });

  const participantIds = unique(params.participantIds ?? []);

  if (!params.event) return { error: MISSING_EVENT };
  // called without the engine it is given its event; an eventId beside it must name that event
  const mismatch = entityIdMismatch(params);
  if (mismatch) return mismatch;
  if (!participantIds?.length) {
    return decorateResult({
      result: { error: MISSING_PARTICIPANT_IDS },
      stack,
    });
  }

  if (!params.event?.eventId) return { error: EVENT_NOT_FOUND };

  // an unrecognised status or stage would be stored on every entry; refused rather than written. An empty entryStage
  // is the documented way to add entries that carry no stage, so it is not refused.
  if (params.entryStatus != null && !VALID_ENTRY_STATUSES.includes(params.entryStatus))
    return decorateResult({
      result: { error: INVALID_ENTRY_STATUS },
      context: { entryStatus: params.entryStatus },
      stack,
    });
  if (params.entryStage != null && (params.entryStage as string) !== '' && !validStages.includes(params.entryStage))
    return decorateResult({ result: { error: INVALID_STAGE }, context: { entryStage: params.entryStage }, stack });

  // a drawId names a generated draw or a flight of this event; one that names neither would add the event entries
  // and then fail to add the draw entries it was given for
  if (params.drawId != null && !eventHasDraw(params.event, params.drawId, params.drawDefinition))
    return decorateResult({ result: { error: DRAW_DEFINITION_NOT_FOUND }, context: { drawId: params.drawId }, stack });

  return { participantIds };
}

function eventHasDraw(event: Event, drawId: string, drawDefinition?: DrawDefinition) {
  return (
    drawDefinition?.drawId === drawId ||
    (event.drawDefinitions ?? []).some((draw) => draw?.drawId === drawId) ||
    (getFlightProfile({ event }).flightProfile?.flights ?? []).some((flight) => flight?.drawId === drawId)
  );
}

// Helper to resolve policies and gender enforcement
function resolvePoliciesAndGender({
  policyDefinitions,
  tournamentRecord,
  event,
  enforceGender,
}: {
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  event: Event;
  enforceGender: boolean;
}) {
  const appliedPolicies = getAppliedPolicies({ tournamentRecord, event }).appliedPolicies ?? {};

  const matchUpActionsPolicy =
    policyDefinitions?.[POLICY_TYPE_MATCHUP_ACTIONS] ??
    appliedPolicies?.[POLICY_TYPE_MATCHUP_ACTIONS] ??
    POLICY_MATCHUP_ACTIONS_DEFAULT[POLICY_TYPE_MATCHUP_ACTIONS];

  const genderEnforced = (enforceGender ?? matchUpActionsPolicy?.participants?.enforceGender) !== false;

  return { matchUpActionsPolicy, genderEnforced };
}

// Helper to validate extensions
function validateExtensions(extensions?: Extension[], extension?: Extension, stack?: string) {
  if (
    (extensions && (!Array.isArray(extensions) || !extensions.every((extension) => isValidExtension({ extension })))) ||
    (extension && !isValidExtension({ extension }))
  ) {
    return decorateResult({
      context: definedAttributes({ extension, extensions }),
      result: { error: INVALID_VALUES },
      info: 'Invalid extension(s)',
      stack,
    });
  }
  return null;
}

function updateUngroupedEntryStatuses(event: Event, participantIds: string[], status: EntryStatusUnion): number {
  const selectedIds = new Set(participantIds);
  let updated = 0;
  for (const entry of event.entries ?? []) {
    if (selectedIds.has(entry.participantId) && !isUngrouped(entry.entryStatus)) {
      entry.entryStatus = status;
      updated++;
    }
  }
  return updated;
}

type EventEntriesEvaluation =
  | { refusal: ResultType }
  | {
      categoryRejections: CategoryRejection[];
      validParticipantIds: string[];
      rotatingPartners: boolean;
      refusal?: undefined;
    };

/**
 * Every check `addEventEntries` makes before its first write, made WITHOUT writing.
 *
 * `addEventEntries` runs exactly this, so its guards live in one place; a caller that must add entries as
 * the SECOND step of a mutation (`destroyGroupEntry` re-entering a dissolved PAIR's individuals) asks the
 * same question before its first write.
 */
function evaluateEventEntries(params: AddEventEntriesArgs): EventEntriesEvaluation {
  const {
    entryStatus = DIRECT_ACCEPTANCE,
    enforceCategory = false,
    enforceGender = true,
    policyDefinitions,
    tournamentRecord,
    drawDefinition,
    extensions,
    extension,
    drawId,
    event,
  } = params;

  const stack = 'addEventEntries';

  // Validate params
  const paramValidation = validateAddEventEntriesParams(params, stack);
  if ('error' in paramValidation) return { refusal: paramValidation };
  const participantIds = 'participantIds' in paramValidation ? paramValidation.participantIds : [];

  // Validate extensions
  const extensionValidation = validateExtensions(extensions, extension, stack);
  if (extensionValidation) return { refusal: extensionValidation };

  // Resolve policies and gender enforcement
  const { genderEnforced } = resolvePoliciesAndGender({
    policyDefinitions,
    tournamentRecord,
    event,
    enforceGender,
  });

  const checkTypedParticipants = !!tournamentRecord;
  const mismatchedGender: any[] = [];

  const rotatingPartners =
    !!drawId && drawId === drawDefinition?.drawId && isRotatingPartnerDraw(drawDefinition, event);
  let typedParticipantIds = getTypedParticipantIdsHelper({
    rotatingPartners,
    tournamentRecord,
    participantIds,
    event,
    entryStatus,
    genderEnforced,
    mismatchedGender,
  });

  // Category validation
  const categoryRejections: CategoryRejection[] = [];

  typedParticipantIds = validateCategoryHelper({
    enforceCategory,
    event,
    tournamentRecord,
    typedParticipantIds,
    categoryRejections,
  });

  const validParticipantIds = getValidParticipantIds({
    participantIds,
    typedParticipantIds,
    checkTypedParticipants,
  });

  if (rotatingPartners && (!checkTypedParticipants || validParticipantIds.length !== participantIds.length)) {
    return {
      refusal: decorateResult({
        result: { error: INVALID_PARTICIPANT_IDS },
        stack,
        context: { mismatchedGender, categoryRejections },
      }),
    };
  }

  // Refuse before writing: an invalid participantId anywhere in the list rejects the whole call,
  // so no entry (event or draw) is added for the valid ones either.
  if (validParticipantIds.length !== participantIds.length)
    return {
      refusal: decorateResult({
        context: definedAttributes({
          categoryRejections: categoryRejections.length ? categoryRejections : undefined,
          mismatchedGender: mismatchedGender.length ? mismatchedGender : undefined,
          gender: event.gender,
        }),
        result: { error: INVALID_PARTICIPANT_IDS },
        stack,
      }),
    };

  return { validParticipantIds, categoryRejections, rotatingPartners };
}

/**
 * Would `addEventEntries` with these params refuse, and with what? Writes nothing.
 * Returns the refusal `addEventEntries` would return, or `undefined` when it would proceed.
 */
export function addEventEntriesRefusal(params: AddEventEntriesArgs): ResultType | undefined {
  return evaluateEventEntries(params).refusal;
}

export function addEventEntries(params: AddEventEntriesArgs): ResultType {
  const {
    suppressDuplicateEntries = true,
    entryStatus = DIRECT_ACCEPTANCE,
    autoEntryPositions = true,
    entryStageSequence,
    entryStage = MAIN,
    tournamentRecord,
    ignoreStageSpace,
    drawDefinition,
    roundTarget,
    extensions,
    extension,
    drawId,
    event,
  } = params;

  const stack = 'addEventEntries';

  // every refusal is decided here, before the first write
  const evaluation = evaluateEventEntries(params);
  if (evaluation.refusal) return evaluation.refusal;
  const { validParticipantIds, categoryRejections, rotatingPartners } = evaluation;

  const addedParticipantIdEntries: string[] = [];
  const removedEntries: any[] = [];
  let info;

  const eventEntriesBefore = entriesKey(event.entries);
  event.entries ??= [];
  const existingIds = new Set(event.entries.map((e: any) => e.participantId || e.participant?.participantId));

  const ungroupedStatus = entryStatus === UNPAIRED ? UNPAIRED : UNGROUPED;
  const eventEntryStatus = rotatingPartners ? ungroupedStatus : entryStatus;
  const updatedEntryStatuses = rotatingPartners
    ? updateUngroupedEntryStatuses(event, validParticipantIds, eventEntryStatus)
    : 0;

  createEntriesHelper({
    validParticipantIds,
    existingIds,
    entryStatus: eventEntryStatus,
    entryStage,
    extensions,
    extension,
    roundTarget,
    entryStageSequence,
    addedParticipantIdEntries,
    event,
  });

  // every entry made with a drawId is entered in the draw, ungrouped individuals included (an AD_HOC doubles field
  // holds them). The test here was isUngrouped(entryStage), a stage against statuses, which never held
  if (drawId) {
    const result = addDrawEntries({
      participantIds: validParticipantIds,
      suppressDuplicateEntries,
      tournamentRecord,
      autoEntryPositions,
      entryStageSequence,
      ignoreStageSpace,
      drawDefinition,
      entryStatus: rotatingPartners && isUngrouped(entryStatus) ? DIRECT_ACCEPTANCE : entryStatus,
      roundTarget,
      entryStage,
      extension,
      drawId,
      event,
    });

    // Ignore error if drawId is included but entry can't be added to drawDefinition/flightProfile
    // return error as info to client
    if (result.error) {
      info = result.error;
    }
  }

  removeUngroupedParticipantIdsHelper({ event, tournamentRecord, removedEntries });

  if (autoEntryPositions) {
    event.entries = refreshEntryPositions({
      entries: event.entries ?? [],
    });
  }

  const addedEntriesCount = addedParticipantIdEntries.length;
  const removedEntriesCount = removedEntries.length;

  // event.entries changed → dispatch MODIFY_EVENT_ENTRIES so projections and the
  // record's modified flag reflect the roster change. Compared as well as counted: refreshing
  // entryPositions changes entries that were neither added nor removed.
  const eventEntriesChanged = entriesKey(event.entries) !== eventEntriesBefore;
  if (addedEntriesCount || removedEntriesCount || updatedEntryStatuses || eventEntriesChanged) {
    modifyEventEntriesNotice({ event, tournamentId: tournamentRecord?.tournamentId });
  }

  return decorateResult({
    result: {
      ...SUCCESS,
      addedEntriesCount,
      removedEntriesCount,
      ...(categoryRejections.length && {
        context: definedAttributes({
          categoryRejections,
        }),
      }),
    },
    stack,
    info,
  });
}
