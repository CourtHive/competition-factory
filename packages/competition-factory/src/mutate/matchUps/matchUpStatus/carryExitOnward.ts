import { progressExitStatus, type ExitWriter } from '@Mutate/matchUps/drawPositions/progressExitStatus';

// types
import type { MatchUpStatusUnion, DrawDefinition, Tournament, MatchUp, Event } from '@Types/tournamentTypes';
import type { MatchUpsMap, ResultType } from '@Types/factoryTypes';

/** What `carryExitOnward` carries from one loser matchUp to the next. */
export type CarriedExit = {
  sourceMatchUpStatus?: MatchUpStatusUnion;
  loserParticipantId?: string;
  matchUpsMap?: MatchUpsMap;
  sourceWinningSide?: number;
  sourceMatchUpId?: string;
  loserMatchUp?: MatchUp;
};

/**
 * The exit-carrying loop `setMatchUpStatus` runs after a direction: set the loser's matchUp from the
 * carried exit, and keep going while that produces a further loser (COMPASS: East → West → South →
 * Southeast). Bounded, as there.
 */
export function carryExitOnward({
  context,
  propagateExitStatus,
  tournamentRecord,
  drawDefinition,
  writeExit,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  propagateExitStatus?: boolean;
  /** a position change hands the planner's; the older writer's own settling keeps its own */
  writeExit?: ExitWriter;
  context?: CarriedExit;
  event?: Event;
}): ResultType | undefined {
  let current: CarriedExit | undefined = context;
  let immediateFeederId: string | undefined;
  for (let failsafe = 0; current?.loserMatchUp && failsafe < 10; failsafe += 1) {
    const progressResult = progressExitStatus({
      write: writeExit,
      immediateFeederId,
      sourceMatchUpStatus: current.sourceMatchUpStatus,
      sourceWinningSide: current.sourceWinningSide,
      loserParticipantId: current.loserParticipantId,
      sourceMatchUpId: current.sourceMatchUpId,
      loserMatchUp: current.loserMatchUp,
      matchUpsMap: current.matchUpsMap,
      propagateExitStatus,
      tournamentRecord,
      drawDefinition,
      event,
    });
    // a refused write is returned, never dropped, exactly as `setMatchUpStatus`'s own loop returns it
    if (progressResult?.error) return progressResult;
    immediateFeederId = current.loserMatchUp.matchUpId;
    current = progressResult?.context?.loserMatchUp ? { ...current, ...progressResult.context } : undefined;
  }
  return undefined;
}
