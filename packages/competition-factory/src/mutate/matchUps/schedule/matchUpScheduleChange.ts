import { allocateTeamMatchUpCourts } from '@Mutate/matchUps/schedule/allocateTeamMatchUpCourts';
import { allCompetitionMatchUps } from '@Query/matchUps/getAllCompetitionMatchUps';
import { assignMatchUpCourt } from '@Mutate/matchUps/schedule/assignMatchUpCourt';
import { decorateResult } from '@Functions/global/decorateResult';
import { findDrawDefinition } from '@Acquire/findDrawDefinition';
import { findCourt } from '@Query/venues/findCourt';

// constants
import type { AllocatedCourt, DrawDefinition, Tournament } from '@Types/tournamentTypes';
import type { ResultType, TournamentRecords } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';
import {
  COURT_NOT_FOUND,
  ErrorType,
  MATCHUP_NOT_FOUND,
  MISSING_DRAW_DEFINITION,
  MISSING_TOURNAMENT_RECORD,
  MISSING_TOURNAMENT_RECORDS,
  MISSING_VALUE,
  NO_MODIFICATIONS_APPLIED,
} from '@Constants/errorConditionConstants';

/** where a matchUp sits on the grid: its ids */
type GridMatchUpIds = { matchUpId?: string; drawId?: string; tournamentId?: string };

type MatchUpScheduleChangeArgs = {
  tournamentRecords: TournamentRecords;
  /** the matchUp moved */
  sourceMatchUpContextIds?: GridMatchUpIds;
  /** the matchUp it trades places with, if any */
  targetMatchUpContextIds?: GridMatchUpIds;
  sourceCourtId?: string;
  targetCourtId?: string;
  /** the date of the court day */
  courtDayDate?: string;
};

/** one side of the change, checked by `sideRefusal` before it is assigned */
type AssignMatchUpArgs = GridMatchUpIds & {
  tournamentRecords: TournamentRecords;
  matchUp?: HydratedMatchUp;
  sourceCourtId?: string;
  courtDayDate?: string;
  /** the court the matchUp moves to */
  courtId: string;
};

type AllocateCourtsArgs = Omit<AssignMatchUpArgs, 'matchUp' | 'matchUpId'> & {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  removePriorValues?: boolean;
  matchUp: HydratedMatchUp;
  matchUpId: string;
};

