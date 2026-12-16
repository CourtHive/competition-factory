import { addParticipantGroupings } from '@Query/drawDefinition/avoidance/addParticipantGroupings';
import { idRecord, isIdRecord, plainRecord } from '@Tools/plainRecord';
import { addIndividualParticipants } from '@Query/participants/addIndividualParticipants';
import { membershipResources } from '@Query/participants/membershipResources';
import { addNationalityCode } from '@Query/participants/addNationalityCode';
import { latestPresenceState } from '@Acquire/presenceAttestations';
import { getScaleValues } from '@Query/participant/getScaleValues';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { isObject } from '@Tools/objects';

// constants and types
import { GROUP, PAIR, SIGNED_IN, TEAM } from '@Constants/participantConstants';
import { GroupInfo, ParticipantMap } from '@Types/factoryTypes';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import type { Participant, Tournament } from '@Types/tournamentTypes';

/**
 * A map keyed by ids that come from tournament records: nothing inherited, so an id of "__proto__" is an ordinary key
 * instead of a write through to Object.prototype (CodeQL #211, 2026-11-23). See tools/plainRecord.
 */
const idMap = (): Record<string, any> => idRecord();

const ID_MAPS = [
  'structureParticipation',
  'potentialMatchUps',
  'scheduleConflicts',
  'opponents',
  'pairIdMap',
  'matchUps',
  'events',
  'draws',
] as const;

/**
 * The map as callers receive it: plain objects throughout, every id kept as an own key (see plainRecord). It is handed
 * over in place, not copied, so it is the last step of a query: nothing may add ids to the map afterwards.
 */
export function plainParticipantMap(participantMap: ParticipantMap): ParticipantMap {
  for (const participantId of Object.keys(participantMap)) {
    const entry: Record<string, unknown> = participantMap[participantId];
    if (!entry || typeof entry !== 'object') continue;
    for (const key of ID_MAPS) {
      // only what is still an id map: later stages may have replaced one with an array
      const value = entry[key];
      if (isIdRecord(value)) entry[key] = isEmpty(value) ? {} : plainRecord(value);
    }
  }
  return plainRecord(participantMap);
}

// an empty map has no ids to keep: a fresh plain object is cheaper than changing the prototype of the old one
function isEmpty(map: object): boolean {
  for (const key in map) if (Object.hasOwn(map, key)) return false;
  return true;
}

const typeMap = {
  [GROUP]: 'groupParticipantIds',
  [PAIR]: 'pairParticipantIds',
  [TEAM]: 'teamParticipantIds',
} as const;
const membershipMap = {
  [GROUP]: 'groups',
  [TEAM]: 'teams',
} as const;

// build up an object with participantId keys which map to deepCopied participants
// and which include all relevant groupings for each individualParticipant

type GetParticpantsMapArgs = {
  withIndividualParticipants?: boolean | { [key: string]: any };
  tournamentRecord: Tournament;
  convertExtensions?: boolean;
  withSignInStatus?: boolean;
  withScaleValues?: boolean;
  withGroupings?: boolean;
  internalUse?: boolean;
  withISO2?: boolean;
  withIOC?: boolean;
};
export function getParticipantMap({
  withIndividualParticipants,
  convertExtensions,
  tournamentRecord,
  withSignInStatus,
  withScaleValues,
  withGroupings,
  internalUse,
  withISO2,
  withIOC,
}: GetParticpantsMapArgs): {
  missingParticipantIds: string[];
  participantMap: ParticipantMap;
  groupInfo?: GroupInfo;
} {
  const missingParticipantIds: string[] = [];
  const participantMap: ParticipantMap = idMap();

  // initialize all participants first, to preserve order
  for (const participant of tournamentRecord.participants ?? []) {
    const participantId = participant?.participantId;
    if (participantId) initializeParticipantId({ participantMap, participantId });
  }

  for (const participant of tournamentRecord.participants ?? []) {
    const participantCopy = makeDeepCopy(participant, convertExtensions, internalUse);

    const { participantId, individualParticipantIds, participantType } = participantCopy;

    if (!participantMap[participantId]) {
      missingParticipantIds.push(participantId);
      continue;
    }

    Object.assign(participantMap[participantId].participant, participantCopy);

    if (individualParticipantIds) {
      const result = processIndividualParticipantIds({
        individualParticipantIds,
        participantCopy,
        participantMap,
        participantType,
        participantId,
      });
      if (result.missingParticipantIds.length) {
        missingParticipantIds.push(...result.missingParticipantIds);
      }
    }

    if (withSignInStatus) {
      participantMap[participantId].participant.signedIn = signedIn(participantCopy);
    }

    if (withScaleValues) {
      const { ratings, rankings, seedings } = getScaleValues({ participant: participantCopy });
      participantMap[participantId].participant.seedings = seedings;
      participantMap[participantId].participant.rankings = rankings;
      participantMap[participantId].participant.ratings = ratings;
    }

    if (withIOC || withISO2)
      addNationalityCode({
        participant: participantMap[participantId].participant,
        withISO2,
        withIOC,
      });
  }

  if (withIndividualParticipants) {
    const template = isObject(withIndividualParticipants) ? withIndividualParticipants : undefined;
    addIndividualParticipants({ participantMap, template });
  }

  let groupInfo;
  if (withGroupings) {
    groupInfo = addParticipantGroupings({
      participants: Object.values(participantMap).map(({ participant }) => participant),
      participantsProfile: { convertExtensions },
      deepCopy: false,
    }).groupInfo;
  }

  return { missingParticipantIds, participantMap, groupInfo };
}

