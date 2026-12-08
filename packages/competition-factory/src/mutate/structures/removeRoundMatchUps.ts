import { deleteMatchUpsNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { decorateResult } from '@Functions/global/decorateResult';
import { requireParams } from '@Helpers/parameters/requireParams';
import { getMatchUpId } from '@Functions/global/extractors';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { findStructure } from '@Acquire/findStructure';
import { numericSort } from '@Tools/sorting';

// constants and types
import { INVALID_STRUCTURE, MISSING_VALUE, NOT_IMPLEMENTED } from '@Constants/errorConditionConstants';
import type { DrawDefinition, Tournament, ItemStructure, MatchUp, Event } from '@Types/tournamentTypes';
import { TOURNAMENT_RECORD, DRAW_DEFINITION } from '@Constants/attributeConstants';
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type RemoveRoundMatchUpsArgs = {
  removeCompletedMatchUps?: boolean;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  structureId: string;
  roundNumber: number;
  event: Event;
};
export function removeRoundMatchUps({
  removeCompletedMatchUps,
  tournamentRecord,
  drawDefinition,
  structureId,
  roundNumber,
  event,
}: RemoveRoundMatchUpsArgs): ResultType & {
  deletedMatchUpsCount?: number;
  roundRemoved?: boolean;
} {
  const paramsCheck = requireParams({ tournamentRecord, drawDefinition }, [TOURNAMENT_RECORD, DRAW_DEFINITION]);
  if (paramsCheck.error) return paramsCheck;
  if (!roundNumber)
    return decorateResult({
      result: { error: MISSING_VALUE },
      info: 'roundNumber required',
    });

  const structureResult = findStructure({ drawDefinition, structureId });
  if (structureResult.error) return structureResult;

  const structure = structureResult.structure;
  // cannot be a round robin structure
  if (structuresOf(structure)) return { error: INVALID_STRUCTURE };

  // a stored item structure can omit its match list: it has no rounds, and is probed as an empty list
  const storedMatchUps = (structure as { matchUps?: MatchUp[] } | undefined)?.matchUps ?? [];
  const isAdHocStructure = isAdHoc({ structure: structure && { ...structure, matchUps: storedMatchUps } });

  if (isAdHocStructure) {
    return removeAdHocRound({
      tournamentId: tournamentRecord.tournamentId,
      removeCompletedMatchUps,
      eventId: event.eventId,
      drawDefinition,
      roundNumber,
      // a container (round robin) was refused above
      structure: structure as ItemStructure | undefined,
      event,
    });
  }

  // an elimination structure's rounds are its shape: removing one is not a matchUp deletion but a
  // structural change (see pruneDrawDefinition); until that exists the caller must hear "no", not "done"
  pushGlobalLog({ method: 'removeRoundMatchUps', notImplemented: true });
  return decorateResult({
    result: { error: NOT_IMPLEMENTED },
    info: 'removeRoundMatchUps supports AD_HOC structures only',
    context: { structureId, roundNumber },
  });
}

type RemoveAdHocRoundArgs = {
  removeCompletedMatchUps?: boolean;
  drawDefinition: DrawDefinition;
  structure?: ItemStructure;
  tournamentId: string;
  roundNumber: number;
  eventId: string;
  event: Event;
};

function removeAdHocRound({
  removeCompletedMatchUps,
  drawDefinition,
  tournamentId,
  roundNumber,
  structure,
  eventId,
  event,
}: RemoveAdHocRoundArgs): ResultType & { deletedMatchUpsCount?: number; roundRemoved?: boolean } {
  const matchUps = structure?.matchUps ?? [];
  const deletedTieMatchUpIds: string[] = [];
  const deletedMatchUpIds: string[] = [];
  let roundRemoved = false;

  const roundNumbers: number[] = matchUps
    .reduce((nums: number[], matchUp: MatchUp) => {
      const roundNumber = matchUp?.roundNumber;
      if (!roundNumber) return nums;
      return nums.includes(roundNumber) ? nums : nums.concat(roundNumber);
    }, [])
    .sort(numericSort);
  // a round number is found only among a structure's own matchUps
  if (structure && roundNumbers.includes(roundNumber)) {
    const updatedMatchUps = matchUps.filter((matchUp: MatchUp) => {
      const target =
        matchUp.roundNumber === roundNumber &&
        (!(completedMatchUpStatuses as readonly MatchUp['matchUpStatus'][]).includes(matchUp.matchUpStatus) ||
          removeCompletedMatchUps);
      if (target) {
        deletedMatchUpIds.push(matchUp.matchUpId);
        if (matchUp.tieMatchUps) {
          deletedTieMatchUpIds.push(...matchUp.tieMatchUps.map(getMatchUpId));
        }
      }

      return !target;
    });

    if (deletedMatchUpIds.length) {
      deleteMatchUpsNotice({
        matchUpIds: [...deletedTieMatchUpIds, ...deletedMatchUpIds],
        drawDefinition,
        tournamentId,
        eventId,
      });

      const stillContainsRoundNumber = updatedMatchUps.some((matchUp: MatchUp) => matchUp.roundNumber === roundNumber);

      if (!stillContainsRoundNumber) {
        updatedMatchUps.forEach((matchUp) => {
          if (matchUp.roundNumber && matchUp.roundNumber > roundNumber) {
            matchUp.roundNumber -= 1;
            // a stored rubber that carries its round moves with its dual, so the two never disagree
            for (const tieMatchUp of matchUp.tieMatchUps ?? []) {
              if (tieMatchUp.roundNumber !== undefined) tieMatchUp.roundNumber = matchUp.roundNumber;
            }

            modifyMatchUpNotice({
              drawDefinition,
              tournamentId,
              eventId,
              matchUp,
              event,
            });
          }
        });
        roundRemoved = true;
      }

      structure.matchUps = updatedMatchUps;
    }
  }

  return {
    deletedMatchUpsCount: deletedMatchUpIds.length,
    roundRemoved,
    ...SUCCESS,
  };
}
