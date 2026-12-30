import { positionsReadyForResult } from '@Query/matchUp/positionsReadyForResult';
import { resultActions } from './resultActions';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { TEAM } from '@Constants/matchUpTypes';
import { lineResultBlocked, tallyAfterTeamClear, winnerFromLines } from '@Query/matchUp/lineClearBlocked';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { hasPropagatedExitDownstream } from '@Query/drawDefinition/hasPropagatedExitDownstream';
import { exitCarriedFrom, isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { getDisabledMatchUpStatuses } from '@Query/matchUps/getDisabledMatchUpStatuses';
import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { clearRefusal, type ClearRefusal } from '@Query/drawDefinition/clearRefusal';
import { getEventScopedRecord } from '@Query/participants/getEventScopedRecord';
import { isCompletedStructure } from '@Query/drawDefinition/structureActions';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { isDirectingMatchUpStatus } from '@Query/matchUp/checkStatusType';
import { collectionMatchUpActions } from './collectionMatchUpActions';
import { getParticipants } from '@Query/participants/getParticipants';
import { operatorMatchDto } from '@Query/readModel/operatorMatchDto';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { scheduleMatchUpActions } from './scheduleMatchUpActions';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { exitAwardable } from '@Helpers/outcome/exitAwardable';
import { adHocMatchUpActions } from './adHocMatchUpActions';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { locateMatchUp } from '@Acquire/locateMatchUp';
import { isString } from '@Tools/objects';
import {
  ActionsStructurePolicy,
  getEnabledStructures,
  getPolicyActions,
  isAvailableAction,
  MATCHUP_ACTION,
  MatchUpAction,
  MatchUpActionsPolicy,
} from '@Query/drawDefinition/positionActions/actionPolicyUtils';

// constants, fixtures and types
import {
  POLICY_TYPE_MATCHUP_ACTIONS,
  POLICY_TYPE_POSITION_ACTIONS,
  POLICY_TYPE_SCORING,
} from '@Constants/policyConstants';
import { MatchUpsMap, PolicyDefinitions, TournamentRecords, ResultType } from '@Types/factoryTypes';
import POLICY_MATCHUP_ACTIONS_DEFAULT from '@Fixtures/policies/POLICY_MATCHUP_ACTIONS_DEFAULT';
import { ADD_PENALTY, ADD_PENALTY_METHOD } from '@Constants/positionActionConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import type {
  DrawDefinition,
  Event,
  MatchUp,
  MatchUpStatusUnion,
  Participant,
  PositionAssignment,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';
import {
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  CANNOT_CHANGE_OUTCOME,
  RESULTS_DOWNSTREAM,
  INVALID_VALUES,
  MATCHUP_NOT_FOUND,
  MISSING_DRAW_DEFINITION,
  MISSING_MATCHUP_ID,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';
import {
  CLEAR_SCORE,
  EXIT,
  REFEREE,
  REFEREE_METHOD,
  SCHEDULE,
  SCHEDULE_ITEMS_METHOD,
  SCORE,
  SCORE_METHOD,
  STATUS,
} from '@Constants/matchUpActionConstants';

export type WithheldAction = { context?: { blockingMatchUpId: string }; code: string; type: string };

type MatchUpActionsArgs = {
  operatorAudience?: 'recorder' | 'director';
  includeCheckIn?: boolean;
  inContextDrawMatchUps?: HydratedMatchUp[];
  tournamentParticipants?: Participant[];
  tournamentRecords?: TournamentRecords;
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  enforceGender?: boolean;
  participantId?: string;
  tournamentId?: string;
  sideNumber?: number;
  matchUpId?: string;
  eventId?: string;
  drawId?: string;
  event?: Event;
};
export function matchUpActions(params?: MatchUpActionsArgs): ResultType & {
  operatorMatch?: ReturnType<typeof operatorMatchDto>['operatorMatch'];
  structureIsComplete?: boolean;
  isDoubleExit?: boolean;
  isByeMatchUp?: boolean;
  validActions?: MatchUpAction[];
  /** an action not offered because of a later result: why, and the matchUp that holds it */
  withheldActions?: WithheldAction[];
} {
  if (!params) return { error: INVALID_VALUES };
  let { drawDefinition, event } = params;
  const { policyDefinitions: specifiedPolicyDefinitions, enforceGender, participantId, sideNumber, matchUpId } = params;

  const tournamentRecord =
    params.tournamentRecord ??
    (params.tournamentId && isString(params.tournamentId) && params.tournamentRecords?.[params.tournamentId]);
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  if (!matchUpId || !isString(matchUpId)) return { error: MISSING_MATCHUP_ID };

  // only an absent side number asks for the whole match; any other value, 0 included, must be 1 or 2
  if (sideNumber != null && ![1, 2].includes(sideNumber))
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { sideNumber },
    });

  if (!drawDefinition) {
    const resolved = resolveDrawDefinition({ tournamentRecord, matchUpId });
    if (resolved.drawDefinition) drawDefinition = resolved.drawDefinition;
    if (resolved.event) event = resolved.event;
  }

  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  if (
    params.operatorAudience !== undefined &&
    (params.drawId !== drawDefinition.drawId || params.eventId !== event?.eventId)
  )
    return { error: MATCHUP_NOT_FOUND };

  // every sub-action offers participants from this event (entries, other flights, lucky losers, lineUps), so only the
  // participants the event references are built: building the whole pool made one click linear in the tournament
  const tournamentParticipants = getParticipants({
    tournamentRecord: getEventScopedRecord({ tournamentRecord, event }),
    withIndividualParticipants: true,
  }).participants;

  const { drawId } = drawDefinition;
  const { matchUp, structure } = findDrawMatchUp({ drawDefinition, matchUpId, event });

  if (!matchUp) return { error: MATCHUP_NOT_FOUND };

  const { appliedPolicies, policyActions, matchUpActionsPolicy, otherFlightEntries } = resolvePolicies({
    specifiedPolicyDefinitions,
    tournamentRecord,
    drawDefinition,
    structure,
    event,
  });

  const matchUpsMap = params.matchUpsMap ?? getMatchUpsMap({ drawDefinition });

  const inContextDrawMatchUps =
    params.inContextDrawMatchUps ??
    getAllDrawMatchUps({
      tournamentParticipants,
      inContext: true,
      drawDefinition,
      matchUpsMap,
      event,
    }).matchUps;

  const inContextMatchUp = inContextDrawMatchUps?.find((drawMatchUp) => drawMatchUp.matchUpId === matchUpId);

  // a side number given is 1 or 2 here: any other was refused above
  const side = sideNumber ? inContextMatchUp?.sides?.find((s) => s.sideNumber === sideNumber) : undefined;

  const matchUpParticipantIds =
    inContextMatchUp?.sides?.map((s: any) => s.participantId || s.participant?.participantId).filter(Boolean) ?? [];

  const { positionAssignments } = getPositionAssignments({ structure });
  const { structureId } = structure ?? {};

  const withheldActions: WithheldAction[] = [];
  const validActions: MatchUpAction[] = [];
  if (!structureId) return params.operatorAudience !== undefined ? { error: INVALID_VALUES } : { validActions };

  const isCollectionMatchUp = Boolean(matchUp.collectionId);

  if (isAdHoc({ structure }) && !isCollectionMatchUp) {
    validActions.push(
      ...adHocMatchUpActions({
        tournamentParticipants,
        matchUpParticipantIds,
        otherFlightEntries,
        drawDefinition,
        structureId,
        sideNumber,
        matchUpId,
        structure,
        matchUp,
        drawId,
        event,
      }),
    );
  }

  const structureIsComplete = isCompletedStructure({ drawDefinition, structure });

  const isByeMatchUp = checkIsByeMatchUp({ matchUp, isCollectionMatchUp, positionAssignments });
  if (isByeMatchUp)
    return params.operatorAudience !== undefined
      ? operatorMatchDto(
          params.operatorAudience,
          inContextMatchUp,
          validActions,
          inContextDrawMatchUps ?? [],
          tournamentRecord.venues,
          params.includeCheckIn,
        )
      : { validActions, isByeMatchUp };

  const isDoubleExit = matchUp.matchUpStatus && [DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(matchUp.matchUpStatus);

  // Complete calls carry no override. Entry reads the line player
  // requirement through the draw, before structure policies apply.
  const requirePlayers =
    isCollectionMatchUp &&
    getAppliedPolicies({
      policyTypes: [POLICY_TYPE_SCORING],
      tournamentRecord,
      drawDefinition,
      event,
    }).appliedPolicies?.scoring?.requireParticipantsForScoring !== false;
  const standard = addStandardActions({
    tournamentRecord,
    requirePlayers,
    event,
    validActions,
    withheldActions,
    policyActions,
    matchUpActionsPolicy,
    inContextDrawMatchUps,
    matchUpParticipantIds,
    inContextMatchUp,
    positionAssignments,
    appliedPolicies,
    isCollectionMatchUp,
    enforceGender,
    participantId,
    isDoubleExit,
    matchUpsMap,
    sideNumber,
    matchUpId,
    structure,
    matchUp,
    drawId,
    drawDefinition,
    side,
  });
  if (standard.error) return standard;

  validActions.push(
    ...scheduleMatchUpActions({
      readyToScore: !!standard.readyToScore,
      carriedExit: !!standard.carriedExit,
      tournamentRecord,
      inContextMatchUp,
      drawDefinition,
      policyActions,
      matchUpId,
      matchUp,
      drawId,
    }),
  );

  if (params.operatorAudience !== undefined)
    return operatorMatchDto(
      params.operatorAudience,
      inContextMatchUp,
      validActions,
      inContextDrawMatchUps ?? [],
      tournamentRecord.venues,
      params.includeCheckIn,
    );
  return {
    ...(withheldActions.length && { withheldActions }),
    structureIsComplete,
    validActions,
    isDoubleExit,
    ...SUCCESS,
  };
}

function resolveDrawDefinition({ tournamentRecord, matchUpId }: { tournamentRecord: Tournament; matchUpId: string }) {
  // where the matchUp lives is read from the stored structures; only an answer they cannot give hydrates them all
  const { location, exact } = locateMatchUp({ tournamentRecord, matchUpId });
  const matchUp = exact
    ? location
    : allTournamentMatchUps({ tournamentRecord }).matchUps?.find((m) => m.matchUpId === matchUpId);
  const event = (tournamentRecord?.events ?? []).find((e) => e.eventId === matchUp?.eventId);
  const drawDefinition = (event?.drawDefinitions ?? []).find((dd) => dd.drawId === matchUp?.drawId);
  return { drawDefinition, event };
}

function resolvePolicies({
  specifiedPolicyDefinitions,
  tournamentRecord,
  drawDefinition,
  structure,
  event,
}: {
  specifiedPolicyDefinitions?: PolicyDefinitions;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  structure?: Structure;
  event?: Event;
}) {
  const appliedPolicies =
    getAppliedPolicies({ tournamentRecord, drawDefinition, structure, event }).appliedPolicies ?? {};
  Object.assign(appliedPolicies, specifiedPolicyDefinitions ?? {});

  const otherFlightEntries = appliedPolicies?.[POLICY_TYPE_POSITION_ACTIONS]?.otherFlightEntries;
  const matchUpActionsPolicy =
    appliedPolicies?.[POLICY_TYPE_MATCHUP_ACTIONS] ?? POLICY_MATCHUP_ACTIONS_DEFAULT[POLICY_TYPE_MATCHUP_ACTIONS];

  const { enabledStructures } = getEnabledStructures({
    actionType: MATCHUP_ACTION,
    appliedPolicies,
    drawDefinition,
    structure,
  });

  const { policyActions } = getPolicyActions({ enabledStructures, drawDefinition, structure });

  return { appliedPolicies, policyActions, matchUpActionsPolicy, otherFlightEntries };
}

function checkIsByeMatchUp({
  matchUp,
  isCollectionMatchUp,
  positionAssignments,
}: {
  matchUp: MatchUp;
  isCollectionMatchUp: boolean;
  positionAssignments?: PositionAssignment[];
}) {
  const byeAssignedDrawPositions = positionAssignments
    ?.filter((assignment) => assignment.bye)
    .map((assignment) => assignment.drawPosition);

  return (
    matchUp.matchUpStatus === BYE ||
    (!isCollectionMatchUp &&
      matchUp.drawPositions?.reduce((isBye, drawPosition) => {
        return byeAssignedDrawPositions?.includes(drawPosition) || isBye;
      }, false))
  );
}

function automaticTeam(context: Parameters<typeof winnerFromLines>[0]) {
  return isMatchUpEventType(TEAM)(context.matchUp.matchUpType) && winnerFromLines(context);
}

function bothParticipantsAssigned(
  matchUp: MatchUp,
  inContextMatchUp?: HydratedMatchUp,
  positionAssignments?: PositionAssignment[],
) {
  const hasParticipants = matchUp.sides?.filter((s) => s?.participantId).length === 2;

  const participantAssignedDrawPositions = positionAssignments
    ?.filter((assignment: PositionAssignment) => assignment.participantId)
    .map((assignment: PositionAssignment) => assignment.drawPosition);

  // A line gets its players from the team line-ups, even when no draw positions exist.
  const playersAssigned =
    inContextMatchUp?.sides?.length === 2 &&
    inContextMatchUp.sides.every(({ participantId: pid }: HydratedSide) => pid);
  const positionsAssigned =
    inContextMatchUp?.drawPositions?.length === 2 &&
    inContextMatchUp.drawPositions.every((dp: number) => participantAssignedDrawPositions?.includes(dp));

  return hasParticipants || (playersAssigned && (!!inContextMatchUp.matchUpTieId || positionsAssigned));
}

function addStandardActions({
  tournamentRecord,
  requirePlayers,
  event,
  validActions,
  withheldActions,
  policyActions,
  matchUpActionsPolicy,
  inContextDrawMatchUps,
  matchUpParticipantIds,
  inContextMatchUp,
  positionAssignments,
  appliedPolicies,
  isCollectionMatchUp,
  enforceGender,
  participantId,
  isDoubleExit,
  matchUpsMap,
  sideNumber,
  matchUpId,
  structure,
  matchUp,
  drawId,
  drawDefinition,
  side,
}: {
  tournamentRecord: Tournament;
  requirePlayers: boolean;
  event?: Event;
  matchUpActionsPolicy: MatchUpActionsPolicy;
  inContextDrawMatchUps?: HydratedMatchUp[];
  positionAssignments?: PositionAssignment[];
  policyActions?: ActionsStructurePolicy;
  appliedPolicies: PolicyDefinitions;
  inContextMatchUp?: HydratedMatchUp;
  matchUpParticipantIds: string[];
  drawDefinition: DrawDefinition;
  withheldActions: WithheldAction[];
  validActions: MatchUpAction[];
  isCollectionMatchUp: boolean;
  matchUpsMap: MatchUpsMap;
  enforceGender?: boolean;
  isDoubleExit?: boolean;
  participantId?: string;
  structure?: Structure;
  sideNumber?: number;
  side?: HydratedSide;
  matchUpId: string;
  matchUp: MatchUp;
  drawId: string;
}): ResultType & { readyToScore?: boolean; carriedExit?: boolean } {
  // A carried or produced exit is changed at its ORIGIN, never here: neither SCORE nor
  // CLEAR_SCORE is offered on it, as `setMatchUpState` refuses both (`rewritesCarriedExit`). Nothing is played there,
  // so it is not staffed either: no official.
  const carriedExit = isPropagatedExit({ matchUp }) && !isRecordedHere(matchUp);

  if (!carriedExit && isAvailableAction({ policyActions, action: REFEREE })) {
    validActions.push({
      type: REFEREE,
      method: REFEREE_METHOD,
      payload: { drawId, matchUpId, participantId: undefined },
    });
  }

  const isInComplete = !isDirectingMatchUpStatus({ matchUpStatus: matchUp.matchUpStatus });

  const scoringActive = positionsReadyForResult({ structure, appliedPolicies });
  const canEnterResult = scoringActive && !carriedExit;
  // a malformed round link is an error: the matchUp's actions are not offered over it
  const targets = getTargetsDownstream({ inContextDrawMatchUps, drawDefinition, matchUpId });
  if (targets.error) return decorateResult({ result: targets, stack: 'matchUpActions' });
  const { targetData, activeDownstream } = targets;

  const readyToScore =
    bothParticipantsAssigned(matchUp, inContextMatchUp, positionAssignments) && !(isDoubleExit && activeDownstream);

  if (isInComplete) {
    validActions.push({ payload: { drawId, matchUpId, schedule: {} }, method: SCHEDULE_ITEMS_METHOD, type: SCHEDULE });
  }

  if (
    isAvailableAction({ policyActions, action: ADD_PENALTY }) &&
    (side?.participant || (!sideNumber && matchUpParticipantIds?.length))
  ) {
    validActions.push({
      method: ADD_PENALTY_METHOD,
      type: ADD_PENALTY,
      payload: {
        drawId,
        matchUpId,
        penaltyCode: undefined,
        penaltyType: undefined,
        participantIds: [],
        notes: undefined,
      },
    });
  }

  if (isInComplete && readyToScore) validActions.push({ type: STATUS });

  if (canEnterResult && readyToScore && !automaticTeam({ matchUp, structure, drawDefinition, event })) {
    validActions.push({
      info: 'set outcome and winningSide',
      method: SCORE_METHOD,
      type: SCORE,
      disabledMatchUpStatuses: getDisabledMatchUpStatuses({
        drawDefinition,
        structureId: structure?.structureId,
        matchUp,
      }),
      payload: {
        drawId,
        matchUpId,
        matchUpFormat: matchUp.matchUpFormat,
        outcome: { scoreStringSide1: undefined, scoreStringSide2: undefined, sets: [] },
        winningSide: undefined,
      },
    });
  }

  // CLEAR_SCORE — the affordance for REMOVING an outcome, which SCORE cannot express.
  //
  // Clearing is submitted through the same `setMatchUpStatus` method as scoring (an empty outcome),
  // so SCORE covers two operations while only one of them is refusable: measured across 96 cells,
  // SCORING a decided matchUp succeeds everywhere and only the CLEAR is refused, with
  // ERR_PROPAGATED_EXITS_DOWNSTREAM. Nothing in validActions said so, which left a consumer to
  // discover it by being told no.
  //
  // Emitted only when the clear would actually succeed, so its PRESENCE is the permission and a UI
  // building a removal control has an unambiguous action to reach for rather than inferring one
  // from SCORE. `hasPropagatedExitDownstream` is the same gate setMatchUpState applies on its
  // isClearScore branch — consulted here rather than re-derived, which is the divergence that put
  // these 20 cells in quarantine in the first place.
  const hasOutcomeToRemove =
    !!matchUp.winningSide || (!!matchUp.matchUpStatus && matchUp.matchUpStatus !== TO_BE_PLAYED);
  // Withdrawing either side of a carried award can undo its onward placements.
  const clearOutcome = {
    matchUpStatus: TO_BE_PLAYED,
    score: { scoreStringSide1: '', scoreStringSide2: '' },
    winningSide: undefined,
  } as const;
  const dualId = isCollectionMatchUp && inContextMatchUp?.matchUpTieId;
  const { scoringTargets, clearTargets } = resultTargets(
    targets,
    drawDefinition,
    inContextDrawMatchUps,
    matchUpId,
    dualId,
  );
  if (clearTargets.error) return decorateResult({ result: clearTargets, stack: 'matchUpActions' });
  const held = heldClear({
    isLine: !!dualId,
    inContextDrawMatchUps,
    drawDefinition,
    clearTargets,
    matchUpsMap,
    targetData,
    structure,
    matchUp,
    event,
  });
  validActions.push(
    ...resultActions({
      tournamentRecord,
      drawDefinition,
      event,
      structure,
      matchUpsMap,
      inContextDrawMatchUps,
      matchUp,
      inContextMatchUp,
      drawId,
      matchUpId,
      targets: scoringTargets,
      clearTargets,
      policyActions,
      carriedExit,
      scoringActive,
      requirePlayers,
    }),
  );

  const clearable = hasOutcomeToRemove && !carriedExit;
  if (clearable && held) withheldActions.push(withheldClear(held));
  else if (clearable) {
    validActions.push({
      info: 'remove the existing outcome',
      method: SCORE_METHOD,
      type: CLEAR_SCORE,
      payload: {
        drawId,
        matchUpId,
        outcome: clearOutcome,
      },
    });
  }

  // EXIT — a WALKOVER or DEFAULTED recorded before the second opponent arrives. The
  // participant already here is ill, injured, or defaulted for conduct between matches; the EMPTY side is
  // awarded the matchUp and whoever arrives there takes the walkover. SCORE cannot express it, as it needs
  // two participants. Offered exactly where `setMatchUpState` accepts it: an undecided matchUp holding one
  // participant whose empty side `exitAwardable` allows (never a BYE, never a seat claimed by nobody).
  // Offered again while one it recorded is still pending: until the opponent arrives the director may
  // change WALKOVER <-> DEFAULTED and its reason, or clear it (CLEAR_SCORE); once they arrive it is a decided
  // walkover like any other. `recorded` names what stands, so a form can start from it.
  const loneExit =
    canEnterResult && !isCollectionMatchUp
      ? exitBeforeTheOpponentArrives({ inContextMatchUp, structure, drawDefinition, hasOutcomeToRemove })
      : undefined;
  if (loneExit) {
    validActions.push({
      info: 'record a walkover or default before the opponent arrives',
      method: SCORE_METHOD,
      type: EXIT,
      payload: {
        drawId,
        matchUpId,
        exitingParticipantId: loneExit.exitingParticipantId,
        exitingSideNumber: loneExit.exitingSideNumber,
        matchUpStatuses: [WALKOVER, DEFAULTED],
        outcome: { matchUpStatus: undefined, winningSide: loneExit.winningSide },
        ...(loneExit.recorded ? { recorded: loneExit.recorded } : {}),
      },
    });
  }

  if (isCollectionMatchUp && inContextMatchUp) {
    validActions.push(
      ...collectionMatchUpActions({
        inContextDrawMatchUps,
        matchUpParticipantIds,
        matchUpActionsPolicy,
        inContextMatchUp,
        policyActions,
        enforceGender,
        participantId,
        sideNumber,
        matchUpId,
        matchUp,
        drawId,
        side,
      }),
    );
  }
  return { readyToScore: scoringActive && readyToScore, carriedExit };
}

/** The later result, or the carried exit, that holds a clear. A line is held through its dual. */
function heldClear({
  isLine,
  targetData,
  clearTargets,
  ...params
}: Omit<Parameters<typeof lineResultBlocked>[0], 'targetData'> & {
  targetData: ReturnType<typeof getTargetsDownstream>['targetData'];
  clearTargets: ReturnType<typeof getTargetsDownstream>;
  isLine: boolean;
}): ClearRefusal | undefined {
  const { activeDownstream, blockingMatchUpId, targetData: clearTarget } = clearTargets;
  const lineHeld = isLine && !!activeDownstream && lineResultBlocked({ ...params, targetData: clearTarget });
  // A later line can have an entered result before either team arrives.
  // Entry checks the pending team match and each decided line separately.
  if (
    blockingMatchUpId &&
    !clearTarget?.matchUp?.winningSide &&
    (isLine ? lineHeld : params.matchUp.tieMatchUps?.length)
  )
    return { error: RESULTS_DOWNSTREAM, context: { blockingMatchUpId } };
  const team = !isLine && activeDownstream && params.matchUp.winningSide && clearTarget?.matchUp;
  const remainingWinner = team ? tallyAfterTeamClear({ ...params, matchUp: team })?.projectedWinningSide : undefined;
  // Keeping the winner leaves its path intact. The loser can still lose a
  // carried award. Only a result played on from that award holds the change.
  if (team && remainingWinner && remainingWinner === team.winningSide) {
    const { inContextDrawMatchUps, drawDefinition } = params;
    const award = inContextDrawMatchUps?.find((m) => m.matchUpId === team.loserMatchUpId);
    if (award?.winningSide && exitCarriedFrom({ sourceMatchUpId: team.matchUpId, matchUp: award })) {
      const onward = getTargetsDownstream({
        inContextDrawMatchUps,
        drawDefinition,
        matchUpId: award.matchUpId,
        clearing: true,
      });
      if (onward.blockingMatchUpId)
        return { error: CANNOT_CHANGE_OUTCOME, context: { blockingMatchUpId: award.matchUpId } };
    }
  }
  return clearRefusal({
    remainingWinner,
    propagatedExit:
      !isLine && !!hasPropagatedExitDownstream({ matchUpsMap: params.matchUpsMap, activeDownstream, targetData }),
    matchUp: (isLine && clearTarget?.matchUp) || params.matchUp,
    activeDownstream: isLine ? lineHeld : activeDownstream,
    blockingMatchUpId,
  });
}

const withheldClear = ({ error, context }: ClearRefusal): WithheldAction => ({
  ...(context && { context }),
  code: error.code,
  type: CLEAR_SCORE,
});

// Lines follow their team's links. A clear can withdraw a carried exit,
// and a line played further on can hold a team in place before it wins.
function resultTargets(
  targets: ReturnType<typeof getTargetsDownstream>,
  drawDefinition: DrawDefinition,
  inContextDrawMatchUps: HydratedMatchUp[] | undefined,
  matchUpId: string,
  dualId?: string | false,
) {
  const walk = { inContextDrawMatchUps, drawDefinition, matchUpId: dualId || matchUpId };
  const scoringTargets = dualId ? getTargetsDownstream(walk) : targets;
  const source = scoringTargets.targetData?.matchUp;
  const reuse = !scoringTargets.activeDownstream && source?.matchUpId === walk.matchUpId && !source.tieMatchUps;
  const clearTargets =
    scoringTargets.error || reuse ? scoringTargets : getTargetsDownstream({ ...walk, clearing: true });
  return { scoringTargets, clearTargets };
}

type LoneExit = {
  recorded?: { matchUpStatus: MatchUpStatusUnion; matchUpStatusCode?: string };
  exitingParticipantId: string;
  exitingSideNumber: number;
  winningSide: number;
};

function exitBeforeTheOpponentArrives({
  hasOutcomeToRemove,
  inContextMatchUp,
  drawDefinition,
  structure,
}: {
  inContextMatchUp?: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  hasOutcomeToRemove: boolean;
  structure?: Structure;
}): LoneExit | undefined {
  // AD_HOC sides are assigned, never arrived at: there is no opponent on the way to take a walkover
  if (isAdHoc({ structure })) return undefined;
  const present = inContextMatchUp?.sides?.filter((side) => side?.participantId);
  if (!inContextMatchUp || present?.length !== 1) return undefined;
  const { sideNumber: exitingSideNumber, participantId: exitingParticipantId } = present[0];
  // `present` holds only sides with a participant
  if (!exitingParticipantId) return undefined;
  // without a valid side number the winning side cannot be named, so no exit is offered
  if (exitingSideNumber === undefined || ![1, 2].includes(exitingSideNumber)) return undefined;
  const winningSide = 3 - exitingSideNumber;
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId: structure?.structureId });
  if (!exitAwardable({ positionAssignments, inContextMatchUp, winningSide })) return undefined;
  const exiting = { exitingParticipantId, exitingSideNumber, winningSide };
  if (!hasOutcomeToRemove) return exiting;

  // something stands: only a WALKOVER or DEFAULTED recorded against the present participant may be changed
  const { matchUpStatus } = inContextMatchUp;
  const stands =
    inContextMatchUp.winningSide === winningSide || (!inContextMatchUp.winningSide && isRecordedHere(inContextMatchUp));
  if (!matchUpStatus || ![WALKOVER, DEFAULTED].includes(matchUpStatus) || !stands) return undefined;
  const matchUpStatusCode = inContextMatchUp.sideStatusCodes?.[exitingSideNumber];
  return { ...exiting, recorded: { matchUpStatus, ...(matchUpStatusCode ? { matchUpStatusCode } : {}) } };
}
