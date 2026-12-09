import { coercePersonSex, isUnrecognizedSex, UNRECOGNIZED_SEX_INFO } from '@Helpers/coercedSex';
import { retiredParticipantCheck } from '@Query/participants/individualMerge/aliases';
import { indexParticipant, ParticipantsIndex } from './participantsIndex';
import { normalizePersonNames } from '@Helpers/normalizedPersonName';
import { decorateResult } from '@Functions/global/decorateResult';
import { definedAttributes } from '@Tools/definedAttributes';
import { planPairParticipant } from './planPairParticipant';
import { normalizeGender } from '@Helpers/coercedGender';
import { addNotice } from '@Global/state/globalState';
import { collapseWhitespace } from '@Tools/strings';
import { planFieldWrite } from '@Mutate/planCommit';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { planTeamColors } from './teamColors';
import { UUID } from '@Tools/UUID';

// constants and types
import { GROUP, INDIVIDUAL, PAIR, participantTypes, TEAM } from '@Constants/participantConstants';
import { Participant, Person, Tournament } from '@Types/tournamentTypes';
import { ADD_PARTICIPANTS } from '@Constants/topicConstants';
import { TournamentRecords, ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  INVALID_PARTICIPANT_TYPE,
  MISSING_PARTICIPANT_ROLE,
  MISSING_PERSON_DETAILS,
  MISSING_TOURNAMENT_RECORD,
  PARTICIPANT_ID_EXISTS,
  MISSING_PARTICIPANT,
  INVALID_VALUES,
  PARTICIPANT_NOT_FOUND,
} from '@Constants/errorConditionConstants';

type AddParticipantType = {
  allowDuplicateParticipantIdPairs?: boolean;
  tournamentRecords?: TournamentRecords;
  tournamentRecord: Tournament;
  activeTournamentId?: string;
  returnParticipant?: boolean;
  disableNotice?: boolean;
  pairOverride?: boolean;
  tournamentId?: string;
  /** participantId may be missing: the method mints one. A person is stored as given, with or without a personId */
  participant: Omit<Participant, 'participantId' | 'person'> & {
    person?: Omit<Person, 'personId'> & { personId?: string };
    participantId?: string;
  };
  /** the record's participants indexed by a caller adding a batch (addParticipants); else the record is scanned */
  participantsIndex?: ParticipantsIndex;
};

function validateBaseParticipant(
  participant: AddParticipantType['participant'],
  participantId: string,
  tournamentRecord: Tournament,
  participantsIndex?: ParticipantsIndex,
) {
  if (!participant) return { error: MISSING_PARTICIPANT };
  const idExists = participantsIndex
    ? participantsIndex.ids.has(participantId)
    : tournamentRecord.participants?.some((c) => c.participantId === participantId);
  if (idExists) return { error: PARTICIPANT_ID_EXISTS };

  const { participantType, participantRole } = participant;
  if (!participantType || !Object.keys(participantTypes).includes(participantType))
    return { error: INVALID_PARTICIPANT_TYPE, participantType };

  if (!participantRole) return { error: MISSING_PARTICIPANT_ROLE };

  if (participantType !== INDIVIDUAL && participant.person)
    return { error: INVALID_VALUES, person: participant.person };

  if (participant.individualParticipantIds && !Array.isArray(participant.individualParticipantIds))
    return { error: INVALID_VALUES, individualParticipantIds: participant.individualParticipantIds };

  return undefined;
}

function validateTeamGroupParticipant({
  participant,
  tournamentIndividualParticipantIds,
}: {
  participant: AddParticipantType['participant'];
  tournamentIndividualParticipantIds: Set<string>;
}) {
  const stack = 'addParticipant';

  if (participant.individualParticipantIds?.length) {
    for (const individualParticipantId of participant.individualParticipantIds) {
      if (typeof individualParticipantId !== 'string') {
        return decorateResult({
          result: {
            participantId: individualParticipantId,
            error: INVALID_VALUES,
          },
          stack,
        });
      }
      if (!tournamentIndividualParticipantIds.has(individualParticipantId)) {
        return decorateResult({
          result: {
            participantId: individualParticipantId,
            error: PARTICIPANT_NOT_FOUND,
          },
          stack,
        });
      }
    }
  }

  return undefined;
}

/** the record's individual participantIds: the batch's index when there is one, else a scan */
function individualIdsOf(tournamentParticipants: Participant[], participantsIndex?: ParticipantsIndex): Set<string> {
  return (
    participantsIndex?.individualIds ??
    new Set(tournamentParticipants.filter((tp) => tp.participantType === INDIVIDUAL).map((tp) => tp.participantId))
  );
}

/** The participant added (when asked for), or the one already present; or the refusal. */
export type AddParticipantResult = ResultType & { participant?: Participant; existingParticipant?: boolean };

type ParticipantPlan = {
  result: AddParticipantResult;
  writes?: (() => void)[];
  notice?: Parameters<typeof addNotice>[0];
  committedResult?: () => AddParticipantResult;
};

export function addParticipant(params: AddParticipantType): AddParticipantResult {
  const plan = planAddParticipant(params);
  for (const write of plan.writes ?? []) write();
  if (plan.notice) addNotice(plan.notice);
  return plan.committedResult?.() ?? plan.result;
}

