import { decidesLevelTeamMatch } from '@Query/matchUp/resultEligibility';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { decidedResultRefusal, EXTERNAL } from '@Scoring/analysis/decidedResult';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { holdsABye } from '@Query/matchUp/clearsABye';
import { positionTargets } from '@Query/matchUp/positionTargets';
import {
  isAvailableAction,
  type ActionsStructurePolicy,
  type MatchUpAction,
} from '@Query/drawDefinition/positionActions/actionPolicyUtils';

// constants and types
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { EXIT, SCORE_METHOD, STATUS } from '@Constants/matchUpActionConstants';
import { TEAM } from '@Constants/matchUpTypes';
import { DRAW } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, Event, MatchUp, Structure } from '@Types/tournamentTypes';
import type { MatchUpsMap, MatchUpOutcome } from '@Types/factoryTypes';
import type { OvertimeScoreContext } from '@Types/scoring/types';
import type { HydratedMatchUp } from '@Types/hydrated';

type ResultContext = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  inContextMatchUp?: HydratedMatchUp;
  carriedExit: boolean;
  scoringActive: boolean;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  policyActions?: ActionsStructurePolicy;
  structure?: Structure;
  matchUp: MatchUp;
  drawId: string;
  event?: Event;
};

function marked({ winningSide, matchUpStatus, score }: MatchUp) {
  const first = score?.sets?.[0];
  return !!(
    winningSide ||
    (matchUpStatus && matchUpStatus !== TO_BE_PLAYED) ||
    score?.scoreStringSide1 ||
    score?.scoreStringSide2 ||
    checkScoreHasValue({ score }) ||
    (first?.side1Score === 0 && first.side2Score === 0)
  );
}

// A complete offer needs both paths untouched, even beyond a pending match.
// This is deliberately narrower than the test for blocking an entered clear.
function pathsAreOpen(team: HydratedMatchUp, drawDefinition: DrawDefinition, inContextDrawMatchUps: HydratedMatchUp[]) {
  const pending = [team];
  const seen = new Set([team.matchUpId]);
  for (const match of pending) {
    const { targetMatchUps, targetLinks, error } = positionTargets({
      inContextDrawMatchUps,
      drawDefinition,
      matchUpId: match.matchUpId,
      inContextMatchUp: match,
      asReferences: true,
      useTargetMatchUpIds: true,
    });
    if (error || !targetMatchUps) return false;
    const nextMatches = [targetMatchUps.winnerMatchUp, targetMatchUps.loserMatchUp, targetMatchUps.byeMatchUp];
    // A DRAW link names a round. Follow the teams that were actually placed
    // there, including a loser admitted to that same round.
    for (const link of [targetLinks.winnerTargetLink, targetLinks.loserTargetLink]) {
      const target = link?.target;
      if (target?.feedProfile !== DRAW) continue;
      const ids = match.sides?.map((side) => side.participantId);
      nextMatches.push(
        ...inContextDrawMatchUps.filter(
          (m) =>
            m.structureId === target.structureId &&
            m.roundNumber === target.roundNumber &&
            m.sides?.some((side) => side.participantId && ids?.includes(side.participantId)),
        ),
      );
    }
    for (const next of nextMatches) {
      if (!next || seen.has(next.matchUpId)) continue;
      if (marked(next) || next.tieMatchUps?.some(marked)) return false;
      seen.add(next.matchUpId);
      pending.push(next);
    }
  }
  return true;
}

function bothPresent({ sides }: HydratedMatchUp) {
  if (sides?.length !== 2) return false;
  const first = sides[0]?.participantId;
  const second = sides[1]?.participantId;
  return !!first && !!second && first !== second;
}

type OfferedOutcome = MatchUpOutcome & {
  score?: { overtime: Pick<OvertimeScoreContext, 'decidedIn' | 'decidedBy'> };
};

export function resultActions(context: ResultContext): MatchUpAction[] {
  const {
    drawId,
    matchUp,
    inContextMatchUp: current,
    inContextDrawMatchUps: matches,
    drawDefinition,
    policyActions,
  } = context;
  if (context.carriedExit) return [];
  if (!matchUp.collectionId && !isMatchUpEventType(TEAM)(matchUp.matchUpType)) return [];
  if (!current || !matches || !bothPresent(current) || holdsABye(current)) return [];
  const dualId = current.matchUpTieId;
  const team = dualId ? matches.find((m) => m.matchUpId === dualId) : current;
  if (!team || !isMatchUpEventType(TEAM)(team.matchUpType) || !bothPresent(team) || holdsABye(team)) return [];
  if (isPropagatedExit({ matchUp: team }) && !isRecordedHere(team)) return [];
  if (!pathsAreOpen(team, drawDefinition, matches)) return [];

  const actions: MatchUpAction[] = [];
  function offer(type: string, outcome: OfferedOutcome) {
    if (!isAvailableAction({ action: type, policyActions })) return;
    if (matchUp.matchUpStatus === outcome.matchUpStatus && matchUp.winningSide === outcome.winningSide) return;
    if (!dualId && !outcome.score && decidedResultRefusal({ ...outcome, score: matchUp.score })) return;
    actions.push({ type, method: SCORE_METHOD, payload: { drawId, matchUpId: matchUp.matchUpId, outcome } });
  }

  for (const matchUpStatus of [ABANDONED, CANCELLED] as const) offer(STATUS, { matchUpStatus });
  if (!context.scoringActive) return actions;
  for (const matchUpStatus of [WALKOVER, DEFAULTED, RETIRED] as const) {
    if (dualId && matchUpStatus === RETIRED) continue;
    for (const winningSide of [1, 2]) offer(EXIT, { matchUpStatus, winningSide });
  }

  if (!dualId && matchUp.score?.sets?.length && decidesLevelTeamMatch(matchUp.score, context)) {
    for (const winningSide of [1, 2])
      offer(STATUS, {
        matchUpStatus: COMPLETED,
        winningSide,
        score: { overtime: { decidedIn: EXTERNAL, decidedBy: { method: 'OFFICIAL_DECISION' } } },
      });
  }
  return actions;
}
