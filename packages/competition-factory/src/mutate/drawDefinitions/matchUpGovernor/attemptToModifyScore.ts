import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { isDirectingMatchUpStatus } from '@Query/matchUp/checkStatusType';
import { decorateResult } from '@Functions/global/decorateResult';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { isExit } from '@Validators/isExit';

// constants and types
import { ABANDONED, CANCELLED, COMPLETED, DEFAULTED, INCOMPLETE, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import type { MatchUp, Structure } from '@Types/tournamentTypes';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

type ScoreContext = {
  structure?: Structure;
  inContextMatchUp?: HydratedMatchUp;
  matchUp: MatchUp;
};

export function attemptToModifyScore(
  params: Parameters<typeof modifyMatchUpScore>[0] &
    ScoreContext & { autoCalcDisabled?: boolean; dualMatchUp?: MatchUp },
) {
  const { autoCalcDisabled, matchUpStatus, dualMatchUp } = params;

  const matchUpStatusIsValid =
    isDirectingMatchUpStatus({ matchUpStatus }) ||
    // in the case that CANCELLED or ABANDONED causes TEAM participant to advance
    (([CANCELLED, ABANDONED] as MatchUp['matchUpStatus'][]).includes(matchUpStatus) && dualMatchUp) ||
    autoCalcDisabled;

  const stack = 'attemptToModifyScore';
  const refusal = scoreAssignmentRefusal(params);
  if (refusal) return refusal;

  const removeScore = ([WALKOVER] as MatchUp['matchUpStatus'][]).includes(matchUpStatus);

  // A matchUp written with a winner and no status is COMPLETED, as on every other route: a line under a hand-scored dual
  // (`autoCalcDisabled`) keeps a status the call names, and otherwise was stored TO_BE_PLAYED holding a winner
  const decided = params.winningSide ? COMPLETED : undefined;
  const updatedMatchUpStatus = matchUpStatusIsValid ? (matchUpStatus ?? decided) : decided || INCOMPLETE;
  const result = modifyMatchUpScore({
    ...params,
    winningSide: params.winningSide,
    // a write here keeps no reason of its own: the call's own reasons are written by the call (`statusReasons`)
    clearsStatusReasons: true,
    matchUpStatus: updatedMatchUpStatus,
    context: stack,
    removeScore,
  });
  return decorateResult({ result, stack });
}

export function scoreAssignmentRefusal(
  params: ScoreContext & Pick<Parameters<typeof modifyMatchUpScore>[0], 'matchUpStatus' | 'appliedPolicies'>,
) {
  const { matchUp, inContextMatchUp, structure, matchUpStatus } = params;
  const participantsCount =
    matchUp?.sides?.map((side) => side.participantId).filter(Boolean).length ||
    inContextMatchUp?.sides?.map((side) => side.participantId).filter(Boolean).length;

  const hasAdHocSides =
    (isAdHoc({ structure }) && participantsCount === 1) || (matchUpStatus === DEFAULTED && participantsCount);
  const validToScore =
    hasAdHocSides ||
    drawPositionsAssignedParticipantIds({ structure, matchUp, inContextMatchUp }) ||
    params.appliedPolicies?.[POLICY_TYPE_SCORING]?.requireParticipantsForScoring === false ||
    // a single exit before the second opponent arrives, whether recorded or carried; checkParticipants has
    // already decided whose side may be awarded it (not a propagateExitStatus question)
    (isExit(matchUpStatus) && participantsCount === 1);
  if (!validToScore) return decorateResult({ result: { error: MISSING_ASSIGNMENTS }, stack: 'attemptToModifyScore' });
  return undefined;
}

function drawPositionsAssignedParticipantIds({ structure, matchUp, inContextMatchUp }: ScoreContext) {
  const { drawPositions } = matchUp;
  const { positionAssignments } = structureAssignedDrawPositions({ structure });
  const assignedParticipantIds = positionAssignments?.filter((assignment) => {
    return drawPositions?.includes(assignment.drawPosition) && assignment.participantId;
  });
  // both sides must hold a participant: an empty sides array, or a single occupied side, is not two players
  const occupiedSides = inContextMatchUp?.sides?.filter((side) => side.participantId).length ?? 0;
  const bothSidesPresent = occupiedSides >= 2;
  return assignedParticipantIds?.length === 2 || bothSidesPresent;
}
