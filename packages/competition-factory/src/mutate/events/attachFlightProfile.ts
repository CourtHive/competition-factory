import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { getEveryDrawFlight } from '@Query/event/getEveryDrawFlight';
import { withDraftWrites } from '@Global/state/withDraftWrites';
import { addFlight } from './addFlight';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { decorateResult } from '@Functions/global/decorateResult';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { cloneData } from '@Tools/cloneState';

// constants
import { FLIGHT_PROFILE } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  EXISTING_DRAW_DEFINITIONS,
  EXISTING_PROFILE,
  INVALID_VALUES,
  MISSING_EVENT,
  MISSING_VALUE,
} from '@Constants/errorConditionConstants';
import type { Event, Tournament } from '@Types/tournamentTypes';
import type { Flight, FlightProfile, ResultType } from '@Types/factoryTypes';

export function attachFlightProfile({
  deleteExisting,
  tournamentRecord,
  disableNotice,
  event,
  flightProfile,
}: {
  deleteExisting?: boolean | null; // null is handled as false
  tournamentRecord?: Tournament;
  disableNotice?: boolean;
  event?: Event;
  flightProfile?: FlightProfile;
}) {
  const stack = 'attachFlightProfile';
  if (!flightProfile) return decorateResult({ result: { error: MISSING_VALUE }, stack });
  if (!event) return decorateResult({ result: { error: MISSING_EVENT }, stack });

  const { flightProfile: existingFlightProfile } = getFlightProfile({ event });
  if (existingFlightProfile && !deleteExisting) return decorateResult({ result: { error: EXISTING_PROFILE }, stack });

  if (event.drawDefinitions?.length)
    return decorateResult({
      result: { error: EXISTING_DRAW_DEFINITIONS },
      stack,
    });

  setFirstClassOrExtension({
    element: event,
    attribute: 'flightProfile',
    name: FLIGHT_PROFILE,
    value: cloneData(flightProfile),
  });

  if (!disableNotice) modifyEventNotice({ event, tournamentId: tournamentRecord?.tournamentId });

  return {
    flightProfile: cloneData(flightProfile),
    ...SUCCESS,
  };
}

/** Append a generated batch to the flights still present when the caller stores it. */
export function appendGeneratedFlights({
  tournamentRecord,
  event,
  flights,
}: {
  tournamentRecord?: Tournament;
  event: Event;
  flights: Flight[];
}): ResultType & { flightProfile?: FlightProfile } {
  if (!event) return { error: MISSING_EVENT };
  if (!Array.isArray(flights)) return { error: INVALID_VALUES };
  const profile = getFlightProfile({ event }).flightProfile;
  const draft = {
    ...event,
    extensions: event.extensions?.slice(),
    flightProfile: { ...profile, flights: getEveryDrawFlight({ event }) },
  };
  const prepared = withDraftWrites(() => {
    for (const flight of flights) {
      if (!flight?.drawId || !Array.isArray(flight.drawEntries)) return { error: INVALID_VALUES };
      const { drawName, drawId, stage, qualifyingPositions, drawEntries } = flight;
      const result = addFlight({
        drawName,
        drawId,
        stage,
        qualifyingPositions,
        drawEntries: cloneData(drawEntries),
        event: draft,
        disableNotice: true,
      });
      if (result.error) return result;
      if (draft.flightProfile.flights.at(-1)?.flightNumber !== flight.flightNumber) {
        return { error: INVALID_VALUES, info: 'flight numbering changed since generation' };
      }
    }
    return { ...SUCCESS };
  });
  if ('error' in prepared && prepared.error) return prepared;
  if (flights.length) {
    setFirstClassOrExtension({
      element: event,
      attribute: 'flightProfile',
      name: FLIGHT_PROFILE,
      value: draft.flightProfile,
    });
    modifyEventNotice({ event, tournamentId: tournamentRecord?.tournamentId });
  }
  return { ...SUCCESS, flightProfile: cloneData(draft.flightProfile) };
}
