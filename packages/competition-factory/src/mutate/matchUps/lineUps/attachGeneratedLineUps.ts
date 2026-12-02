import { announceDrawChange, attributesSnapshot } from '@Mutate/drawDefinitions/announceDrawChange';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { checkTeamMembership, getTeamMemberships } from './teamMembership';
import { addParticipants } from '@Mutate/participants/addParticipants';
import { pairKey } from '@Mutate/participants/participantsIndex';
import { validateLineUp } from '@Validators/validateTeamLineUp';
import { cloneData } from '@Tools/cloneState';

import { INVALID_VALUES, MISSING_TOURNAMENT_RECORD, INVALID_EVENT_TYPE } from '@Constants/errorConditionConstants';
import type { DrawDefinition, Event, Participant, TieFormat, Tournament } from '@Types/tournamentTypes';
import { INDIVIDUAL, PAIR, TEAM } from '@Constants/participantConstants';
import type { LineUp, ResultType } from '@Types/factoryTypes';
import type { GeneratedPair } from '@Types/factoryTypes';
import { COMPETITOR } from '@Constants/participantRoles';
import { LINEUPS } from '@Constants/extensionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { SUCCESS } from '@Constants/resultConstants';

type AttachGeneratedLineUpsArgs = {
  tournamentRecord: Tournament;
  drawDefinition?: DrawDefinition;
  event: Event;
  lineUps: Record<string, LineUp>;
  participantsToAdd: GeneratedPair[];
};

/** Validate the whole draw's defaults and proposed pairs before publishing either change. */
export function attachGeneratedLineUps({
  tournamentRecord,
  drawDefinition,
  event,
  lineUps,
  participantsToAdd,
}: AttachGeneratedLineUpsArgs): ResultType {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (event?.eventType !== TEAM_EVENT) return { error: INVALID_EVENT_TYPE };
  if (!lineUps || typeof lineUps !== 'object' || Array.isArray(lineUps) || !Array.isArray(participantsToAdd))
    return { error: INVALID_VALUES };
  const participants = new Map((tournamentRecord.participants ?? []).map((p) => [p.participantId, p]));
  const memberships = getTeamMemberships({ tournamentRecord, event });
  const entries = new Set((drawDefinition?.entries ?? event.entries ?? []).map((entry) => entry.participantId));
  const tieFormat: TieFormat | undefined = resolveTieFormat({ drawDefinition, event }).tieFormat;
  const collections = new Map(
    tieFormat?.collectionDefinitions.map((collection) => [collection.collectionId, collection]),
  );

  for (const [teamId, lineUp] of Object.entries(lineUps)) {
    const team = participants.get(teamId);
    if (team?.participantType !== TEAM || !entries.has(teamId) || !Array.isArray(lineUp))
      return { error: INVALID_VALUES };
    for (const player of lineUp) {
      if (
        !player ||
        participants.get(player.participantId)?.participantType !== INDIVIDUAL ||
        !team.individualParticipantIds?.includes(player.participantId) ||
        !Array.isArray(player.collectionAssignments)
      )
        return { error: INVALID_VALUES };
      for (const assignment of player.collectionAssignments) {
        const collection = collections.get(assignment?.collectionId);
        const position = assignment?.collectionPosition;
        if (
          !assignment ||
          (tieFormat && !collection) ||
          !Number.isInteger(position) ||
          position < 1 ||
          (collection?.matchUpCount !== undefined && position > collection.matchUpCount)
        )
          return { error: INVALID_VALUES };
      }
    }
    const validation = validateLineUp({ lineUp, tieFormat });
    if (!validation.valid) return { error: INVALID_VALUES, info: validation.errors };
    const membership = checkTeamMembership({
      teamParticipantId: teamId,
      memberships,
      individualIds: lineUp.map((p) => p.participantId),
    });
    if (membership.error) return membership;
  }

  const pairRefusal = validateGeneratedPairs(participantsToAdd, participants);
  if (pairRefusal) return pairRefusal;

  const owned = cloneData(lineUps);
  if (participantsToAdd.length) {
    const result = addParticipants({ tournamentRecord, participants: cloneData(participantsToAdd) });
    if (result.error) return result;
  }
  if (drawDefinition) {
    const attributes = ['lineUps'];
    const before = attributesSnapshot(drawDefinition, attributes);
    setFirstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS, value: owned });
    announceDrawChange({ tournamentRecord, drawDefinition, attributes, before, event });
  }
  return { ...SUCCESS };
}

function validateGeneratedPairs(
  pairs: GeneratedPair[],
  participants: ReadonlyMap<string, Participant>,
): ResultType | undefined {
  const proposedIds = new Set<string>();
  for (const pair of pairs) {
    const members = pair?.individualParticipantIds;
    if (
      !pair?.participantId ||
      proposedIds.has(pair.participantId) ||
      pair.participantType !== PAIR ||
      pair.participantRole !== COMPETITOR ||
      !Array.isArray(members) ||
      members.length !== 2 ||
      !pairKey(members) ||
      members.some((id) => participants.get(id)?.participantType !== INDIVIDUAL)
    )
      return { error: INVALID_VALUES };
    proposedIds.add(pair.participantId);
    const existing = participants.get(pair.participantId);
    if (
      existing &&
      (existing.participantType !== PAIR || pairKey(existing.individualParticipantIds) !== pairKey(members))
    )
      return { error: INVALID_VALUES };
  }
  return undefined;
}
