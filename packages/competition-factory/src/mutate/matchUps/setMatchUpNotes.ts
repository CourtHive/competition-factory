import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { addNotes, removeNotes } from '@Mutate/base/addRemoveNotes';
import { decorateResult } from '@Functions/global/decorateResult';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';

// constants and types
import { INVALID_VALUES, MATCHUP_NOT_FOUND, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { DRAW_DEFINITION, MATCHUP_ID } from '@Constants/attributeConstants';
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import type { ResultType } from '@Types/factoryTypes';

type SetMatchUpNotesArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  /** the text to store in place of what is there; an empty string or null removes it */
  notes: string | null;
  matchUpId: string;
  drawId?: string;
  event?: Event;
};

/**
 * Write, replace or remove the notes of a matchUp, or of a line of a TEAM matchUp. Nothing else on the matchUp changes:
 * a result, a status and what they sent on in the draw stay as they are.
 */
export function setMatchUpNotes(params: SetMatchUpNotesArgs): ResultType {
  const stack = 'setMatchUpNotes';
  const paramsCheck = checkRequiredParameters(params, [{ [DRAW_DEFINITION]: true, [MATCHUP_ID]: true }]);
  if (paramsCheck.error) return decorateResult({ result: paramsCheck, stack });

  const { tournamentRecord, drawDefinition, matchUpId, event, notes } = params;
  // notes left out is not a request to remove them
  if (notes === undefined) return decorateResult({ result: { error: MISSING_VALUE }, context: { notes }, stack });
  if (notes !== null && typeof notes !== 'string')
    return decorateResult({ result: { error: INVALID_VALUES }, context: { notes }, stack });

  const { matchUp } = findDrawMatchUp({ drawDefinition: drawDefinition!, matchUpId, event });
  if (!matchUp) return decorateResult({ result: { error: MATCHUP_NOT_FOUND }, context: { matchUpId }, stack });

  const text = notes?.trim() ? notes : undefined;
  if (text === matchUp.notes) return { ...SUCCESS };

  const result = text ? addNotes({ element: matchUp, notes: text }) : removeNotes({ element: matchUp });
  if (result.error) return decorateResult({ result, stack });

  modifyMatchUpNotice({ tournamentId: tournamentRecord?.tournamentId, context: stack, drawDefinition, matchUp, event });
  return { ...SUCCESS };
}
