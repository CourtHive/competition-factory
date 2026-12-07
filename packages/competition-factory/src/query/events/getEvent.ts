import { requireParams } from '@Helpers/parameters/requireParams';
import { definedAttributes } from '@Tools/definedAttributes';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { decorateResult } from '@Functions/global/decorateResult';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';
import { DRAW_DEFINITION_NOT_FOUND } from '@Constants/errorConditionConstants';
import { TOURNAMENT_RECORD, EVENT } from '@Constants/attributeConstants';

type GetEventArgs = {
  /** keys of the caller's own, copied onto the returned event */
  context?: Record<string, unknown>;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  drawId?: string;
  event: Event;
};

/** The event, and the draw when one was named, as copies; or the refusal. */
export type GetEventResult = ResultType & { event?: Event; drawDefinition?: DrawDefinition };

export function getEvent({ tournamentRecord, drawDefinition, context, drawId, event }: GetEventArgs): GetEventResult {
  const paramsCheck = requireParams({ tournamentRecord, event }, [TOURNAMENT_RECORD, EVENT]);
  if (paramsCheck.error) return paramsCheck;

  // a drawId that names neither a draw nor a planned flight of the event is reported, not answered with the event alone
  const missingDraw =
    drawId &&
    !drawDefinition &&
    !getFlightProfile({ event }).flightProfile?.flights?.some((flight) => flight.drawId === drawId);
  if (missingDraw) {
    return decorateResult({ result: { error: DRAW_DEFINITION_NOT_FOUND }, context: { drawId }, stack: 'getEvent' });
  }

  const eventCopy = makeDeepCopy(event);
  if (context) Object.assign(eventCopy, context);

  const drawDefinitionCopy =
    drawDefinition && eventCopy.drawDefinitions?.find(({ drawId }) => drawDefinition.drawId === drawId);

  return definedAttributes({
    drawDefinition: drawDefinitionCopy,
    event: eventCopy,
  });
}
