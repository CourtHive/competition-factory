import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { getEveryDrawFlight } from '@Query/event/getEveryDrawFlight';
import { decorateResult } from '@Functions/global/decorateResult';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { getParticipantId } from '@Functions/global/extractors';
import { intersection, unique } from '@Tools/arrays';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { ensureInt } from '@Tools/ensureInt';
import { UUID } from '@Tools/UUID';

// constants and types
import { EXISTING_FLIGHT, INVALID_VALUES, MISSING_EVENT, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { PARTICIPANT_IN_OTHER_FLIGHT } from '@Constants/flightConstants';
import { Entry, Event, Tournament } from '@Types/tournamentTypes';
import { FLIGHT_PROFILE } from '@Constants/extensionConstants';

type AddFlightArgs = {
  qualifyingPositions?: number;
  tournamentRecord?: Tournament;
  disableNotice?: boolean;
  drawEntries?: Entry[];
  // add the flight even when a participant is already in another flight (or draw); the overlap is then warned
  force?: boolean;
  drawName?: string;
  drawId: string;
  stage?: string;
  event: Event;
};
export function addFlight({
  qualifyingPositions,
  tournamentRecord,
  disableNotice,
  drawEntries = [], // [{ entryPosition, entryStatus, participantId }]
  drawName,
  drawId,
  event,
  force,
  stage,
}: AddFlightArgs) {
  const stack = 'addFlight';
  if (!event) return decorateResult({ result: { error: MISSING_EVENT }, stack });
  if (!drawName) return decorateResult({ result: { error: MISSING_VALUE }, stack });

  if (drawEntries?.length) {
    // check that all drawEntries are in event.entries
    const enteredParticipantIds = (event.entries ?? []).map(getParticipantId);
    const flightParticipantIds = drawEntries.map(getParticipantId);
    if (intersection(flightParticipantIds, enteredParticipantIds).length !== flightParticipantIds.length) {
      return decorateResult({ result: { error: INVALID_VALUES }, stack });
    }
  }

  const flightProfile = getFlightProfile({ event })?.flightProfile;

  // every draw is a flight: a participant already in one is refused, before anything is written, unless `force`
  const placedParticipantIds = new Set(
    getEveryDrawFlight({ event })
      .filter((flight) => flight.drawId !== drawId)
      .flatMap((flight) => (flight.drawEntries ?? []).map(getParticipantId)),
  );
  const overlapping = unique(drawEntries.map(getParticipantId).filter((id) => placedParticipantIds.has(id)));
  if (overlapping.length && !force) {
    return decorateResult({ result: { error: EXISTING_FLIGHT }, context: { participantIds: overlapping }, stack });
  }

  const flightNumbers =
    flightProfile?.flights
      ?.map(({ flightNumber }) => !Number.isNaN(Number(flightNumber)) && ensureInt(flightNumber))
      ?.filter((flightNumber): flightNumber is number => !!flightNumber) ?? [];

  const flightNumber = Math.max(0, ...flightNumbers) + 1;

  const flightDrawId = drawId || UUID();
  const flight: any = {
    drawId: flightDrawId,
    flightNumber,
    // the flight's own copy: later writes to its entries are not made to the caller's array
    drawEntries: makeDeepCopy(drawEntries, false, true),
    drawName,
  };

  if (stage) flight.stage = stage;
  if (qualifyingPositions) flight.qualifyingPositions = qualifyingPositions;

  const flightExists = (flightProfile?.flights ?? []).find(({ drawId }) => drawId === flight.drawId);
  if (flightExists) return decorateResult({ result: { error: EXISTING_FLIGHT }, stack });

  const flights = (flightProfile?.flights ?? []).concat(flight);

  const result = setFirstClassOrExtension({
    element: event,
    attribute: 'flightProfile',
    name: FLIGHT_PROFILE,
    value: { ...flightProfile, flights },
  });
  if (result.error) return result;

  if (!disableNotice) modifyEventNotice({ event, tournamentId: tournamentRecord?.tournamentId });

  if (overlapping.length) {
    return { ...result, warnings: [{ code: PARTICIPANT_IN_OTHER_FLIGHT, info: { participantIds: overlapping } }] };
  }
  return result;
}
