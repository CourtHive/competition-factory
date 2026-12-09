import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { addEventEntries } from '@Mutate/entries/addEventEntries';
import { withDraftWrites } from '@Global/state/withDraftWrites';
import { coercedGender } from '@Helpers/coercedGender';
import { isCollectionGender } from '@Validators/isCollectionGender';
import { isGendered } from '@Validators/isGendered';
import { isOther } from '@Validators/isOther';
import { cloneData } from '@Tools/cloneState';
import { isMixed } from '@Validators/isMixed';
import { isAny } from '@Validators/isAny';
import { takeUUID, UUID } from '@Tools/UUID';
import type { UnmintedTieFormat } from '@Mutate/tieFormat/checkTieFormat';

// Constants
import type { CollectionDefinition, EntryStatusUnion, Event, TieFormat, Tournament } from '@Types/tournamentTypes';
import { ONE_OF, TIE_FORMAT, TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { DIRECT_ACCEPTANCE, UNGROUPED } from '@Constants/entryStatusConstants';
import { INVALID_GENDER, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { ANY, FEMALE, MALE, OTHER } from '@Constants/genderConstants';
import { DOUBLES_EVENT } from '@Constants/eventConstants';
import type { ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

type GenerateEventsFromTieFormatArgs = {
  entryStatus?: EntryStatusUnion; // default to DIRECT_ACCEPTANCE
  addEntriesFromTeams?: boolean; // add team participants as entryStage entries to appropriate gender events
  tournamentRecord: Tournament;
  tieFormat: TieFormat | UnmintedTieFormat; // collections without a collectionId are accepted
  uuids?: string[];
};

export function generateEventsFromTieFormat(
  params: GenerateEventsFromTieFormatArgs,
): ResultType & { events?: Event[] } {
  if (params && Object.hasOwn(params, 'addEvents')) {
    return { error: INVALID_VALUES, info: 'addEvents was retired; store the generated events with addGeneratedEvents' };
  }
  // a catalogue tie format carries no collectionIds, and validation requires them: mint the missing ones on a copy.
  // The events built here do not carry collectionIds, so these ids are never stored and draw on no caller pool
  const tieFormat = withCollectionIds(params?.tieFormat);
  const paramsCheck = checkRequiredParameters(tieFormat === params?.tieFormat ? params : { ...params, tieFormat }, [
    // a missing tieFormat is refused with INVALID_VALUES, as it was when a tieFormatName could stand in for one
    { [ONE_OF]: { [TIE_FORMAT]: true } },
    { [TOURNAMENT_RECORD]: true },
  ]);
  if (paramsCheck.error || !tieFormat) return paramsCheck;

  // an unrecognised collection gender is refused, never copied onto the generated event
  const unrecognised = tieFormat.collectionDefinitions?.find(({ gender }) => !isCollectionGender(gender));
  if (unrecognised) return { error: INVALID_GENDER, context: { gender: unrecognised.gender } };
  const uuids = params.uuids?.slice();

  const genderedParticipants = params.addEntriesFromTeams
    ? buildGenderedParticipants(params.tournamentRecord)
    : { [MALE]: [] as string[], [FEMALE]: [] as string[], [OTHER]: [] as string[], [ANY]: [] as string[] };

  const events: Event[] = [];
  for (const collectionDefinition of tieFormat.collectionDefinitions ?? []) {
    const id = takeUUID({ uuids });
    if (id.error) return { error: id.error };
    const event: Event = {
      matchUpFormat: collectionDefinition.matchUpFormat,
      eventName: collectionDefinition.collectionName,
      category: cloneData(collectionDefinition.category),
      gender: collectionDefinition.gender,
      eventType: collectionDefinition.matchUpType,
      eventId: id.uuid!,
    };

    if (params.addEntriesFromTeams) {
      // the event is a draft until addEvent attaches it, and attaching announces it, entries and all: what adding
      // entries to the draft announces is discarded with it
      const result = withDraftWrites(() =>
        addTeamEntriesToEvent({
          genderedParticipants,
          collectionDefinition,
          entryStatus: params.entryStatus,
          event,
        }),
      );
      if (result?.error) return result;
    }

    events.push(event);
  }

  return { ...SUCCESS, events };
}

function withCollectionIds(tieFormat?: TieFormat | UnmintedTieFormat) {
  const collectionDefinitions = tieFormat?.collectionDefinitions;
  if (!Array.isArray(collectionDefinitions) || collectionDefinitions.every((definition) => definition?.collectionId))
    return tieFormat;
  return {
    ...tieFormat,
    collectionDefinitions: collectionDefinitions.map((definition) =>
      definition && !definition.collectionId ? { ...definition, collectionId: UUID() } : definition,
    ),
  };
}

function buildGenderedParticipants(tournamentRecord: Tournament) {
  // every team member, whatever their sex, feeds an open (ANY or unclassified) event; a member of sex OTHER also
  // feeds an OTHER event, as one of sex MALE or FEMALE feeds that sex's event
  const genderedParticipants = {
    [MALE]: [] as string[],
    [FEMALE]: [] as string[],
    [OTHER]: [] as string[],
    [ANY]: [] as string[],
  };
  const teamParticipants = tournamentRecord.participants?.filter((p) => p.participantType === TEAM_PARTICIPANT);
  const individualParticipantIdSet = new Set(
    teamParticipants?.flatMap((teamParticipant) => teamParticipant.individualParticipantIds ?? []),
  );

  for (const participant of tournamentRecord.participants ?? []) {
    if (individualParticipantIdSet.has(participant.participantId)) {
      genderedParticipants[ANY].push(participant.participantId);
      const gender = participant.person?.sex;
      if (gender && isGendered(gender)) {
        const coerced = coercedGender(gender);
        if (coerced) genderedParticipants[coerced as typeof MALE | typeof FEMALE].push(participant.participantId);
      } else if (isOther(gender)) {
        genderedParticipants[OTHER].push(participant.participantId);
      }
    }
  }

  return genderedParticipants;
}

function addTeamEntriesToEvent({
  genderedParticipants,
  collectionDefinition,
  entryStatus,
  event,
}: {
  genderedParticipants: ReturnType<typeof buildGenderedParticipants> & Partial<Record<string, string[]>>;
  collectionDefinition: CollectionDefinition;
  entryStatus?: EntryStatusUnion;
  event: Event;
}) {
  const eventType = collectionDefinition.matchUpType;
  const eventGender = collectionDefinition.gender;
  const resolvedEntryStatus = eventType === DOUBLES_EVENT ? UNGROUPED : entryStatus || DIRECT_ACCEPTANCE;
  // a gendered event takes the members of that sex, a mixed event both, and an open event (ANY, or no gender)
  // every member, and an OTHER event the members of sex OTHER (genders were checked before any event was built)
  let participantIds: string[] = [];
  if (isMixed(eventGender)) {
    participantIds = [...genderedParticipants[MALE], ...genderedParticipants[FEMALE]];
  } else if (eventGender == null || isAny(eventGender)) {
    participantIds = genderedParticipants[ANY];
  } else if (isGendered(eventGender)) {
    participantIds = genderedParticipants[coercedGender(eventGender) as typeof MALE | typeof FEMALE];
  } else if (isOther(eventGender)) {
    participantIds = genderedParticipants[OTHER];
  }

  if (participantIds.length) {
    return addEventEntries({
      participantIds,
      entryStatus: resolvedEntryStatus,
      event,
    });
  }

  return undefined;
}
