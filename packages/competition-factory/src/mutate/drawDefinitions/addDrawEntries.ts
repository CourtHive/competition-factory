import { buildIndividualIdsMap, getSharedIndividualConflicts } from '@Query/participants/individualParticipantIds';
import { isRotatingPartnerDraw, validateRotatingPartnerEntrants } from '@Validators/rotatingPartnerDraw';
import { addDrawEntries as addEntries } from '@Mutate/drawDefinitions/entryGovernor/addDrawEntries';
import { modifyDrawEntriesNotice } from '@Mutate/notifications/entriesNotifications';
import { refreshEntryPositions } from '@Mutate/entries/refreshEntryPositions';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { writeAdHocRosters } from '@Mutate/structures/adHocRoster';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { getParticipantId } from '@Functions/global/extractors';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { entriesKey } from '@Mutate/events/eventChangeNotice';
import { isUngrouped } from '@Query/entries/isUngrouped';

// constants and types
import { DIRECT_ACCEPTANCE, DIRECT_ENTRY_STATUSES, LUCKY_LOSER } from '@Constants/entryStatusConstants';
import { MAIN, VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { DOUBLES } from '@Constants/eventConstants';
import { Flight } from '@Types/factoryTypes';
import {
  EntryStatusUnion,
  Participant,
  Entry,
  DrawDefinition,
  Event,
  Extension,
  StageTypeUnion,
  Tournament,
} from '@Types/tournamentTypes';
import {
  SHARED_INDIVIDUAL_PARTICIPANT,
  MISSING_PARTICIPANT_IDS,
  EVENT_NOT_FOUND,
  MISSING_DRAW_ID,
  MISSING_ENTRIES,
  INVALID_ENTRIES,
} from '@Constants/errorConditionConstants';

type AddDrawEntriesArgs = {
  suppressDuplicateEntries?: boolean;
  tournamentRecord?: Tournament;
  autoEntryPositions?: boolean;
  entryStageSequence?: number;
  ignoreStageSpace?: boolean;
  participantIds: string[];
  drawDefinition?: DrawDefinition;
  entryStatus?: EntryStatusUnion;
  roundTarget?: number;
  entryStage?: StageTypeUnion;
  extension?: Extension;
  drawId: string;
  event: Event;
};
export function addDrawEntries({
  suppressDuplicateEntries = true,
  tournamentRecord,
  autoEntryPositions = true,
  entryStageSequence,
  ignoreStageSpace,
  participantIds,
  drawDefinition,
  entryStatus,
  roundTarget,
  entryStage,
  extension,
  drawId,
  event,
}: AddDrawEntriesArgs) {
  if (!participantIds?.length) return { error: MISSING_PARTICIPANT_IDS };
  if (!event) return { error: EVENT_NOT_FOUND };
  if (!drawId) return { error: MISSING_DRAW_ID };

  if (isRotatingPartnerDraw(drawDefinition, event)) {
    const validation = validateRotatingPartnerEntrants({ participantIds, tournamentRecord });
    if (validation.error) return validation;
  }

  // Event-level ungrouped individuals are not ordinary doubles draw entrants.
  if (event.eventType === DOUBLES && !isRotatingPartnerDraw(drawDefinition, event) && !isUngrouped(entryStatus)) {
    const requested = new Set(participantIds);
    if (
      tournamentRecord?.participants?.some(
        (participant: Participant) =>
          requested.has(participant.participantId) && participant.participantType === INDIVIDUAL,
      ) ||
      (!tournamentRecord &&
        (event.entries ?? []).some(
          (entry: Entry) => requested.has(entry.participantId) && isUngrouped(entry.entryStatus),
        ))
    )
      return { error: INVALID_ENTRIES };
  }

  const eventEnteredParticipantIds = (event.entries ?? []).map(getParticipantId);
  const missingEventEntries = participantIds.filter(
    (participantId) => !eventEnteredParticipantIds.includes(participantId),
  );
  if (missingEventEntries.length) return { error: MISSING_ENTRIES };

  // In a bracketed draw the entries of a stage are a committed field in which any two entrants may
  // be drawn against each other, so a PAIR sharing an individual with another entry in that stage
  // can produce a matchUp with one person on both sides. Checked against the entries already
  // present AND within this batch, since one call can introduce both halves of a conflict.
  //
  // Three exemptions, each for a different reason:
  //   - AD_HOC types: their entries are a roster, not a field, and one person partnering several
  //     others is the point. Generation there pairs only legal opponents instead.
  //   - VOLUNTARY_CONSOLATION and LUCKY_LOSER: these deliberately re-enter participants who are
  //     already entered elsewhere, which is why the duplicate-entry check exempts them too.
  //   - anything outside DIRECT_ENTRY_STATUSES: an ALTERNATE is a waiting list, not the field. It
  //     becomes a conflict only when promoted, which goes through this same guard.
  // Comparison is scoped to the same entryStage, because a participant in MAIN and the same
  // participant in a consolation stage are entrants in two different fields, not one conflict.
  const competing = DIRECT_ENTRY_STATUSES.includes(entryStatus ?? DIRECT_ACCEPTANCE);
  const stageExempt = entryStage === VOLUNTARY_CONSOLATION || entryStatus === LUCKY_LOSER || !competing;
  if (drawDefinition && !isAdHocType(drawDefinition.drawType) && !stageExempt) {
    const targetStage = entryStage ?? MAIN;
    const sameStageEntryIds = (drawDefinition.entries ?? [])
      .filter((entry) => (entry.entryStage ?? MAIN) === targetStage)
      .filter((entry) => (DIRECT_ENTRY_STATUSES as (string | undefined)[]).includes(entry.entryStatus))
      .map(getParticipantId);

    const conflictingPairs = getSharedIndividualConflicts({
      individualIdsMap: buildIndividualIdsMap(tournamentRecord?.participants),
      participantIds: [...sameStageEntryIds, ...participantIds],
    }).filter(([a, b]) => participantIds.includes(a) || participantIds.includes(b));

    if (conflictingPairs.length) {
      return { error: SHARED_INDIVIDUAL_PARTICIPANT, context: { conflictingPairs } };
    }
  }

  const tournamentId = tournamentRecord?.tournamentId;
  const eventId = event.eventId;

  if (drawDefinition) {
    const drawEntriesBefore = entriesKey(drawDefinition.entries);
    const result = addEntries({
      stageSequence: entryStageSequence,
      suppressDuplicateEntries,
      autoEntryPositions,
      stage: entryStage,
      ignoreStageSpace,
      tournamentRecord,
      participantIds,
      drawDefinition,
      entryStatus,
      roundTarget,
      extension,
      event,
    });
    if (result.error) return result;
    if (entriesKey(drawDefinition.entries) !== drawEntriesBefore) {
      modifyDrawEntriesNotice({ drawDefinition, tournamentId, eventId });
    }
    // an entrant added to a generated ad hoc draw joins the roster of its stage (`writeAdHocRoster`)
    if (writeAdHocRosters({ tournamentRecord, drawDefinition, event }).changed) modifyDrawNotice({ drawDefinition });
  }

  const { flightProfile } = getFlightProfile({ event });
  const flight = flightProfile?.flights.find((flight) => flight.drawId === drawId);

  if (flight?.drawEntries) {
    const flightEntriesBefore = entriesKey(flight.drawEntries);
    participantIds.forEach((participantId) => {
      const invalidLuckyLoser =
        entryStatus === LUCKY_LOSER &&
        participantInFlightEntries({
          participantId,
          entryStatus,
          flight,
        });
      const invalidVoluntaryConsolation =
        entryStage === VOLUNTARY_CONSOLATION &&
        participantInFlightEntries({
          participantId,
          entryStage,
          flight,
        });
      const invalidEntry =
        entryStatus !== LUCKY_LOSER &&
        entryStage !== VOLUNTARY_CONSOLATION &&
        participantInFlightEntries({ flight, participantId });

      if (!invalidEntry && !invalidLuckyLoser && !invalidVoluntaryConsolation) {
        flight.drawEntries.push({
          participantId,
          entryStatus,
          entryStage,
        });
      }
    });

    if (autoEntryPositions) {
      flight.drawEntries = refreshEntryPositions({
        entries: flight.drawEntries,
      });
    }

    // a flight's drawEntries live in the event's flight profile: changing them modifies the event
    if (entriesKey(flight.drawEntries) !== flightEntriesBefore) modifyEventNotice({ tournamentId, event });
  }

  return { ...SUCCESS };
}

type ParticipantInFlightEntriesArgs = {
  entryStatus?: EntryStatusUnion;
  participantId: string;
  entryStage?: string;
  flight: Flight;
};
function participantInFlightEntries({
  participantId,
  entryStatus,
  entryStage,
  flight,
}: ParticipantInFlightEntriesArgs) {
  const inEntries = flight.drawEntries?.find(
    (entry) =>
      entry.participantId === participantId &&
      (!entryStatus || entryStatus === entry.entryStatus) &&
      (!entryStage || entryStage === entry.entryStage),
  );
  return participantId && inEntries;
}
