import { isRotatingPartnerDraw, isRotatingPartnerEntrant } from '@Validators/rotatingPartnerDraw';
import { expectedParticipantType } from '@Query/event/participantTypeForEvent';
import { getParticipants } from '@Query/participants/getParticipants';
import { isUngrouped } from '@Query/entries/isUngrouped';
import { coercedGender } from '@Helpers/coercedGender';
import { isGendered } from '@Validators/isGendered';
import { isMixed } from '@Validators/isMixed';
import { isAny } from '@Validators/isAny';
import { unique } from '@Tools/arrays';

// constants, fixtures and types
import POLICY_MATCHUP_ACTIONS_DEFAULT from '@Fixtures/policies/POLICY_MATCHUP_ACTIONS_DEFAULT';
import { DrawDefinition, Entry, Event, Participant, Tournament } from '@Types/tournamentTypes';
import { DOUBLES_EVENT, HYBRID_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { ParticipantMap, PolicyDefinitions } from '@Types/factoryTypes';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { WITHDRAWN } from '@Constants/entryStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  INVALID_ENTRIES,
  INVALID_VALUES,
  MISSING_EVENT,
  MISSING_PARTICIPANTS,
} from '@Constants/errorConditionConstants';

type CheckValidEntriesArgs = {
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  participantMap?: ParticipantMap;
  tournamentRecord?: Tournament;
  participants?: Participant[];
  consideredEntries?: Entry[];
  enforceGender?: boolean;
  drawDefinition?: DrawDefinition;
  event: Event;
};
export function checkValidEntries({
  drawDefinition,
  consideredEntries,
  policyDefinitions,
  tournamentRecord,
  appliedPolicies,
  participantMap,
  enforceGender,
  participants,
  event,
}: CheckValidEntriesArgs) {
  if ((!participants || !participantMap) && tournamentRecord) {
    ({ participants, participantMap } = getParticipants({
      tournamentRecord,
    }));
  }

  if (!participants) return { error: MISSING_PARTICIPANTS };
  if (!Array.isArray(participants)) return { error: INVALID_VALUES };
  if (!event) return { error: MISSING_EVENT };

  const matchUpActionsPolicy =
    policyDefinitions?.[POLICY_TYPE_MATCHUP_ACTIONS] ??
    appliedPolicies?.[POLICY_TYPE_MATCHUP_ACTIONS] ??
    POLICY_MATCHUP_ACTIONS_DEFAULT[POLICY_TYPE_MATCHUP_ACTIONS];

  const genderEnforced = (enforceGender ?? matchUpActionsPolicy?.participants?.enforceGender) !== false;

  const { eventType, gender: eventGender } = event;
  const isDoubles = eventType === DOUBLES_EVENT;
  const participantType = expectedParticipantType(eventType);

  const rotatingDraw = isRotatingPartnerDraw(drawDefinition, event);
  const entries = consideredEntries ?? drawDefinition?.entries ?? event.entries ?? [];

  const known = new Map(participants.map((participant) => [participant.participantId, participant]));
  const invalidRotatingIds = entries
    .filter(() => rotatingDraw)
    .map((entry) => entry.participantId)
    .filter((id) => !isRotatingPartnerEntrant(known.get(id)));
  if (invalidRotatingIds.length) return { error: INVALID_ENTRIES, invalidParticipantIds: invalidRotatingIds };

  const entryStatusMap = Object.assign(
    {},
    ...entries.map((entry) => ({
      [entry.participantId]: entry.entryStatus,
    })),
  );

  const enteredParticipantIds = Object.keys(entryStatusMap);
  // an entry whose participant is not in the tournament cannot be valid
  const unknownParticipantIds = enteredParticipantIds.filter((id) => !known.has(id));
  if (unknownParticipantIds.length) return { error: INVALID_ENTRIES, invalidParticipantIds: unknownParticipantIds };

  const enteredParticipants = participants.filter((participant) =>
    enteredParticipantIds.includes(participant.participantId),
  );

  const invalidEntries = enteredParticipants.filter((participant) => {
    const rotatingEntrant = rotatingDraw;
    const mismatch = rotatingEntrant
      ? participant.participantType !== INDIVIDUAL
      : getMisMatch({ participant, participantType, eventType, entryStatusMap });
    const validGender = getValidGender({
      genderEnforced,
      participantMap,
      eventGender,
      participant,
      isDoubles,
      mismatch,
    });

    return mismatch || !validGender;
  });

  if (invalidEntries.length) {
    const invalidParticipantIds = invalidEntries.map((participant) => participant.participantId);
    return { error: INVALID_ENTRIES, invalidParticipantIds };
  }

  return { ...SUCCESS, valid: true };
}

function getMisMatch({
  participant,
  participantType,
  eventType,
  entryStatusMap,
}: {
  participant: Participant;
  participantType: string;
  eventType?: Event['eventType'];
  entryStatusMap: Record<string, Entry['entryStatus']>;
}) {
  // HYBRID events accept both INDIVIDUAL and PAIR participants
  if (
    eventType === HYBRID_EVENT &&
    ([INDIVIDUAL, PAIR] as readonly Participant['participantType'][]).includes(participant.participantType)
  )
    return false;

  const entryStatus = entryStatusMap[participant.participantId];
  const ungroupedParticipant =
    eventType &&
    [DOUBLES_EVENT, TEAM_EVENT].includes(eventType) &&
    participant.participantType === INDIVIDUAL &&
    (isUngrouped(entryStatus) || entryStatus === WITHDRAWN);
  return participant.participantType !== participantType && !ungroupedParticipant;
}

function getValidGender(params: {
  participant: Participant;
  participantMap?: ParticipantMap;
  eventGender?: Event['gender'];
  mismatch: boolean;
  isDoubles: boolean;
  genderEnforced: boolean;
}) {
  const { participant, participantMap, eventGender, mismatch, isDoubles, genderEnforced } = params;
  const pairGender: (string | undefined)[] =
    (!mismatch &&
      isDoubles &&
      unique(
        participant?.individualParticipantIds
          ?.map((id) => participantMap?.[id]?.participant?.person?.sex)
          .filter(Boolean) ?? [],
      )) ||
    [];

  const validPairGender =
    !eventGender ||
    !pairGender?.length ||
    isAny(eventGender) ||
    (isGendered(eventGender) && coercedGender(pairGender[0]) === coercedGender(eventGender)) ||
    (isMixed(eventGender) &&
      ((pairGender.length === 1 && participant.individualParticipantIds?.length === 1) || pairGender.length === 2));

  const personGender = participant?.person?.sex as unknown;

  const validPersonGender =
    !participant?.person ||
    !eventGender ||
    isMixed(eventGender) ||
    isAny(eventGender) ||
    (isGendered(eventGender) && coercedGender(personGender) === coercedGender(eventGender));

  return !genderEnforced || (validPairGender && validPersonGender);
}
