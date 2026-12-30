import type { OvertimeScoreContext } from '@Types/scoring/types';
import { decidesLevelTeamMatch, linePlayersReady } from '@Query/matchUp/resultEligibility';
import { feedEligibilityChange } from '@Query/matchUp/feedEligibilityGuard';
import { correctionKindChange } from '@Query/matchUp/correctionKindGuard';
import { enteredFrom } from '@Query/matchUp/enteredFrom';
import { carriesExitFrom, enteredWhereCarried, repeatedCarry } from '@Query/matchUp/repeatedCarry';
import { findPolicy } from '@Acquire/findPolicy';
import { calledOffLineNeedsPlayers, lineResultBlocked } from '@Query/matchUp/lineClearBlocked';
import { isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { lineWinnerSeatEmpty } from '@Helpers/outcome/exitAwardable';
import { holdsABye } from '@Query/matchUp/clearsABye';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { decidedResultRefusal, EXTERNAL } from '@Scoring/analysis/decidedResult';

// constants and types
import type { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import {
  isAvailableAction,
  type ActionsStructurePolicy,
  type MatchUpAction,
} from '@Query/drawDefinition/positionActions/actionPolicyUtils';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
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
  tournamentRecord: Tournament;
  targets: ReturnType<typeof getTargetsDownstream>;
  clearTargets: ReturnType<typeof getTargetsDownstream>;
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
    if (line) {
      // A played line can hold the team in its next match before that match has a winner.
      if (
        (targets.activeDownstream || context.clearTargets.activeDownstream) &&
        lineResultBlocked({
          ...context,
          targetData: targets.targetData,
          scoringDownstream: targets.activeDownstream,
          outcome,
        })
      )
        return;
    } else {
      // A team call without a score keeps any recorded decision outside the score.
      if (matchUp.matchUpType === TEAM && !outcome.score && decidedResultRefusal({ ...outcome, score: matchUp.score }))
        return;
      const changesWinner = matchUp.winningSide && outcome.winningSide && outcome.winningSide !== matchUp.winningSide;
      const downstream = changesWinner ? context.clearTargets : targets;
      if (downstream.activeDownstream && (!outcome.winningSide || outcome.winningSide !== matchUp.winningSide)) return;
      if (matchUp.winningSide && outcome.winningSide && feedEligibilityChange({ ...context, ...outcome })) return;
    }
    actions.push({ type, method: SCORE_METHOD, payload: { drawId, matchUpId, outcome } });
  }

  const players = current.sides?.filter((side) => side.participantId).length ?? 0;
  const adHoc = line && isAdHoc({ structure: context.structure });
  for (const matchUpStatus of [ABANDONED, CANCELLED] as const) {
    const outcome = { matchUpStatus };
    if (
      line &&
      dual &&
      !linePlayersReady(players, context.requirePlayers, adHoc) &&
      calledOffLineNeedsPlayers(context, dual, outcome)
    )
      continue;
    offer(STATUS, outcome);
  }
  if (!context.scoringActive) return actions;

  if (line) {
    const winners = [1, 2].filter((winningSide) => !lineWinnerSeatEmpty({ dualMatchUp: dual, winningSide }));
    if (!winners.length) return actions;
    for (const matchUpStatus of [WALKOVER, DEFAULTED] as const) {
      if (!linePlayersReady(players, context.requirePlayers, adHoc, matchUpStatus)) continue;
      for (const winningSide of winners) offer(EXIT, { matchUpStatus, winningSide });
    }
  } else if (isMatchUpEventType(TEAM)(matchUp.matchUpType) && players === 2) {
    offerTeamResults(context, offer);
  }
  return actions;
}

function offerTeamResults(context: ResultContext, offer: (type: string, outcome: OfferedOutcome) => void) {
  const { matchUp, targets, tournamentRecord, event, drawDefinition, inContextDrawMatchUps } = context;
  const loserTargetLink = targets.targetData?.targetLinks?.loserTargetLink;
  // A correction can preserve the winner but undo a result on the losing path.
  // The payload has no flags, so entry takes them from the tournament and event.
  const policy =
    matchUp.winningSide && loserTargetLink
      ? findPolicy({ policyType: POLICY_TYPE_SCORING, tournamentRecord, event }).policy
      : undefined;
  const flags = {
    propagateExitStatus: policy?.propagateExitStatus,
    propagateRetirementAsExit: policy?.propagateRetirementAsExit ?? false,
  };
  const award = targets.targetData?.targetMatchUps?.loserMatchUp;
  const carryView = flags.propagateExitStatus &&
    award && {
      isTeam: true,
      inContextDrawMatchUps,
      targets: {
        loserMatchUpId: award.matchUpId,
        sideParticipantIds: {
          1: context.inContextMatchUp?.sides?.find((side) => side.sideNumber === 1)?.participantId,
          2: context.inContextMatchUp?.sides?.find((side) => side.sideNumber === 2)?.participantId,
        },
      },
    };
  // Turning propagation off can withdraw a carried award even when
  // the same exit is entered again. A result beyond the award holds it.
  const heldAward =
    matchUp.winningSide &&
    flags.propagateExitStatus === false &&
    carriesExitFrom(award, matchUp.matchUpId) &&
    enteredFrom(context, award);
  function offerWinner(type: string, outcome: OfferedOutcome & { winningSide: number }) {
    if (heldAward && outcome.winningSide === matchUp.winningSide) return;
    if (matchUp.winningSide && loserTargetLink) {
      const request = { ...outcome, flags };
      // Turning carry on must not replace an entered result on the loser's path.
      if (carryView && enteredWhereCarried(request, carryView)) return;
      const repeat = repeatedCarry(request, matchUp, inContextDrawMatchUps, drawDefinition, true);
      if (correctionKindChange({ ...context, ...outcome, ...flags, repeat, loserTargetLink })) return;
    }
    offer(type, outcome);
  }

  for (const matchUpStatus of [WALKOVER, DEFAULTED, RETIRED] as const) {
    for (const winningSide of [1, 2]) offerWinner(EXIT, { matchUpStatus, winningSide });
  }
  for (const matchUpStatus of [DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const) offer(EXIT, { matchUpStatus });

  // Entry lays the decision over the stored tally. Level lines alone cannot
  // supply the set missing after a walkover or under manual scoring.
  if (matchUp.score?.sets?.length && decidesLevelTeamMatch(matchUp.score, context)) {
    for (const winningSide of [1, 2])
      offerWinner(STATUS, {
        matchUpStatus: COMPLETED,
        winningSide,
        score: { overtime: { decidedIn: EXTERNAL, decidedBy: { method: 'OFFICIAL_DECISION' } } },
      });
  }
}
