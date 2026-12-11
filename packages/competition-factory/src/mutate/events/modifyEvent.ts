import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { categoryCanContain } from '@Helpers/categories/categoryCanContain';
import { getCategoryAgeDetails } from '@Query/event/getCategoryAgeDetails';
import { eventTypeChangeTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { validateEntryProfile } from '@Validators/validateEntryProfile';
import { getParticipants } from '@Query/participants/getParticipants';
import { categoryTypeRefusal } from '@Validators/categoryTypeRefusal';
import { decorateResult } from '@Functions/global/decorateResult';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { validateCategory } from '@Validators/validateCategory';
import { checkUnifiedIds } from '@Mutate/base/unifiedIds';
import { normalizeGender } from '@Helpers/coercedGender';
import { setEventDates } from './setEventDates';
import { isMixed } from '@Validators/isMixed';
import { isAny } from '@Validators/isAny';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { unique } from '@Tools/arrays';

import type { HydratedParticipant } from '@Types/hydrated';

// constants and types
import { ALTERNATE, STRUCTURE_SELECTED_STATUSES } from '@Constants/entryStatusConstants';
import { DOUBLES, HYBRID, SINGLES, TEAM } from '@Constants/eventConstants';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { competitionFormat } from '@Types/competitionFormat';
import { OBJECT } from '@Constants/attributeConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  CATEGORY_MISMATCH,
  INVALID_CATEGORY,
  INVALID_EVENT_TYPE,
  INVALID_GENDER,
  MISSING_BIRTH_DATE,
  MISSING_TIE_FORMAT,
} from '@Constants/errorConditionConstants';
import {
  Category,
  Event,
  Tournament,
  EventEntryProfile,
  EventTypeUnion,
  GenderUnion,
  MatchUp,
  Structure,
  TieFormat,
  UnifiedEventID,
} from '@Types/tournamentTypes';

type EntryProfileUpdate = { [K in keyof EventEntryProfile]?: EventEntryProfile[K] | null };

type ModifyEventArgs = {
  tournamentRecord: Tournament;
  eventUpdates: {
    eventType?: EventTypeUnion;
    gender?: GenderUnion;
    startDate?: string;
    endDate?: string;
    category?: Category;
    eventName?: string;
    // The event's identity in other organisations' systems; the entry flagged `isOrigin`
    // is the sanctioning source. Pass an array to replace the whole set (the natural
    // grain — a caller reconciling against a sanctioning body holds the full list), or
    // null to clear it. Mirrors the competitionFormat null-clears convention below.
    eventOtherIds?: UnifiedEventID[] | null;
    // Set to a competitionFormat object to attach sport rules (timers,
    // multipliers, penalties) to the event. Pass null to clear an existing
    // value. Hierarchical resolution lets drawDefinition/structure overrides
    // win at lower scopes. See @Types/competitionFormat.
    competitionFormat?: competitionFormat | null;
    // How the event accepts entries, and how many. MERGED into the existing profile key by key, so a
    // caller that edits only the sizes keeps what it does not show (selectionProcess, extensions, ...);
    // a key set to null removes it. null for the whole profile clears it. The merged profile is
    // validated as stored — see validateEntryProfile.
    entryProfile?: EntryProfileUpdate | null;
  };
  eventId: string;
  event: Event;
};

