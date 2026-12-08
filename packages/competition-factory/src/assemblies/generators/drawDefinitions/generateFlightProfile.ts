import { chunkArray, chunkByNth, generateRange, shuffleArray } from '@Tools/arrays';
import { resolveScaleValueNumber } from '@Query/scales/resolveScaleValue';
import { getEveryDrawFlight } from '@Query/event/getEveryDrawFlight';
import { decorateResult } from '@Functions/global/decorateResult';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { getScaledEntries } from '@Query/event/getScaledEntries';
import { getParticipantId } from '@Functions/global/extractors';
import { getDevContext } from '@Global/state/globalState';
import { cloneData } from '@Tools/cloneState';
import { ensureInt } from '@Tools/ensureInt';
import { UUID } from '@Tools/UUID';

// constants and types
import {
  EXISTING_FLIGHT,
  INVALID_PARTICIPANT_IDS,
  INVALID_VALUES,
  ErrorType,
  MISSING_EVENT,
} from '@Constants/errorConditionConstants';
import { Flight, FlightProfile, ScaleAttributes, ScaleSortMethod, ScaledEntry } from '@Types/factoryTypes';
import { ENTRIES_SCOPE_UNFLIGHTED, SPLIT_SHUTTLE, SPLIT_WATERFALL } from '@Constants/flightConstants';
import { Entry, Event, StageTypeUnion, Tournament } from '@Types/tournamentTypes';
import { DIRECT_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';

type GenerateFlightProfileArgs = {
  // which entries are split: ENTRIES_SCOPE_ALL (default) or ENTRIES_SCOPE_UNFLIGHTED (only entries in no flight or draw)
  entriesScope?: string;
  participantIds?: string[]; // only these participants' entries
  excludeParticipantIds?: string[];
  // add the new flights after the event's existing flights, leaving them (and their draws) untouched; refused with
  // EXISTING_FLIGHT if a split participant is already in a flight or a draw
  appendFlights?: boolean;
  // split only entries rated within the band (inclusive), on `scaleAttributes`; unrated entries are left out
  scaleRange?: { min?: number; max?: number };
  scaleAttributes: ScaleAttributes;
  tournamentRecord: Tournament;
  sortDescending?: boolean;
  random?: () => number;
  drawNameRoot?: string;
  scaleSortMethod?: ScaleSortMethod;
  stage?: StageTypeUnion;
  drawNames?: string[];
  scaledEntries?: ScaledEntry[];
  flightsCount: number;
  splitMethod: string; // anything that is not SPLIT_SHUTTLE or SPLIT_WATERFALL results in SPLIT_LEVEL
  uuids?: string[];
  event: Event;
};

export function generateFlightProfile(params: GenerateFlightProfileArgs): {
  flightProfile?: FlightProfile;
  newFlights?: Flight[];
  info?: unknown;
  splitEntries?: (Entry | ScaledEntry)[][];
  success?: boolean;
  error?: ErrorType;
} {
  const {
    drawNameRoot = 'Flight',
    excludeParticipantIds,
    participantIds,
    appendFlights,
    entriesScope,
    scaleRange,
    tournamentRecord,
    scaleAttributes,
    scaleSortMethod,
    sortDescending,
    drawNames = [],
    flightsCount,
    splitMethod,
    uuids = [],
    random,
    event,
    stage,
  } = params;
  const stack = 'generateFlightProfile';
  for (const option of ['attachFlightProfile', 'deleteExisting']) {
    if (Object.hasOwn(params, option))
      return { error: INVALID_VALUES, info: `${option} moved to the attachFlightProfile mutation` };
  }
  const uuidPool = uuids.slice();
  if (!event) return { error: MISSING_EVENT };
  const eventEntries = cloneData(event.entries ?? []);

  const { flightProfile } = getFlightProfile({ event });
  // every draw is a flight: a participant in any flight, or in any draw, is placed
  const existingFlights =
    appendFlights || entriesScope === ENTRIES_SCOPE_UNFLIGHTED ? getEveryDrawFlight({ event }) : [];
  const placedParticipantIds = new Set(
    existingFlights.flatMap(({ drawEntries }) => (drawEntries ?? []).map(getParticipantId)),
  );
  const inScope = (participantId: string) =>
    (entriesScope !== ENTRIES_SCOPE_UNFLIGHTED || !placedParticipantIds.has(participantId)) &&
    (!participantIds || participantIds.includes(participantId)) &&
    !excludeParticipantIds?.includes(participantId);
  const scopedEntries = eventEntries.filter(({ participantId }) => inScope(participantId));

  // `scaledEntries` orders the split; the scope narrows it
  const scaledEntries = (
    params.scaledEntries ??
    (getScaledEntries({
      entries: scopedEntries,
      tournamentRecord,
      scaleAttributes,
      scaleSortMethod,
      sortDescending,
      event,
      stage,
    }).scaledEntries as ScaledEntry[])
  )
    .filter(({ participantId }: { participantId: string }) => inScope(participantId))
    .filter((entry: { scaleValue?: unknown }) => !scaleRange || inScaleRange({ entry, scaleRange, scaleAttributes }));

  // a scaled participant must have an entry in the event; a stale one is refused rather than flighted as nothing
  const eventEntryParticipantIds = new Set(eventEntries.map(getParticipantId));
  const unentered = scaledEntries
    .map(getParticipantId)
    .filter((participantId: string) => !eventEntryParticipantIds.has(participantId));
  if (unentered.length) {
    return decorateResult({
      result: { error: INVALID_PARTICIPANT_IDS },
      context: { participantIds: unentered },
      stack,
    });
  }

  const scaledEntryParticipantIds = new Set(scaledEntries.map(getParticipantId));
  // a rating band leaves unrated entries out
  const unscaledEntries = shuffleArray(
    (scaleRange ? [] : scopedEntries)
      .filter(({ participantId }) => !scaledEntryParticipantIds.has(participantId))
      .filter(
        (entry: Entry) =>
          (!stage || !entry.entryStage || entry.entryStage === stage) &&
          (!entry.entryStatus || // absence of entryStatus is equivalent to DIRECT_ACCEPTANCE
            DIRECT_ENTRY_STATUSES.includes(entry.entryStatus)),
      ),
    random,
  );

  const flightEntries = scaledEntries.concat(...unscaledEntries);
  const entriesCount = flightEntries.length;

  if (
    appendFlights &&
    flightEntries.some(({ participantId }: { participantId: string }) => placedParticipantIds.has(participantId))
  ) {
    const placed = flightEntries
      .map(getParticipantId)
      .filter((participantId: string) => placedParticipantIds.has(participantId));
    return decorateResult({ result: { error: EXISTING_FLIGHT }, context: { participantIds: placed }, stack });
  }
  // appended flights are numbered after every existing flight (each draw counted as one)
  const flightNumberOffset = appendFlights
    ? Math.max(0, ...existingFlights.map(({ flightNumber }) => ensureInt(flightNumber) || 0))
    : 0;

  // default is SPLIT_LEVEL_BASED - Evenly chunk sorted entries. Chunks are filled in order, so six entrants across four
  // flights are 2, 2, 2 and 0: balancing would leave a flight of one entrant, which cannot be played.
  const chunkSize = Math.ceil(entriesCount / flightsCount);
  let splitEntries = chunkArray(flightEntries, chunkSize);

  if (splitMethod === SPLIT_WATERFALL) {
    // e.g. 1,2,3,4,1,2,3,4,1,2,3,4,1,2,3,4
    splitEntries = chunkByNth(flightEntries, flightsCount);
  } else if (splitMethod === SPLIT_SHUTTLE) {
    // e.g. 1,2,3,4,4,3,2,1,1,2,3,4,4,3,2,1
    splitEntries = chunkByNth(flightEntries, flightsCount, true);
  }

  // A flight's entries, ordered by scale value. No `seedNumber` is written onto them: they are the event's own entry
  // objects, `Entry` has no such field (the CODES schema refuses it), nothing reads it, and seeding is the draw's
  // `seedAssignments`.
  function getDrawEntries(entriesChunk?: { participantId: string; scaleValue?: unknown }[]) {
    return (entriesChunk ?? [])
      .map(({ participantId, scaleValue }: { participantId: string; scaleValue?: unknown }) => {
        // every split participant has an event entry (a stale scaled participant is refused above)
        const entry = eventEntries.find((entry: Entry) => entry.participantId === participantId);
        // the current rating replaces whatever the entry held, 0 included; the entry field is numeric, so a structured
        // scale value (WTN carries a rating and a confidence) is resolved to its number
        const value = resolveScaleValueNumber(scaleValue, {
          accessor: scaleAttributes?.accessor,
          scaleName: scaleAttributes?.scaleName,
        });
        if (entry && value !== undefined) entry.scaleValue = value;
        return entry!;
      })
      .sort(byScaleValue);
  }

  const flights = generateRange(0, flightsCount).map((index) => {
    const flightNumber = flightNumberOffset + index + 1;
    return {
      flightNumber,
      drawId: uuidPool.pop() ?? UUID(undefined, random),
      drawEntries: getDrawEntries(splitEntries[index]),
      drawName: (drawNames?.length && drawNames[index]) || `${drawNameRoot} ${flightNumber}`,
    };
  });

  const updatedFlightProfile = {
    scaleAttributes,
    splitMethod,
    flights,
  };

  const profile = appendFlights
    ? { ...flightProfile, flights: [...existingFlights, ...flights] }
    : updatedFlightProfile;
  return {
    ...SUCCESS,
    flightProfile: cloneData(profile),
    ...(appendFlights && { newFlights: flights }),
    ...(getDevContext() && { splitEntries: cloneData(splitEntries) }),
  };
}

// ascending by rating (0 is a rating); unrated entries follow every rated one, and the stable sort keeps ties, the
// unrated included, in their input order
function byScaleValue(a: Entry, b: Entry): number {
  const aValue = resolveScaleValueNumber(a.scaleValue);
  const bValue = resolveScaleValueNumber(b.scaleValue);
  if (aValue === undefined || bValue === undefined) {
    return (aValue === undefined ? 1 : 0) - (bValue === undefined ? 1 : 0);
  }
  return aValue - bValue;
}

type InScaleRangeArgs = {
  scaleRange: { min?: number; max?: number };
  scaleAttributes?: ScaleAttributes;
  entry: { scaleValue?: unknown };
};
function inScaleRange({ entry, scaleRange, scaleAttributes }: InScaleRangeArgs): boolean {
  const value = resolveScaleValueNumber(entry?.scaleValue, {
    accessor: scaleAttributes?.accessor,
    scaleName: scaleAttributes?.scaleName,
  });
  if (value === undefined) return false;
  const { min, max } = scaleRange;
  return (min === undefined || value >= min) && (max === undefined || value <= max);
}
