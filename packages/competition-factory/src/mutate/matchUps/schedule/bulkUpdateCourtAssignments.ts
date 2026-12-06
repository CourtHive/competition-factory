import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { assignMatchUpCourt } from './assignMatchUpCourt';
import { findCourt } from '@Query/venues/findCourt';
import { findEvent } from '@Acquire/findEvent';

// constants and types
import { ARRAY, INVALID, OF_TYPE, TOURNAMENT_RECORDS } from '@Constants/attributeConstants';
import type { DrawDefinition, Tournament } from '@Types/tournamentTypes';
import { TournamentRecords, ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  MATCHUP_NOT_FOUND,
  MISSING_DRAW_DEFINITION,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VALUE,
  UNABLE_TO_ASSIGN_COURT,
} from '@Constants/errorConditionConstants';

type BulkUpdateCourtAssignmentsParams = {
  tournamentRecords: TournamentRecords;
  courtAssignments: { tournamentId: string; drawId: string; matchUpId: string; courtId?: string }[];
  courtDayDate: string;
};

export function bulkUpdateCourtAssignments(params: BulkUpdateCourtAssignmentsParams): ResultType {
  const { courtDayDate } = params;
  const paramsCheck = checkRequiredParameters(params, [
    { courtAssignments: true, [OF_TYPE]: ARRAY, [INVALID]: MISSING_VALUE },
    { [TOURNAMENT_RECORDS]: true },
  ]);
  if (paramsCheck.error) return paramsCheck;

  // every assignment is resolved and checked before any court is written, so a refusal changes nothing
  const resolved: {
    tournamentRecord: Tournament;
    drawDefinition: DrawDefinition;
    matchUpId: string;
    courtId?: string;
  }[] = [];
  for (const { tournamentId, drawId, matchUpId, courtId } of params.courtAssignments) {
    const tournamentRecord = params[TOURNAMENT_RECORDS][tournamentId];
    if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD, context: { tournamentId } };
    const { drawDefinition } = findEvent({ tournamentRecord, drawId });
    if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION, context: { drawId } };
    if (!findDrawMatchUp({ drawDefinition, matchUpId }).matchUp)
      return { error: MATCHUP_NOT_FOUND, context: { matchUpId } };
    if (courtId && findCourt({ tournamentRecord, courtId }).error)
      return { error: UNABLE_TO_ASSIGN_COURT, context: { courtId } };
    resolved.push({ tournamentRecord, drawDefinition, matchUpId, courtId });
  }

  for (const { tournamentRecord, drawDefinition, matchUpId, courtId } of resolved) {
    const result = assignMatchUpCourt({ tournamentRecord, drawDefinition, courtDayDate, matchUpId, courtId });
    if (result.error) return { error: UNABLE_TO_ASSIGN_COURT, context: { matchUpId } };
  }

  return { ...SUCCESS };
}
