import { addDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { getParticipants } from '@Query/participants/getParticipants';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { addEventEntries } from '@Mutate/entries/addEventEntries';

// constants and types
import type { DrawDefinition, Event, Participant, ParticipantRoleUnion, Tournament } from '@Types/tournamentTypes';
import { GROUP, TEAM, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import { UNGROUPED } from '@Constants/entryStatusConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { LINEUPS } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  CANNOT_REMOVE_PARTICIPANTS,
  ErrorType,
  INVALID_PARTICIPANT_TYPE,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VALUE,
  NO_PARTICIPANT_REMOVED,
  PARTICIPANT_NOT_FOUND,
} from '@Constants/errorConditionConstants';

type RemoveIndividualParticipantIdsArgs = {
  addIndividualParticipantsToEvents?: boolean;
  individualParticipantIds: string[];
  groupingParticipantId: string;
  tournamentRecord: Tournament;
  suppressErrors?: boolean;
};
export function removeIndividualParticipantIds({
  addIndividualParticipantsToEvents,
  individualParticipantIds,
  groupingParticipantId,
  tournamentRecord,
  suppressErrors,
}: RemoveIndividualParticipantIdsArgs) {
  const stack = 'removeIndividualParticipantIds';
  if (!tournamentRecord)
    return decorateResult({
      result: { error: MISSING_TOURNAMENT_RECORD },
      stack,
    });
  if (!groupingParticipantId || !individualParticipantIds)
    return decorateResult({ result: { error: MISSING_VALUE }, stack });

  const tournamentParticipants = tournamentRecord.participants ?? [];

  const groupingParticipant: any = tournamentParticipants.find((participant) => {
    return participant.participantId === groupingParticipantId;
  });
  if (!groupingParticipant) return decorateResult({ result: { error: PARTICIPANT_NOT_FOUND }, stack });

  if (![TEAM, GROUP].includes(groupingParticipant.participantType)) {
    return decorateResult({
      result: {
        participantType: groupingParticipant.participantType,
        error: INVALID_PARTICIPANT_TYPE,
      },
      stack,
    });
  }

  const result = removeParticipantIdsFromGroupingParticipant({
    individualParticipantIds,
    groupingParticipant,
    tournamentRecord,
    suppressErrors,
  });
  const { removed, error } = result;

  if (error) return decorateResult({ result, stack });

  if (addIndividualParticipantsToEvents) {
    for (const event of tournamentRecord.events ?? []) {
      const enteredIds = new Set((event.entries ?? []).map(({ participantId }) => participantId).filter(Boolean));

      if (enteredIds.has(groupingParticipantId)) {
        const participantIdsToEnter = removed?.filter((participantId) => !enteredIds.has(participantId));
        addEventEntries({
          participantIds: participantIdsToEnter,
          entryStatus: UNGROUPED,
          tournamentRecord,
          event,
        });
      }
    }
  }

  if (removed) {
    modifyParticipantsNotice({
      tournamentId: tournamentRecord.tournamentId,
      participants: [groupingParticipant],
    });
  }

  return { ...SUCCESS, ...result };
}

type RemoveFromGroupingParticipantArgs = {
  participants?: HydratedParticipant[];
  individualParticipantIds?: string[];
  groupingParticipant: Participant;
  /** the in-context matchUps by matchUpId, as getParticipants returns them */
  mappedMatchUps?: { [matchUpId: string]: HydratedMatchUp };
  tournamentRecord: Tournament;
  suppressErrors?: boolean;
};
function removeParticipantIdsFromGroupingParticipant({
  individualParticipantIds = [],
  groupingParticipant,
  tournamentRecord,
  suppressErrors,
  mappedMatchUps,
  participants,
}: RemoveFromGroupingParticipantArgs): {
  groupingParticipantId?: string;
  cannotRemove?: string[];
  notRemoved?: string[];
  removed?: string[];
  error?: ErrorType;
} {
  const removed: string[] = [];
  if (!groupingParticipant) return { removed };
  const notRemoved: string[] = [];
  const cannotRemove: string[] = [];

  if (!participants) {
    ({ participants, mappedMatchUps } = getParticipants({
      withMatchUps: true,
      tournamentRecord,
      withEvents: true,
    }));
  }

  const inContextGroupingParticipant = participants?.find(
    ({ participantId }) => participantId === groupingParticipant.participantId,
  );

  const groupingParticipantEventIds = inContextGroupingParticipant?.events?.map(({ eventId }) => eventId);

  const individualIdSet = new Set(individualParticipantIds);

  const updatedIndividualParticipantIds = (groupingParticipant.individualParticipantIds ?? []).filter(
    (participantId) => {
      if (!individualIdSet.has(participantId)) {
        notRemoved.push(participantId);
        return true;
      }

      const hasScoredMatchUps = participantHasScoredGroupingMatchUps({
        groupingParticipantEventIds,
        mappedMatchUps,
        participantId,
        participants,
      });

      if (hasScoredMatchUps) {
        cannotRemove.push(participantId);
        return true;
      }

      removed.push(participantId);
      purgeParticipantFromLineUps({
        groupingParticipantId: groupingParticipant.participantId,
        tournamentRecord,
        participantId,
      });
      return false;
    },
  );

  // a grouping that lost no member is left exactly as stored
  if (removed.length) groupingParticipant.individualParticipantIds = updatedIndividualParticipantIds;

  const result = {
    groupingParticipantId: groupingParticipant.participantId,
    cannotRemove,
    notRemoved,
    removed,
  };

  return (
    (cannotRemove.length &&
      !suppressErrors && {
        ...result,
        cannotRemove,
        error: CANNOT_REMOVE_PARTICIPANTS,
      }) ||
    result
  );
}

function participantHasScoredGroupingMatchUps({
  groupingParticipantEventIds,
  mappedMatchUps,
  participantId,
  participants,
}: Pick<RemoveFromGroupingParticipantArgs, 'mappedMatchUps' | 'participants'> & {
  participantId: string;
  groupingParticipantEventIds?: string[];
}) {
  // Both callers request participant events and matchUps, together with the lookup of those same matches.
  const scoredMatchUps = participants
    ?.find((participant) => participant.participantId === participantId)
    ?.matchUps!.filter(({ eventId }) => groupingParticipantEventIds!.includes(eventId!))
    .map(({ matchUpId }) => mappedMatchUps?.[matchUpId] as HydratedMatchUp)
    .filter(({ winningSide, score }) => winningSide || checkScoreHasValue({ score }));
  return (scoredMatchUps?.length as number) > 0;
}

function purgeParticipantFromLineUps({
  groupingParticipantId,
  tournamentRecord,
  participantId,
}: Pick<RemoveIndividualParticipantIdsArgs, 'groupingParticipantId' | 'tournamentRecord'> & { participantId: string }) {
  for (const event of tournamentRecord.events ?? []) {
    for (const drawDefinition of event.drawDefinitions ?? []) {
      purgeFromDrawLineUp({ drawDefinition, groupingParticipantId, participantId });
      purgeFromMatchUpLineUps({ drawDefinition, tournamentRecord, participantId, event });
    }
  }
}

function purgeFromDrawLineUp({
  drawDefinition,
  groupingParticipantId,
  participantId,
}: {
  drawDefinition: DrawDefinition;
  groupingParticipantId: string;
  participantId: string;
}) {
  const lineUps: DrawDefinition['lineUps'] = firstClassOrExtension({
    element: drawDefinition,
    attribute: 'lineUps',
    name: LINEUPS,
  });
  const lineUp = lineUps?.[groupingParticipantId];
  if (lineUps && lineUp) {
    lineUps[groupingParticipantId] = lineUp.filter((assignment) => assignment.participantId !== participantId);
    setFirstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS, value: lineUps });
    addDrawNotice({ drawDefinition });
  }
}

