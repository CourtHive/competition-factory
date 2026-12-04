import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { sideRemovalRefusal } from '@Query/matchUp/sideRemovalRefusal';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';

// constants and types
import { INVALID_DRAW_TYPE, INVALID_VALUES, MATCHUP_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DRAW_DEFINITION, MATCHUP_ID, TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';

type RemoveMatchUpSideParticipantArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  sideNumber?: number;
  matchUpId: string;
  event?: Event;
};

export function removeMatchUpSideParticipant(params: RemoveMatchUpSideParticipantArgs) {
  const paramsCheck = checkRequiredParameters(params, [
    { [TOURNAMENT_RECORD]: true, [DRAW_DEFINITION]: true, [MATCHUP_ID]: true },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const { drawDefinition, sideNumber, matchUpId, event } = params;

  // no sideNumber clears both sides; any sideNumber given must be 1 or 2 (0 is falsy, not "both sides")
  const sideGiven = sideNumber !== undefined && sideNumber !== null;
  if (sideGiven && ![1, 2].includes(sideNumber)) return { error: INVALID_VALUES, sideNumber };

  const { matchUp, structure } = findDrawMatchUp({
    drawDefinition,
    matchUpId,
    event,
  });

  if (!matchUp) return { error: MATCHUP_NOT_FOUND };
  if (!isAdHoc({ structure })) return { error: INVALID_DRAW_TYPE };
  const refusal = sideRemovalRefusal(matchUp, sideGiven ? sideNumber : undefined);
  if (refusal) return refusal;

  matchUp.sides?.forEach((side) => {
    if (!sideGiven || side.sideNumber === sideNumber) delete side.participantId;
  });

  modifyMatchUpNotice({
    tournamentId: params.tournamentRecord?.tournamentId,
    context: 'assignSideParticipant',
    drawDefinition,
    matchUp,
    event,
  });

  return { ...SUCCESS };
}