export function modifyEvent(params: ModifyEventArgs): ResultType {
  const paramsCheck = checkRequiredParameters(params, [
    { tournamentRecord: true, eventId: true, event: true },
    { eventUpdates: true, _ofType: OBJECT },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const { eventUpdates, event } = params;
  const stack = 'modifyEvent';

  // normalize accepted TODS short codes (M/F/X/A) to the canonical extended form
  // before validation + persistence, so records stay canonical at rest
  if (eventUpdates.gender) eventUpdates.gender = normalizeGender(eventUpdates.gender);

  const enteredParticipants = getEnteredParticipants(params);
  const participantsProfile = getParticipantsProfile({ enteredParticipants });
  const { enteredParticipantGenders, enteredParticipantTypes } = participantsProfile;

  const flights = getFlightProfile({ event })?.flightProfile?.flights;
  const noFlightsNoDraws = !event.drawDefinitions?.length && !flights?.length;

  const genderResult = checkGenderUpdates({ noFlightsNoDraws, enteredParticipantGenders, eventUpdates, stack });
  if (genderResult.error) return genderResult;

  const eventTypeResult = checkEventType({ enteredParticipantTypes, eventUpdates, stack });
  if (eventTypeResult.error) return eventTypeResult;

  // a tieFormat describes a TEAM tie: an event that holds one is not changed to another type
  const tieFormatRefusal = eventTypeChangeTieFormatRefusal({ eventType: eventUpdates.eventType, event });
  if (tieFormatRefusal) return decorateResult({ result: tieFormatRefusal, stack });

  const categoryResult = checkCategoryUpdates({ ...params, ...participantsProfile, enteredParticipants, stack });
  if (categoryResult.error) return categoryResult;

  // the entry profile is validated before the dates are written: the date update is the first write, so every
  // refusal must come before it
  const entryProfileResult = mergeEntryProfile({ event, entryProfile: eventUpdates.entryProfile, stack });
  if (entryProfileResult.error) return entryProfileResult;

  // the same rule every Unified*ID grain enforces: each entry names its organisationId, at most one carries isOrigin
  if (eventUpdates.eventOtherIds !== undefined && eventUpdates.eventOtherIds !== null) {
    const otherIdsCheck = checkUnifiedIds(eventUpdates.eventOtherIds);
    if (otherIdsCheck?.error) return decorateResult({ result: otherIdsCheck, stack });
  }

  const dateResult = dateUpdates({ ...params, stack });
  if (dateResult.error) return dateResult;

  if (eventUpdates.eventType) event.eventType = eventUpdates.eventType;
  if (eventUpdates.eventName) event.eventName = eventUpdates.eventName;
  if (eventUpdates.gender) event.gender = eventUpdates.gender;
  // validated above (checkCategoryUpdates: age, team and collection fit) and then never applied, so a
  // category edit reported success and changed nothing (2026-10-18)
  // the event stores copies of the objects it is given, here and below: later writes to them are not the caller's
  if (eventUpdates.category) event.category = makeDeepCopy(eventUpdates.category, false, true);

  if (eventUpdates.competitionFormat !== undefined) {
    if (eventUpdates.competitionFormat === null) {
      delete event.competitionFormat;
    } else {
      event.competitionFormat = makeDeepCopy(eventUpdates.competitionFormat, false, true);
    }
  }

  if (entryProfileResult.entryProfile === null) delete event.entryProfile;
  else if (entryProfileResult.entryProfile) event.entryProfile = entryProfileResult.entryProfile;

  if (eventUpdates.eventOtherIds !== undefined) {
    if (eventUpdates.eventOtherIds === null) {
      delete event.eventOtherIds;
    } else {
      event.eventOtherIds = makeDeepCopy(eventUpdates.eventOtherIds, false, true);
    }
  }

  // event attributes changed → dispatch MODIFY_EVENT (deduped by eventId with any
  // notice fired by an internal setEventDates call).
  modifyEventNotice({ event, tournamentId: params.tournamentRecord?.tournamentId });

  // a date change that leaves scheduled matchUps on days the event does not play lands, with its warnings
  return dateResult.warnings?.length ? { ...SUCCESS, warnings: dateResult.warnings } : { ...SUCCESS };
}

// resolves the profile modifyEvent will store, without applying it: null clears, undefined leaves it
function mergeEntryProfile({
  entryProfile,
  event,
  stack,
}: {
  entryProfile?: EntryProfileUpdate | null;
  event: Event;
  stack: string;
}): ResultType & { entryProfile?: EventEntryProfile | null } {
  if (entryProfile === undefined) return { ...SUCCESS };
  if (entryProfile === null) return { ...SUCCESS, entryProfile: null };

  if (typeof entryProfile !== 'object' || Array.isArray(entryProfile))
    return decorateResult({ result: validateEntryProfile(entryProfile), stack });

  const merged: Record<string, unknown> = { ...event.entryProfile };
  for (const [key, value] of Object.entries(entryProfile)) {
    if (value === null) delete merged[key];
    else if (value !== undefined) merged[key] = value;
  }

  const mergedResult = validateEntryProfile(merged);
  if (mergedResult.error) return decorateResult({ result: mergedResult, stack });

  // removing every key leaves no profile, rather than an empty one
  return { ...SUCCESS, entryProfile: Object.keys(merged).length ? (merged as EventEntryProfile) : null };
}

type CategoryUpdateArgs = ModifyEventArgs & { enteredParticipants: HydratedParticipant[]; stack: string };

function checkCategoryUpdates(params: CategoryUpdateArgs) {
  const category = params.eventUpdates?.category;
  if (!category) return { ...SUCCESS };

  // a category written with a type outside its vocabulary is refused, not stored as given
  const typeRefusal = categoryTypeRefusal(category);
  if (typeRefusal) return typeRefusal;
  const categoryCheck = validateCategory({ category });
  if (categoryCheck.error) return categoryCheck;

  if (params.event.eventType === TEAM) {
    const teamCategoryResult = checkTeamCategory(params);
    if (teamCategoryResult.error) return teamCategoryResult;
  }

  if (params.enteredParticipants?.length) {
    const participantAgeResult = checkParticipantAges(params, category);
    if (participantAgeResult.error) return participantAgeResult;
  }

  return { ...SUCCESS };
}

function checkTeamCategory(params: CategoryUpdateArgs) {
  const { tieFormats, unresolved } = eventTeamTieFormats(params.event);
  // a reference to a format the event does not hold cannot be checked: refuse rather than pass it
  if (unresolved)
    return decorateResult({
      result: { error: MISSING_TIE_FORMAT },
      context: { tieFormatId: unresolved },
      stack: params.stack,
    });

  const category = params.eventUpdates.category!;
  const validCategory = tieFormats.every((tieFormat) =>
    (tieFormat.collectionDefinitions ?? []).every(
      (cd) => !cd.category || categoryCanContain({ category, childCategory: cd.category }).valid,
    ),
  );
  if (!validCategory) return decorateResult({ result: { error: INVALID_CATEGORY }, stack: params.stack });
  return { ...SUCCESS };
}

type TieFormatHolder = { tieFormat?: TieFormat; tieFormatId?: string; structures?: Structure[]; matchUps?: MatchUp[] };

// every format the event's matchUps can be scored by: inline on the event, a draw, a structure or a matchUp, and every
// format the event registers (aggregation exchanges inline formats for references into `event.tieFormats`)
function eventTeamTieFormats(event: Event): { tieFormats: TieFormat[]; unresolved?: string } {
  const registered = event.tieFormats ?? [];
  const tieFormats: TieFormat[] = [...registered];
  let unresolved: string | undefined;

  const collect = (holder: TieFormatHolder) => {
    if (holder.tieFormat) {
      tieFormats.push(holder.tieFormat);
    } else if (holder.tieFormatId && !registered.some(({ tieFormatId }) => tieFormatId === holder.tieFormatId)) {
      unresolved ??= holder.tieFormatId;
    }
    for (const structure of holder.structures ?? []) collect(structure);
    for (const matchUp of holder.matchUps ?? []) collect(matchUp);
  };

  collect(event);
  for (const drawDefinition of event.drawDefinitions ?? []) collect(drawDefinition);

  return { tieFormats, unresolved };
}

function checkParticipantAges(params: CategoryUpdateArgs, category: Category) {
  const startDate = params.eventUpdates.startDate || params.event.startDate || params.tournamentRecord.startDate;
  const endDate = params.eventUpdates.endDate || params.event.endDate || params.tournamentRecord.endDate;
  const individualParticipants = params.enteredParticipants.flatMap((p) =>
    p.participantType === INDIVIDUAL ? [p] : (p.individualParticipants ?? []),
  );

  const startAgeDetails = getCategoryAgeDetails({ category, consideredDate: startDate });
  const endAgeDetails = getCategoryAgeDetails({ category, consideredDate: endDate });

  if (
    startAgeDetails?.ageMinDate ||
    startAgeDetails?.ageMaxDate ||
    endAgeDetails?.ageMinDate ||
    endAgeDetails?.ageMaxDate
  ) {
    for (const individualParticipant of individualParticipants) {
      const birthDate = individualParticipant.person?.birthDate;
      const birthYear = individualParticipant.person?.birthYear;
      if (!birthDate && birthYear === undefined) {
        return decorateResult({ result: { error: MISSING_BIRTH_DATE }, stack: params.stack });
      }
      // birthDate authoritative; for a year-precision birthYear use a mid-year
      // representative date (minimises error against the date-boundary checks).
      const birthTime = new Date(birthDate ?? `${birthYear}-07-01`).getTime();

      const startCheck = checkAgeAgainstDetails(birthTime, startAgeDetails, params.stack);
      if (startCheck) return startCheck;

      const endCheck = checkAgeAgainstDetails(birthTime, endAgeDetails, params.stack);
      if (endCheck) return endCheck;
    }
  }
  return { ...SUCCESS };
}

function checkAgeAgainstDetails(birthTime: number, ageDetails: any, stack: string) {
  if (!ageDetails) return null;

  if (ageDetails.ageMinDate || ageDetails.ageMaxDate) {
    const minTime = new Date(ageDetails.ageMinDate).getTime();
    const maxTime = new Date(ageDetails.ageMaxDate).getTime();
    if (birthTime < minTime || birthTime > maxTime) {
      return decorateResult({ result: { error: CATEGORY_MISMATCH }, stack });
    }
  }
  return null;
}

function dateUpdates(params: ModifyEventArgs & { stack: string }) {
  const { tournamentRecord, eventUpdates, event, stack } = params;
  if (eventUpdates.startDate || eventUpdates.endDate) {
    const result = setEventDates({
      startDate: eventUpdates.startDate || event.startDate || tournamentRecord.startDate,
      endDate: eventUpdates.endDate || event.endDate || tournamentRecord.endDate,
      tournamentRecord,
      event,
    });
    if (result.error) return decorateResult({ result, stack });
    // scheduled matchUps now on days the event does not play (EVENT_DATE_INACTIVE): the dates land, the warnings travel
    if (result.warnings?.length) return { ...SUCCESS, warnings: result.warnings };
  }

  return { ...SUCCESS };
}

function getEnteredParticipants(params: ModifyEventArgs) {
  const { tournamentRecord, event } = params;

  const enteredParticipantIds: string[] =
    event?.entries
      ?.filter(({ entryStatus }) => {
        return ([...STRUCTURE_SELECTED_STATUSES, ALTERNATE] as (string | undefined)[]).includes(entryStatus);
      })
      .map(({ participantId }) => participantId) ?? [];

  return enteredParticipantIds
    ? (getParticipants({
        participantFilters: { participantIds: enteredParticipantIds },
        withIndividualParticipants: true,
        tournamentRecord,
      }).participants ?? [])
    : [];
}

function getParticipantsProfile({ enteredParticipants }: { enteredParticipants: HydratedParticipant[] }) {
  const genderAccumulator: (string | undefined)[] = [];
  const enteredParticipantTypes = enteredParticipants.reduce((types: (string | undefined)[], participant) => {
    const genders = participant.person?.sex
      ? [participant.person.sex]
      : (participant.individualParticipants?.map((p) => p.person?.sex) ?? []);
    genderAccumulator.push(...genders);
    return types.includes(participant.participantType) ? types : types.concat(participant.participantType);
  }, []);

  const enteredParticipantGenders: (string | undefined)[] = unique(genderAccumulator);

  return { enteredParticipantTypes, enteredParticipantGenders };
}

function checkGenderUpdates({
  noFlightsNoDraws,
  enteredParticipantGenders,
  eventUpdates,
  stack,
}: {
  noFlightsNoDraws: boolean;
  enteredParticipantGenders: (string | undefined)[];
  eventUpdates: ModifyEventArgs['eventUpdates'];
  stack: string;
}) {
  const validGender =
    !enteredParticipantGenders.length ||
    !eventUpdates.gender ||
    isAny(eventUpdates.gender) ||
    (enteredParticipantGenders.length === 1 && enteredParticipantGenders[0] === eventUpdates.gender) ||
    // MIXED is only a valid gender change if there are no draws or flights
    (noFlightsNoDraws && isMixed(eventUpdates.gender));

  return eventUpdates.gender && !validGender
    ? decorateResult({
        context: { gender: eventUpdates.gender, validGender },
        result: { error: INVALID_GENDER },
        stack,
      })
    : { ...SUCCESS };
}

function checkEventType({
  enteredParticipantTypes,
  eventUpdates,
  stack,
}: {
  enteredParticipantTypes: (string | undefined)[];
  eventUpdates: ModifyEventArgs['eventUpdates'];
  stack: string;
}) {
  const hasMixedTypes = enteredParticipantTypes.includes(INDIVIDUAL) && enteredParticipantTypes.includes(PAIR);
  const validEventTypes = (hasMixedTypes && [HYBRID]) ||
    (enteredParticipantTypes.includes(TEAM) && [TEAM]) ||
    (enteredParticipantTypes.includes(INDIVIDUAL) && [SINGLES, HYBRID]) ||
    (enteredParticipantTypes.includes(PAIR) && [DOUBLES, HYBRID]) || [DOUBLES, SINGLES, TEAM, HYBRID];

  const validEventType = validEventTypes.includes(eventUpdates.eventType ?? '');

  return eventUpdates.eventType && !validEventType
    ? decorateResult({
        context: { participantType: eventUpdates.eventType, validEventType },
        result: { error: INVALID_EVENT_TYPE },
        stack,
      })
    : { ...SUCCESS };
}