function signedIn(participant: Participant) {
  // The LATEST recorded state. Deliberately not "present today" — nothing signs anybody out at the end
  // of a day, so this reads SIGNED_IN all week for a Thursday volunteer. Use
  // `getParticipantSignedInOnDate` for the as-of-a-date question.
  return latestPresenceState(participant) === SIGNED_IN;
}

function processIndividualParticipantIds({
  individualParticipantIds,
  participantCopy,
  participantMap,
  participantType,
  participantId,
}: {
  individualParticipantIds: string[];
  participantCopy: Participant;
  participantMap: ParticipantMap;
  participantType?: Participant['participantType'];
  participantId: string;
}) {
  const missingParticipantIds: string[] = [];

  // only a PAIR, TEAM or GROUP has members: ids stored on any other participant make no membership
  const groupingKey = participantType && typeMap[participantType as keyof typeof typeMap];
  if (!groupingKey) return { missingParticipantIds };

  // a stored grouping that names an individual twice lists that individual's membership once
  for (const individualParticipantId of new Set(individualParticipantIds)) {
    const individualParticipant = participantMap[individualParticipantId]?.participant;
    if (!individualParticipant) {
      missingParticipantIds.push(individualParticipantId);
      continue;
    }
    individualParticipant[groupingKey].push(participantId);

    if ([TEAM, GROUP].includes(participantType!)) {
      const { participantRoleResponsibilities, participantOtherName, participantName, participantId, teamId } =
        participantCopy;
      const membership = membershipMap[participantType as keyof typeof membershipMap];
      individualParticipant[membership].push({
        participantRoleResponsibilities,
        participantOtherName,
        participantName,
        participantId,
        teamId,
        ...membershipResources(participantCopy),
      });
    }

    if (participantType === PAIR) {
      // a stored pair of one person has no partner to record
      const partnerParticipantId = individualParticipantIds.find((id) => id !== individualParticipantId);
      if (partnerParticipantId !== undefined) {
        participantMap[individualParticipantId].pairIdMap[participantId] = partnerParticipantId;
        participantMap[individualParticipantId].pairIdMap[partnerParticipantId] = participantId;
      }
    }
  }

  return { missingParticipantIds };
}

// Slots start as ID maps (potentialMatchUps stays one, keyed by matchUpId, until getParticipants returns its values).
// The stored participant is copied in on the second pass.
type ParticipantMapSlot = Omit<ParticipantMap[string], 'participant'> & {
  participant: Partial<ParticipantMap[string]['participant']>;
};

function initializeParticipantId({
  participantMap,
  participantId,
}: {
  participantMap: Record<string, ParticipantMapSlot>;
  participantId: string;
}) {
  // nothing to do if participantId is present
  if (participantMap[participantId]) return;

  const counters = {
    walkoverWins: 0,
    defaultWins: 0,
    walkovers: 0,
    defaults: 0,
    losses: 0,
    wins: 0,
  };

  participantMap[participantId] = {
    structureParticipation: idMap(),
    potentialMatchUps: idMap(),
    scheduleConflicts: idMap(),
    scheduleItems: [],
    participant: {
      groupParticipantIds: [],
      pairParticipantIds: [],
      teamParticipantIds: [],
      seedings: {},
      rankings: {},
      ratings: {},
      groups: [],
      teams: [],
    },
    statistics: {},
    opponents: idMap(),
    pairIdMap: idMap(),
    matchUps: idMap(),
    events: idMap(),
    draws: idMap(),
    counters: {
      [SINGLES]: { ...counters },
      [DOUBLES]: { ...counters },
      [TEAM]: { ...counters },
      ...counters,
    },
  };
}
