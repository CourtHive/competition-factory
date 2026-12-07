import { getParticipants } from '@Query/participants/getParticipants';
import { getParticipantId } from '@Functions/global/extractors';
import { definedAttributes } from '@Tools/definedAttributes';
import { findParticipant } from '@Acquire/findParticipant';
import { addParticipants } from './addParticipants';
import { isObject } from '@Tools/objects';
import { UUID } from '@Tools/UUID';

// constants and types
import { COMPETITOR, participantRoles } from '@Constants/participantRoles';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { Participant, ParticipantRoleUnion, Person, Tournament } from '@Types/tournamentTypes';
import {
  DUPLICATE_VALUE,
  INVALID_PARTICIPANT_IDS,
  INVALID_PARTICIPANT_ROLE,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';

type AddPersonsResult = ResultType & { addedCount?: number; newPersonIds?: string[]; personId?: string };

// add persons to a tournamentRecord and create participants in the process
// include ability to specify a doubles partner by personId
type RequestedPerson = Partial<Person> & { [attribute: string]: unknown };
type PersonsArgs = {
  participantRole?: ParticipantRoleUnion;
  tournamentRecord: Tournament;
  persons: RequestedPerson[];
};
/**
 * Refused before anything is added: a new personId named twice would create two participants for one person, a
 * person paired with themselves would be a pair of one, and a person naming the same partner twice names one pair
 * twice. A pairing may still be described from both sides (each person naming the other): that is one pair.
 */
function validatePersons(persons: PersonsArgs['persons'], existingPersonIds: Set<string | undefined>) {
  const requestedPersonIds = new Set<string>();
  for (const person of persons) {
    const personId = person?.personId;
    if (!personId || existingPersonIds.has(personId)) continue;
    if (requestedPersonIds.has(personId)) return { error: DUPLICATE_VALUE, info: 'Duplicate personId', personId };
    requestedPersonIds.add(personId);
  }
  const namedPairings = new Set<string>();
  for (const person of persons) {
    const pairedPersons = person?.pairedPersons;
    if (!person?.personId || !Array.isArray(pairedPersons)) continue;
    for (const pairing of pairedPersons) {
      const partnerId: unknown = pairing?.personId;
      if (partnerId === person.personId)
        return {
          error: INVALID_PARTICIPANT_IDS,
          info: 'A person cannot be paired with themselves',
          personId: person.personId,
        };
      const pairingKey = JSON.stringify([person.personId, partnerId]);
      if (namedPairings.has(pairingKey))
        return { error: DUPLICATE_VALUE, info: 'Pairing named twice', personId: person.personId };
      namedPairings.add(pairingKey);
    }
  }
  return undefined;
}

export function addPersons({ participantRole = COMPETITOR, tournamentRecord, persons }: PersonsArgs): AddPersonsResult {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (!Array.isArray(persons)) return { error: INVALID_VALUES };
  // every element must be a person: a null or non-object element is refused before anything is added, not skipped
  const invalidIndex = persons.findIndex((person) => !isObject(person));
  if (invalidIndex >= 0)
    return { error: INVALID_VALUES, info: 'persons must be objects', context: { index: invalidIndex } };
  if (!Object.keys(participantRoles).includes(participantRole)) return { error: INVALID_PARTICIPANT_ROLE };

  const existingPersonIds = new Set(
    (tournamentRecord.participants ?? []).map(({ person }) => person?.personId).filter(Boolean),
  );

  const refusal = validatePersons(persons, existingPersonIds);
  if (refusal) return refusal;

  // copies, so a minted personId is never written onto the caller's person; pairing below reads the copies
  const requestedPersons = persons.map((person): RequestedPerson & { personId: string } => ({
    ...person,
    personId: person.personId ?? UUID(),
  }));

  // don't add a person if their personId is present in tournament.participants
  const personsToAdd = requestedPersons.filter((person) => !existingPersonIds.has(person.personId));
  // keep track of all incoming personIds for doubles creation
  const newPersonIds: string[] = personsToAdd.map((person) => person.personId);

  // remove top level attributes which are used for participant generation
  const excludeAttributes = (element: PersonsArgs['persons'][number], attributes: string[]) => {
    return Object.assign(
      {},
      ...Object.keys(element)
        .filter((key) => !attributes.includes(key))
        .map((key) => ({ [key]: element[key] })),
    );
  };

  const individualParticipants = personsToAdd.map((person) =>
    definedAttributes({
      extensions: person.participantExtensions,
      timeItems: person.participantTimeItems,
      participantType: INDIVIDUAL,
      participantRole,
      person: excludeAttributes(person, ['participantExtensions', 'participantTimeItems', 'pairedPersons']),
    }),
  );

  let addedPairParticipantsCount = 0;
  let addedIndividualParticipantsCount;

  let result = addParticipants({
    participants: individualParticipants,
    tournamentRecord,
  });
  if (result.error) return result;
  addedIndividualParticipantsCount = result.addedCount || 0;

  const pairParticipants: Participant[] = [];

  const tournamentParticipants =
    getParticipants({
      participantFilters: { participantTypes: [INDIVIDUAL] },
      tournamentRecord,
    })?.participants ?? [];

  if (participantRole === COMPETITOR) {
    requestedPersons
      .filter(({ pairedPersons }) => pairedPersons)
      .forEach(({ personId, pairedPersons }) => {
        Array.isArray(pairedPersons) &&
          pairedPersons.forEach((pairing) => {
            const individualParticipants = [personId, pairing.personId]
              .map((id) => findParticipant({ tournamentParticipants, personId: id }))
              .filter(Boolean);
            if (individualParticipants.length === 2) {
              const individualParticipantIds = individualParticipants.map(getParticipantId);
              pairParticipants.push(
                definedAttributes({
                  extensions: pairing.participantExtensions,
                  timeItems: pairing.timeItems,
                  participantRole: COMPETITOR,
                  individualParticipantIds,
                  participantType: PAIR,
                }),
              );
            }
          });
      });
  }

  if (pairParticipants.length) {
    result = addParticipants({
      participants: pairParticipants,
      tournamentRecord,
    });
    if (result.error) return result;
    addedPairParticipantsCount = result.addedCount || 0;
  }

  const addedCount = addedIndividualParticipantsCount + addedPairParticipantsCount;

  return { ...SUCCESS, addedCount, newPersonIds };
}
