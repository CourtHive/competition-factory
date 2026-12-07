import { getAssignedParticipantIds } from '@Query/drawDefinition/getAssignedParticipantIds';
import { getDrawId, getParticipantId } from '@Functions/global/extractors';
import { resolveScaleValueNumber } from '@Query/scales/resolveScaleValue';
import { getParticipants } from '@Query/participants/getParticipants';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { definedAttributes } from '@Tools/definedAttributes';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { intersection } from '@Tools/arrays';
import { median } from '@Tools/math';

import type { ParticipantMap } from '@Types/factoryTypes';
import type { HydratedParticipant } from '@Types/hydrated';

// constants and types
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { STRUCTURE_SELECTED_STATUSES } from '@Constants/entryStatusConstants';
import { Event, Tournament, EventTypeUnion } from '@Types/tournamentTypes';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

export type RankingStat = {
  median: number;
  avg: number;
  max: number;
  min: number;
};

export type EventScaleValues = {
  [key: string]: {
    ratingsStats: { [key: string]: RankingStat };
    ratings: { [key: string]: number[] };
    ranking: { [key: string]: any };
    draws: {
      [key: string]: {
        ratingsStats: { [key: string]: RankingStat };
        ratings: { [key: string]: number[] };
        ranking: { [key: string]: any };
      };
    };
  };
};

type GetEventsArgs = {
  tournamentRecord: Tournament;
  withScaleValues?: boolean;
  scaleEventType?: EventTypeUnion;
  inContext?: boolean;
  eventIds?: string[];
  drawIds?: string[];
  /** added to each event returned */
  context?: { [key: string]: unknown };
};

type RatingBucket = { ratings: Record<string, number[]>; ranking: Record<string, unknown[]> };

function sumValues(values: number[]) {
  return values.reduce((total, value) => total + (Number.parseFloat as (value: string | number) => number)(value), 0);
}

function computeRatingsStats(ratings: Record<string, number[]>) {
  const stats: Record<string, RankingStat> = {};
  for (const scaleName of Object.keys(ratings)) {
    const scaleRating = ratings[scaleName];
    if (!scaleRating.length) continue;
    // A non-empty numeric scale has a median; its formatted value is a non-empty string.
    const med = median(scaleRating)?.toFixed(2);
    stats[scaleName] = {
      avg: Number.parseFloat((sumValues(scaleRating) / scaleRating.length).toFixed(2)),
      median: (med ? Number.parseFloat(med) : undefined) as number,
      max: Math.max(...scaleRating),
      min: Math.min(...scaleRating),
    };
  }
  return stats;
}

function accumulateRatings(
  participant: HydratedParticipant | undefined,
  eventType: Event['eventType'],
  target: RatingBucket,
) {
  if (participant?.ratings?.[eventType as EventTypeUnion]) {
    for (const rating of participant?.ratings?.[eventType as EventTypeUnion] ?? []) {
      const scaleName = rating.scaleName;
      if (!target.ratings[scaleName]) target.ratings[scaleName] = [];
      // a plain number (ELO 1544) or an accessor object ({ wtnRating: 12 }); a rating of 0 is a rating
      const value = resolveScaleValueNumber(rating.scaleValue, { scaleName });
      if (value !== undefined) target.ratings[scaleName].push(value);
    }
  }
  if (participant?.rankings?.[eventType as EventTypeUnion]) {
    for (const ranking of participant?.rankings?.[eventType as EventTypeUnion] ?? []) {
      const scaleName = ranking.scaleName;
      if (!target.ranking[scaleName]) target.ranking[scaleName] = [];
      // a ranking of 0 is a ranking; only an absent value is left out
      if (ranking.scaleValue != null) target.ranking[scaleName].push(ranking.scaleValue);
    }
  }
}

function processParticipantScales(
  participantIds: string[],
  participantMap: ParticipantMap | undefined,
  eventType: Event['eventType'],
  target: RatingBucket,
) {
  for (const participantId of participantIds.filter(Boolean)) {
    const participant = participantMap?.[participantId]?.participant;
    if (participant?.participantType === INDIVIDUAL) {
      accumulateRatings(participant, eventType, target);
    } else {
      for (const individualParticipantId of participant?.individualParticipantIds ?? []) {
        const individualParticipant = participantMap?.[individualParticipantId]?.participant;
        accumulateRatings(individualParticipant, eventType, target);
      }
    }
  }
}