export function matchUpScheduleChange(params: MatchUpScheduleChangeArgs) {
  const stack = 'matchUpScheduleChange';
  const { tournamentRecords } = params;
  if (typeof tournamentRecords !== 'object' || !Object.keys(tournamentRecords).length)
    return { error: MISSING_TOURNAMENT_RECORDS };

  const { sourceMatchUpContextIds, targetMatchUpContextIds, sourceCourtId, targetCourtId, courtDayDate } = params ?? {};

  const {
    drawId: sourceDrawId,
    matchUpId: sourceMatchUpId,
    tournamentId: sourceTournamentId,
  } = sourceMatchUpContextIds ?? {};

  const {
    drawId: targetDrawId,
    matchUpId: targetMatchUpId,
    tournamentId: targetTournamentId,
  } = targetMatchUpContextIds ?? {};

  if (!sourceMatchUpId && !targetMatchUpId) return decorateResult({ result: { error: MISSING_VALUE }, stack });

  const { matchUps } = allCompetitionMatchUps({
    matchUpFilters: {
      matchUpIds: [sourceMatchUpId, targetMatchUpId].filter(Boolean) as string[],
      drawIds: [sourceDrawId, targetDrawId].filter(Boolean) as string[],
    },
    tournamentRecords: params.tournamentRecords,
  });

  const sourceMatchUp = matchUps?.find(({ matchUpId }) => matchUpId === sourceMatchUpId);
  const targetMatchUp = matchUps?.find(({ matchUpId }) => matchUpId === targetMatchUpId);

  // every matchUp named, its tournament and draw, and every court it receives are checked before the first write, so a
  // swap is never left half done
  const isSwap = !!(sourceCourtId && targetCourtId && sourceMatchUpId && targetMatchUpId);
  const sides = isSwap
    ? [
        {
          tournamentId: sourceTournamentId,
          drawId: sourceDrawId,
          matchUpId: sourceMatchUpId,
          matchUp: sourceMatchUp,
          courtId: targetCourtId,
        },
        {
          tournamentId: targetTournamentId,
          drawId: targetDrawId,
          matchUpId: targetMatchUpId,
          matchUp: targetMatchUp,
          courtId: sourceCourtId,
        },
      ]
    : [
        {
          tournamentId: sourceTournamentId,
          drawId: sourceDrawId,
          matchUpId: sourceMatchUpId,
          matchUp: sourceMatchUp,
          courtId: targetCourtId,
        },
      ];
  for (const side of sides) {
    if (!side.matchUpId) continue;
    const refusal = sideRefusal(side);
    if (refusal) return decorateResult({ result: refusal, stack });
  }

  let matchUpsModified = 0;

  if (targetCourtId && sourceMatchUpId && !targetMatchUpId) {
    const result = assignMatchUp({
      tournamentId: sourceTournamentId,
      matchUpId: sourceMatchUpId,
      courtId: targetCourtId,
      matchUp: sourceMatchUp,
      drawId: sourceDrawId,
      tournamentRecords,
      sourceCourtId,
      courtDayDate,
    });
    if (result?.success) matchUpsModified++;
    if (result.error) return decorateResult({ result, stack });
  } else if (sourceCourtId && targetCourtId && sourceMatchUpId && targetMatchUpId) {
    const sourceResult = assignMatchUp({
      tournamentId: sourceTournamentId,
      matchUpId: sourceMatchUpId,
      courtId: targetCourtId,
      matchUp: sourceMatchUp,
      drawId: sourceDrawId,
      tournamentRecords,
      sourceCourtId,
      courtDayDate,
    });
    if (sourceResult.success) matchUpsModified++;
    if (sourceResult.error) return decorateResult({ result: sourceResult, stack, info: 'source' });

    const targetResult = assignMatchUp({
      tournamentId: targetTournamentId,
      sourceCourtId: targetCourtId,
      matchUpId: targetMatchUpId,
      matchUp: targetMatchUp,
      courtId: sourceCourtId,
      drawId: targetDrawId,
      tournamentRecords,
      courtDayDate,
    });
    if (targetResult.success) matchUpsModified++;
    if (targetResult.error) return decorateResult({ result: targetResult, stack, info: 'target' });
  } else {
    return { error: MISSING_VALUE };
  }

  return matchUpsModified ? SUCCESS : decorateResult({ result: { error: NO_MODIFICATIONS_APPLIED }, stack });

  function sideRefusal({
    tournamentId,
    matchUpId,
    matchUp,
    courtId,
    drawId,
  }: GridMatchUpIds & { matchUp?: HydratedMatchUp; courtId?: string }): ResultType | undefined {
    if (!matchUp) return { error: MATCHUP_NOT_FOUND, context: { matchUpId } };
    const tournamentRecord = tournamentId ? tournamentRecords[tournamentId] : undefined;
    if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD, context: { tournamentId } };
    if (!drawId || !findDrawDefinition({ tournamentRecord, drawId }).drawDefinition)
      return { error: MISSING_DRAW_DEFINITION, context: { drawId } };
    if (courtId && findCourt({ tournamentRecords, tournamentRecord, courtId }).error)
      return { error: COURT_NOT_FOUND, context: { courtId } };
    return undefined;
  }

  function assignMatchUp(params: AssignMatchUpArgs): { error?: ErrorType; success?: boolean } {
    const { tournamentRecords, tournamentId, matchUp, drawId, matchUpId } = params;

    const tournamentRecord = tournamentId ? tournamentRecords[tournamentId] : undefined;
    const drawDefinition =
      tournamentRecord && drawId ? findDrawDefinition({ tournamentRecord, drawId }).drawDefinition : undefined;
    // unreachable: sideRefusal has refused a side whose matchUp, tournament record or draw is not found
    if (!matchUp || !matchUpId || !tournamentRecord || !drawDefinition) return { error: MISSING_VALUE };

    if (matchUp.matchUpType === TEAM) {
      return allocateCourts({ ...params, matchUp, matchUpId, tournamentRecord, drawDefinition });
    } else {
      return assignMatchUpCourt({
        ...params,
        tournamentRecord,
        drawDefinition,
        matchUpId,
      });
    }
  }

  function allocateCourts({
    removePriorValues,
    tournamentRecords,
    tournamentRecord,
    drawDefinition,
    sourceCourtId,
    courtDayDate,
    matchUpId,
    matchUp,
    courtId,
  }: AllocateCourtsArgs) {
    const courtIds = [courtId].concat(
      // a team match with no courts allocated yet has none to keep
      (matchUp.schedule?.allocatedCourts ?? [])
        .map(({ courtId }: AllocatedCourt) => courtId)
        .filter((courtId: string) => courtId !== sourceCourtId),
    );
    return allocateTeamMatchUpCourts({
      removePriorValues,
      tournamentRecords,
      tournamentRecord,
      drawDefinition,
      courtDayDate,
      matchUpId,
      courtIds,
    });
  }
}
