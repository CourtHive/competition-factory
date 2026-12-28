import { setMatchUpState } from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { topLevelStructureId } from '@Mutate/notifications/drawNotifications';
import { applyOwnedPlan } from '@Mutate/matchUps/outcome/apply';
import { decideOutcomeV2 } from '@Mutate/matchUps/outcome/decide';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import type { ExitWriter } from '@Mutate/matchUps/drawPositions/progressExitStatus';
import type { OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import type { CallStatusReasons } from './sideStatusCodes';
import { MATCHUP_NOT_FOUND, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * AN EXIT THAT ARRIVES WITH ITS PLAYER, recorded on the matchUp they reach. With nobody opposite it waits there and
 * sends nobody on, so that matchUp is all that is written. Where it decides the matchUp, the planner sends its players
 * on. The older writer takes the few arrivals the planner does not own yet. The receipt itself is keyed by the caller
 * after this write succeeds.
 */
export const plannedExitWrite: ExitWriter = (params) => {
  const { propagateExitStatus, tournamentRecord, drawDefinition, matchUpStatus, winningSide, matchUpId, event } =
    params;
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const stored = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  const structureId = topLevelStructureId(drawDefinition, matchUpId);
  if (!stored) return { error: MATCHUP_NOT_FOUND };
  if (!structureId) return { error: STRUCTURE_NOT_FOUND };

  // the reason comes with the side that exited, beside any the matchUp holds for the other
  const carried = params.retainedStatusCodes?.sideStatusCodes;
  const statusReasons: CallStatusReasons | undefined = carried && {
    input: { submitted: { sideStatusCodes: { ...stored.sideStatusCodes, ...carried } } },
    prior: {},
    matchUpId,
  };
  const flags = {
    propagateRetirementAsExit: false,
    allowChangePropagation: true,
    propagatingExit: true,
    propagateExitStatus,
  };
  const request = { ...(statusReasons && { statusReasons }), matchUpStatus, winningSide, matchUpId, flags };
  const args = { tournamentRecord, drawDefinition, matchUpsMap, request, event };

  if (!winningSide && !isDoubleExit(matchUpStatus)) {
    const ops: OutcomeOp[] = [
      {
        ...(statusReasons && { statusReasons }),
        retainedExitPlanned: true,
        op: 'setMatchUpResult',
        matchUpStatus,
        matchUpId,
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
      { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
      { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
    ];
    return applyOwnedPlan({ args, ops, shape: 'local' });
  }

  const tournamentRecords = tournamentRecord ? { [tournamentRecord.tournamentId]: tournamentRecord } : {};
  const decided = decideOutcomeV2({ ...args, tournamentRecords });
  // a plan the draw refuses is owned too, and has written nothing
  if (decided.owned) return decided.owned.error ? decided.owned : { ...SUCCESS, ...decided.owned };
  return decided.refused ?? setMatchUpState(params);
};