function buildEventScaleValues({
  eventCopies,
  scaleEventType,
  tournamentRecord,
  drawIds,
}: {
  eventCopies: Event[];
  scaleEventType?: EventTypeUnion;
  tournamentRecord: Tournament;
  drawIds?: string[];
}) {
  const eventsMap: EventScaleValues = {};
  const participantMap = getParticipants({
    withScaleValues: true,
    tournamentRecord,
  }).participantMap;

  for (const event of eventCopies) {
    const eventType = scaleEventType ?? event.eventType;
    const eventId = event.eventId;

    if (!eventsMap[eventId])
      eventsMap[eventId] = {
        ratingsStats: {},
        ratings: {},
        ranking: {},
        draws: {},
      };

    const selectedEntries = (event.entries ?? []).filter(({ entryStatus }) =>
      (STRUCTURE_SELECTED_STATUSES as readonly (typeof entryStatus)[]).includes(entryStatus),
    );
    const participantIds = selectedEntries.map(getParticipantId);

    processParticipantScales(participantIds, participantMap, eventType, eventsMap[eventId]);

    eventsMap[eventId].ratingsStats = computeRatingsStats(eventsMap[eventId].ratings);

    const processedDrawIds: string[] = [];
    // with a draw selection only the selected draws are reported; each draw is reported once
    const ignoreDrawId = (drawId: string) =>
      (!!drawIds?.length && !drawIds.includes(drawId)) || processedDrawIds.includes(drawId);

    for (const drawDefinition of event.drawDefinitions ?? []) {
      const drawId: string = drawDefinition.drawId;
      if (ignoreDrawId(drawId)) continue;

      const assignedIds =
        getAssignedParticipantIds({
          drawDefinition,
        }).assignedParticipantIds ?? [];
      if (!eventsMap[eventId].draws[drawId])
        eventsMap[eventId].draws[drawId] = {
          ratingsStats: {},
          ratings: {},
          ranking: {},
        };
      processedDrawIds.push(drawId);
      processParticipantScales(assignedIds, participantMap, eventType, eventsMap[eventId].draws[drawId]);
    }

    // A flight whose draw is not generated yet has no bucket from the loop above: it gets its own, from the flight's
    // entries, so a planned flight reads like a generated one. Without it the ratings went to an undefined bucket.
    const flightProfile = getFlightProfile({ event }).flightProfile;
    for (const flight of flightProfile?.flights ?? []) {
      const drawId = flight.drawId;
      if (!drawId || ignoreDrawId(drawId)) continue;
      eventsMap[eventId].draws[drawId] ??= { ratingsStats: {}, ratings: {}, ranking: {} };
      processedDrawIds.push(drawId);
      const flightParticipantIds = (flight.drawEntries ?? []).map(getParticipantId);
      processParticipantScales(flightParticipantIds, participantMap, eventType, eventsMap[eventId].draws[drawId]);
    }

    for (const drawId of processedDrawIds) {
      eventsMap[eventId].draws[drawId].ratingsStats = computeRatingsStats(eventsMap[eventId].draws[drawId].ratings);
    }
  }

  return eventsMap;
}

export function getEvents({
  tournamentRecord,
  withScaleValues,
  scaleEventType,
  inContext, // hydrate with tournamentId
  eventIds, // only return events with these eventIds
  drawIds, // only return events with these drawIds, and only drawDefinitions with these drawIds
  context, // additional context to add to each event
}: GetEventsArgs): ResultType & {
  eventScaleValues?: EventScaleValues;
  events?: Event[];
} {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const { tournamentId } = tournamentRecord;
  const eventCopies = (tournamentRecord.events ?? [])
    .filter(({ eventId }) => !eventIds || (Array.isArray(eventIds) && eventIds.includes(eventId)))
    .map((event) => {
      const eventDrawIds = event.drawDefinitions?.map(getDrawId);
      if (drawIds?.length && !intersection(drawIds, eventDrawIds).length) return undefined;
      const eventCopy = makeDeepCopy(event);
      // a draw selection also narrows the event's drawDefinitions to the selected draws
      if (drawIds?.length && eventCopy.drawDefinitions)
        eventCopy.drawDefinitions = eventCopy.drawDefinitions.filter(({ drawId }) => drawIds.includes(drawId));
      if (inContext) Object.assign(eventCopy, { tournamentId });
      if (context) Object.assign(eventCopy, context);
      return eventCopy;
    })
    .filter(Boolean) as Event[];

  const eventsMap = withScaleValues
    ? buildEventScaleValues({ eventCopies, scaleEventType, tournamentRecord, drawIds })
    : {};

  return definedAttributes({
    eventScaleValues: eventsMap,
    events: eventCopies,
    ...SUCCESS,
  });
}
