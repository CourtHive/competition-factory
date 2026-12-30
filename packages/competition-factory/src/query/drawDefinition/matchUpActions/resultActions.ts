import type { OvertimeScoreContext } from '@Types/scoring/types';
import { decidesLevelTeamMatch, linePlayersReady } from '@Query/matchUp/resultEligibility';
import { lineResultBlocked, winnerFromLines } from '@Query/matchUp/lineClearBlocked';
import { isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { lineWinnerSeatEmpty } from '@Helpers/outcome/exitAwardable';
import { holdsABye } from '@Query/matchUp/clearsABye';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { EXTERNAL } from '@Scoring/analysis/decidedResult';

// constants and types
import type { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import {
  isAvailableAction,
  type ActionsStructurePolicy,
  type MatchUpAction,
} from '@Query/drawDefinition/positionActions/actionPolicyUtils';
import type { DrawDefinition, Event, MatchUp, Structure } from '@Types/tournamentTypes';
import type { MatchUpsMap, MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  WALKOVER,
  DEFAULTED,
  RETIRED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { EXIT, SCORE_METHOD, STATUS } from '@Constants/matchUpActionConstants';
import { TEAM } from '@Constants/matchUpTypes';

type ResultContext = {
  targets: ReturnType<typeof getTargetsDownstream>;
  inContextDrawMatchUps?: HydratedMatchUp[];
  inContextMatchUp?: HydratedMatchUp;
  carriedExit: boolean;
  scoringActive: boolean;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  requirePlayers: boolean;
  policyActions?: ActionsStructurePolicy;
  structure?: Structure;
  matchUp: MatchUp;
  matchUpId: string;
  drawId: string;
  event?: Event;
};

type OfferedOutcome = MatchUpOutcome & {
  score?: { overtime: Pick<OvertimeScoreContext, 'decidedIn' | 'decidedBy'> };
};

function lineUnavailable(dual?: MatchUp) {
  return !dual || (isPropagatedExit({ matchUp: dual }) && !isRecordedHere(dual));
}

// Each entry is a complete call. A status with no score can be entered before
// either opponent arrives. Naming a winner or a double exit has narrower rules.
export function resultActions(context: ResultContext): MatchUpAction[] {
  const { drawId, matchUpId, matchUp, targets, inContextMatchUp: current } = context;
  const actions: MatchUpAction[] = [];
  if (context.carriedExit || !current) return actions;
  const line = !!current.matchUpTieId;
  const dual = line ? targets.targetData?.matchUp : current;
  if (holdsABye(current) || holdsABye(dual) || (line && lineUnavailable(dual))) return actions;

  function offer(type: string, outcome: OfferedOutcome) {
    if (!isAvailableAction({ action: type, policyActions: context.policyActions })) return;
    if (targets.activeDownstream) {
      if (line) {
        if (lineResultBlocked({ ...context, targetData: targets.targetData, outcome })) return;
      } else if (!outcome.winningSide || outcome.winningSide !== matchUp.winningSide) return;
    }
    actions.push({ type, method: SCORE_METHOD, payload: { drawId, matchUpId, outcome } });
  }

  offer(STATUS, { matchUpStatus: ABANDONED });
  offer(STATUS, { matchUpStatus: CANCELLED });
  if (!context.scoringActive) return actions;

  if (line) {
    const winners = [1, 2].filter((winningSide) => !lineWinnerSeatEmpty({ dualMatchUp: dual, winningSide }));
    if (!winners.length) return actions;
    const players = current.sides?.filter((side) => side.participantId).length ?? 0;
    const requirePlayers = context.requirePlayers && !!dual && winnerFromLines({ ...context, matchUp: dual });
    for (const matchUpStatus of [WALKOVER, DEFAULTED] as const) {
      if (!linePlayersReady(players, requirePlayers, isAdHoc({ structure: context.structure }), matchUpStatus))
        continue;
      for (const winningSide of winners) offer(EXIT, { matchUpStatus, winningSide });
    }
  } else if (
    isMatchUpEventType(TEAM)(matchUp.matchUpType) &&
    current.sides?.filter((side) => side.participantId).length === 2
  ) {
    offerTeamResults(context, offer);
  }
  return actions;
}

function offerTeamResults(context: ResultContext, offer: (type: string, outcome: OfferedOutcome) => void) {
  for (const matchUpStatus of [WALKOVER, DEFAULTED, RETIRED] as const)
    for (const winningSide of [1, 2]) offer(EXIT, { matchUpStatus, winningSide });
  for (const matchUpStatus of [DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const) offer(EXIT, { matchUpStatus });

  if (decidesLevelTeamMatch(undefined, context)) {
    for (const winningSide of [1, 2])
      offer(STATUS, {
        matchUpStatus: COMPLETED,
        winningSide,
        score: { overtime: { decidedIn: EXTERNAL, decidedBy: { method: 'OFFICIAL_DECISION' } } },
      });
  }
}
