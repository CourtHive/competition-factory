import { requireParams } from '@Helpers/parameters/requireParams';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { updateDrawIdsOrder } from './updateDrawIdsOrder';

// constants
import { TOURNAMENT_RECORD, EVENT } from '@Constants/attributeConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import type { Flight, ResultType } from '@Types/factoryTypes';

// the declared request; the body reads the event's drawDefinitions unguarded, so it keeps its own untyped parameter
export function refreshEventDrawOrder(params: { tournamentRecord: Tournament; event: Event }): ResultType;
// eslint-disable-next-line no-redeclare -- overload implementation
export function refreshEventDrawOrder({ tournamentRecord, event }) {
  const paramsCheck = requireParams({ tournamentRecord, event }, [TOURNAMENT_RECORD, EVENT]);
  if (paramsCheck.error) return paramsCheck;

  const { flightProfile } = getFlightProfile({ event });
  // a flight is placed by its draw's display order, else its own, else its number (its level). A copy: sorting the
  // stored array reordered the flights in the profile itself
  const drawOrderOf = new Map<string, number | undefined>(
    (event.drawDefinitions ?? []).map(({ drawId, drawOrder }: Pick<DrawDefinition, 'drawId' | 'drawOrder'>) => [
      drawId,
      drawOrder,
    ]),
  );
  const placement = (flight: Flight) => drawOrderOf.get(flight.drawId) ?? flight.drawOrder ?? flight.flightNumber;
  const orderedFlightDrawIds = [...(flightProfile?.flights ?? [])]
    .sort((a, b) => byOrder(placement(a), placement(b)))
    .map((f) => f.drawId)
    .filter(Boolean);
  // one draw in two flights would take two display positions and leave a gap: the profile is refused
  if (new Set(orderedFlightDrawIds).size !== orderedFlightDrawIds.length) {
    return { error: INVALID_VALUES, info: 'A draw is listed in more than one flight' };
  }
  // a copy, so the stored draws keep their order; a draw without a drawOrder follows those that have one
  const orderedDrawIds =
    [...(event.drawDefinitions ?? [])]
      .sort((a, b) => byOrder(a.drawOrder, b.drawOrder))
      .map((d: DrawDefinition) => d.drawId)
      .filter(Boolean)
      .filter((drawId: string) => !orderedFlightDrawIds.includes(drawId)) ?? [];

  const orderedDrawIdsMap = Object.assign(
    {},
    ...[...orderedFlightDrawIds, ...orderedDrawIds].map((drawId, i) => ({ [drawId]: i + 1 })),
  );

  // updateDrawIdsOrder dispatches MODIFY_EVENT; thread tournamentRecord through
  // so the notice carries the tournamentId.
  return orderedDrawIdsMap ? updateDrawIdsOrder({ event, tournamentRecord, orderedDrawIdsMap }) : { ...SUCCESS };
}

// numeric order with absent values last; comparing undefined directly gives NaN, which leaves the sort unordered
function byOrder(a?: number, b?: number) {
  if (a === undefined || a === null) return b === undefined || b === null ? 0 : 1;
  if (b === undefined || b === null) return -1;
  return a - b;
}