export function planAddParticipant(params: AddParticipantType): ParticipantPlan {
  const stack = 'addParticipant';

  const { participantsIndex, returnParticipant, disableNotice } = params;
  // the caller's participant is never written to: a copy takes the minted id and normalizations and is stored, and a
  // further copy is what returnParticipant reports
  const participant = params.participant && makeDeepCopy(params.participant, false, true);

  const tournamentRecord = params.tournamentId
    ? params.tournamentRecords?.[params.tournamentId]
    : (params.tournamentRecord ?? (params.activeTournamentId && params.tournamentRecords?.[params.activeTournamentId]));

  if (!tournamentRecord) return { result: { error: MISSING_TOURNAMENT_RECORD } };

  const colors = planTeamColors(participant?.teamColors, participant?.participantType);
  if (colors.error) return { result: colors };
  const suppliedId = participant?.participantId;
  const retired = participant && retiredParticipantCheck(tournamentRecord, suppliedId ? [suppliedId] : []);
  if (retired) return { result: decorateResult({ result: retired, stack }) };
  const participantId = suppliedId ?? (participant && UUID());
  const baseError = validateBaseParticipant(participant, participantId, tournamentRecord, participantsIndex);
  if (baseError) return { result: decorateResult({ result: baseError, stack }) };

  const writes: (() => void)[] = [];
  if (suppliedId == null) writes.push(planFieldWrite(participant, 'participantId', participantId));
  const list = tournamentRecord.participants;
  if (list == null) writes.push(planFieldWrite(tournamentRecord, 'participants', []));
  const name = participant.participantName && collapseWhitespace(participant.participantName);
  if (participant.participantName) writes.push(planFieldWrite(participant, 'participantName', name));

  const tournamentParticipants = tournamentRecord.participants ?? [];
  const early = planParticipantDetails({ params, tournamentParticipants, participant, name, writes });
  if (early) return early;

  if (colors.teamColors) writes.push(planFieldWrite(participant, 'teamColors', colors.teamColors));
  else
    writes.push(() => {
      delete participant.teamColors;
    });

  // A missing list is initialized in the original order.
  writes.push(() => {
    const target = list ?? tournamentRecord.participants!;
    target.push(participant as Participant);
    if (participantsIndex) indexParticipant(participantsIndex, participant as Participant, target.length - 1);
  });

  const result = { ...SUCCESS };
  const committedResult = () =>
    definedAttributes({
      participant: returnParticipant && makeDeepCopy(participant),
      ...SUCCESS,
    });
  const notice = disableNotice
    ? undefined
    : {
        payload: { tournamentId: tournamentRecord.tournamentId, participants: [participant] },
        topic: ADD_PARTICIPANTS,
      };
  return {
    writes,
    result,
    committedResult,
    notice,
  };
}

type IndividualPlanArgs = {
  participant: AddParticipantType['participant'];
  name?: string;
  writes: (() => void)[];
};

function planIndividual({ participant, name, writes }: IndividualPlanArgs) {
  const { person } = participant;
  if (isUnrecognizedSex(person?.sex)) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: UNRECOGNIZED_SEX_INFO,
      context: { sex: person!.sex },
      stack: 'addParticipant',
    });
  }
  const fields = {
    standardGivenName: person?.standardGivenName,
    standardFamilyName: person?.standardFamilyName,
  };
  normalizePersonNames(fields);
  const composed =
    fields.standardGivenName && fields.standardFamilyName && `${fields.standardGivenName} ${fields.standardFamilyName}`;
  const participantName = name || composed || participant.participantOtherName;
  if (!participantName) return { error: MISSING_PERSON_DETAILS };

  writes.push(() => {
    coercePersonSex(person);
    normalizePersonNames(person);
    if (!participant.participantName) {
      participant.participantName =
        person?.standardGivenName && person?.standardFamilyName
          ? `${person.standardGivenName} ${person.standardFamilyName}`
          : (participant.participantOtherName ?? '');
    }
  });
  return undefined;
}

function planParticipantDetails({
  params,
  tournamentParticipants,
  participant,
  name,
  writes,
}: Omit<IndividualPlanArgs, 'participant'> & {
  params: AddParticipantType;
  tournamentParticipants: Participant[];
  // a TEAM or GROUP may be given a gender, which the participant type does not declare
  participant: AddParticipantType['participant'] & { gender?: string };
}): ParticipantPlan | undefined {
  const { participantType, person } = participant;
  const { allowDuplicateParticipantIdPairs, participantsIndex, pairOverride, returnParticipant } = params;

  if (participantType === PAIR) {
    const pair = planPairParticipant({
      participant: { person, individualParticipantIds: participant.individualParticipantIds, participantName: name },
      tournamentParticipants,
      participantsIndex,
      pairOverride,
      allowDuplicateParticipantIdPairs,
    });
    if (pair && 'existing' in pair) {
      const existing = pair.existing;
      const result = { ...SUCCESS, existingParticipant: true, participant: existing };
      // as for a new participant, the existing pair is returned only when asked for
      return {
        writes,
        result,
        committedResult: () =>
          returnParticipant
            ? { ...result, participant: makeDeepCopy(existing) }
            : { ...SUCCESS, existingParticipant: true },
      };
    }
    if (pair && 'error' in pair) return { result: pair };
    if (pair && 'participantName' in pair)
      writes.push(planFieldWrite(participant, 'participantName', pair.participantName));
  } else if (participantType === INDIVIDUAL) {
    const refusal = planIndividual({ participant, name, writes });
    if (refusal) return { result: refusal };
  } else if (participantType && [TEAM, GROUP].includes(participantType)) {
    const teamError = validateTeamGroupParticipant({
      participant,
      tournamentIndividualParticipantIds: individualIdsOf(tournamentParticipants, participantsIndex),
    });
    if (teamError) return { result: teamError };
    if (participant.gender) writes.push(planFieldWrite(participant, 'gender', normalizeGender(participant.gender)));
    if (participant.individualParticipantIds == null)
      writes.push(planFieldWrite(participant, 'individualParticipantIds', []));
  } else {
    return { result: { error: INVALID_PARTICIPANT_TYPE } };
  }

  return undefined;
}