function purgeFromMatchUpLineUps({
  drawDefinition,
  tournamentRecord,
  participantId,
  event,
}: {
  drawDefinition: DrawDefinition;
  tournamentRecord: Tournament;
  participantId: string;
  event: Event;
}) {
  const matchUps = allDrawMatchUps({ drawDefinition, inContext: false }).matchUps ?? [];

  for (const matchUp of matchUps) {
    for (const side of matchUp.sides ?? []) {
      const lineUp = side.lineUp ?? [];
      const containsParticipant = lineUp.find((assignment) => assignment.participantId === participantId);
      if (containsParticipant) {
        side.lineUp = lineUp.filter((assignment) => assignment.participantId !== participantId);
        modifyMatchUpNotice({
          tournamentId: tournamentRecord?.tournamentId,
          drawDefinition,
          matchUp,
          event,
        });
      }
    }
  }
}

type RemoveParticipantIdsFromAllTeamsArgs = {
  participantRole?: ParticipantRoleUnion;
  individualParticipantIds?: string[];
  tournamentRecord: Tournament;
  groupingTypes?: string[];
};
export function removeParticipantIdsFromAllTeams({
  participantRole = COMPETITOR,
  individualParticipantIds = [],
  groupingTypes = [TEAM_PARTICIPANT, GROUP],
  tournamentRecord,
}: RemoveParticipantIdsFromAllTeamsArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  const tournamentParticipants = tournamentRecord.participants ?? [];

  const { participants, mappedMatchUps } = getParticipants({
    withMatchUps: true,
    tournamentRecord,
    withEvents: true,
  });

  let modifications = 0;
  const modified: Participant[] = [];
  tournamentParticipants
    .filter((participant) => {
      return (
        (participant.participantRole === participantRole || !participant.participantRole) &&
        participant.participantType &&
        groupingTypes.includes(participant.participantType)
      );
    })
    .forEach((grouping) => {
      const { removed } = removeParticipantIdsFromGroupingParticipant({
        groupingParticipant: grouping,
        individualParticipantIds,
        tournamentRecord,
        mappedMatchUps,
        participants,
      });
      // only a team that actually lost a member is modified; a non-member of every team is refused below
      if (removed?.length) {
        modifications++;
        modified.push(grouping);
      }
    });

  modifyParticipantsNotice({ tournamentId: tournamentRecord.tournamentId, participants: modified });

  return modifications ? SUCCESS : { error: NO_PARTICIPANT_REMOVED };
}
