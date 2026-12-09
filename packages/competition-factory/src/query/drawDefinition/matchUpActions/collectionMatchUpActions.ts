import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { getParticipantId } from '@Functions/global/extractors';
import { coercedGender } from '@Helpers/coercedGender';
import { isMixed } from '@Validators/isMixed';
import { isAny } from '@Validators/isAny';
import {
  ActionsStructurePolicy,
  isAvailableAction,
  MatchUpAction,
  MatchUpActionsPolicy,
} from '@Query/drawDefinition/positionActions/actionPolicyUtils';

// constants and types
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { DOUBLES_MATCHUP, SINGLES_MATCHUP } from '@Constants/matchUpTypes';
import { ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import type { HydratedMatchUp, HydratedParticipant, HydratedSide } from '@Types/hydrated';
import { MatchUp } from '@Types/tournamentTypes';
import {
  ASSIGN_TEAM_POSITION_METHOD,
  REMOVE_PARTICIPANT,
  REMOVE_SUBSTITUTION,
  REMOVE_TEAM_POSITION_METHOD,
  REPLACE_PARTICIPANT,
  REPLACE_TEAM_POSITION_METHOD,
  SUBSTITUTION,
  SUBSTITUTION_METHOD,
} from '@Constants/matchUpActionConstants';

export function collectionMatchUpActions({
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
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  inContextMatchUp: HydratedMatchUp;
  matchUpParticipantIds: string[];
  matchUpActionsPolicy: MatchUpActionsPolicy;
  enforceGender?: boolean;
  participantId?: string;
  sideNumber?: number;
  side?: HydratedSide;
  policyActions: ActionsStructurePolicy | undefined;
  matchUpId: string;
  matchUp: MatchUp;
  drawId: string;
}) {
  const validActions: MatchUpAction[] = [];
  const matchUpType = inContextMatchUp.matchUpType;
  const genderEnforced = (enforceGender ?? matchUpActionsPolicy?.participants?.enforceGender) !== false;

  const gender = genderEnforced ? inContextMatchUp.gender : undefined;

  const allParticipants = inContextMatchUp.sides
    ?.flatMap((side: any) => side.participant?.individualParticipants || side.participant)
    .filter(Boolean);
  const allParticipantIds = allParticipants?.map(getParticipantId);

  const existingParticipants = inContextMatchUp.sides
    ?.filter((side) => !sideNumber || side.sideNumber === sideNumber)
    .flatMap((side: any) => side.participant?.individualParticipants || side.participant)
    .filter(Boolean);
  const existingParticipantIds = existingParticipants?.map(getParticipantId);

  // Mixed doubles: once one member of the target side's pair is placed, the second
  // slot must be the opposite gender. `assignedGender` is that placed member's sex.
  // (Requires a sideNumber so `existingParticipants` is scoped to the side being built.)
  const assignedGender =
    isMixed(inContextMatchUp.gender) &&
    !!sideNumber &&
    existingParticipants?.length === 1 &&
    existingParticipants[0]?.person?.sex;

  const inContextDualMatchUp = inContextDrawMatchUps?.find(
    (drawMatchUp) => drawMatchUp.matchUpId === inContextMatchUp.matchUpTieId,
  );
  const availableIndividualParticipants = inContextDualMatchUp?.sides?.map((side: any) =>
    side?.participant?.individualParticipants?.filter(
      ({ participantId, person }: HydratedParticipant) =>
        !existingParticipantIds?.includes(participantId) &&
        (!gender ||
          isAny(gender) ||
          coercedGender(person?.sex) === coercedGender(gender) ||
          // case where one gendered member has been assigned
          (isMixed(gender) && !assignedGender) ||
          (assignedGender && coercedGender(person?.sex) !== coercedGender(assignedGender))),
    ),
  );

  // if no sideNumber is provided, segregate available by sideNumber and specify sideNumber
  const availableParticipants = sideNumber
    ? availableIndividualParticipants?.[sideNumber - 1]
    : availableIndividualParticipants?.map((available, i) => ({
        participants: available,
        sideNumber: i + 1,
      }));

  const availableParticipantIds = sideNumber
    ? availableIndividualParticipants?.[sideNumber - 1]?.map(getParticipantId)
    : availableIndividualParticipants?.map((available, i) => ({
        participants: available?.map(getParticipantId),
        sideNumber: i + 1,
      }));

  const assignmentAvailable =
    (sideNumber &&
      ((isMatchUpEventType(SINGLES_MATCHUP)(matchUpType) && !existingParticipantIds?.length) ||
        (isMatchUpEventType(DOUBLES_MATCHUP)(matchUpType) && (existingParticipantIds?.length ?? 0) < 2))) ||
    (!sideNumber &&
      ((isMatchUpEventType(SINGLES_MATCHUP)(matchUpType) && (existingParticipantIds?.length ?? 0) < 2) ||
        (isMatchUpEventType(DOUBLES_MATCHUP)(matchUpType) && (existingParticipantIds?.length ?? 0) < 4)));

  // extra step to avoid edge case where individual participant is part of both teams
  // an id for a side; without a sideNumber, each side's group of ids
  const availableIds = availableParticipantIds?.filter(
    (id: string | { sideNumber: number }) => !allParticipantIds?.includes(id),
  );
  // without a sideNumber the available players are grouped by side, which this profile filter does not match: ASSIGN
  // is offered for a side only, so its ids always come with their profiles
  const available = availableParticipants?.filter(({ participantId }: { participantId?: string }) =>
    availableIds.includes(participantId),
  );

  if (
    sideNumber &&
    isAvailableAction({ policyActions, action: ASSIGN_PARTICIPANT }) &&
    assignmentAvailable &&
    availableIds?.length
  ) {
    validActions.push({
      availableParticipantIds: availableIds,
      method: ASSIGN_TEAM_POSITION_METHOD,
      availableParticipants: available,
      type: ASSIGN_PARTICIPANT,
      payload: {
        participantId: undefined,
        tieMatchUpId: matchUpId,
        sideNumber,
        drawId,
      },
    });
  }

  // A line with an outcome keeps its participants: a winner given without a score is an outcome as much as a score is,
  // and `removeTieMatchUpParticipantId` refuses the removal with EXISTING_OUTCOME. A side that has substituted can
  // still be unwound.
  const hasOutcome = checkScoreHasValue(matchUp) || !!matchUp.winningSide;
  if (
    isAvailableAction({ policyActions, action: REMOVE_PARTICIPANT }) &&
    existingParticipantIds?.length &&
    (!hasOutcome || side?.substitutions?.length)
  ) {
    validActions.push({
      method: REMOVE_TEAM_POSITION_METHOD,
      type: REMOVE_PARTICIPANT,
      existingParticipantIds,
      payload: {
        participantId: undefined,
        tieMatchUpId: matchUpId,
        drawId,
      },
    });
  }
  if (
    isAvailableAction({ policyActions, action: REPLACE_PARTICIPANT }) &&
    available?.length &&
    ((!sideNumber && existingParticipantIds?.length) || (sideNumber && side?.participant))
  ) {
    validActions.push({
      availableParticipantIds: availableIds,
      method: REPLACE_TEAM_POSITION_METHOD,
      availableParticipants: available,
      type: REPLACE_PARTICIPANT,
      existingParticipantIds,
      // the writer's own parameter names: `newParticipantId` is the player coming in
      payload: {
        existingParticipantId: undefined,
        newParticipantId: undefined,
        tieMatchUpId: matchUpId,
        drawId,
      },
    });
  }

  if (isAvailableAction({ policyActions, action: REMOVE_SUBSTITUTION }) && side?.substitutions?.length) {
    const sideIndividualParticipantIds =
      (side.participant?.participantType === INDIVIDUAL && [side.participantId]) ||
      (side.participant?.participantType === PAIR && side.participant.individualParticipantIds) ||
      [];

    const substitutedParticipantIds = side.substitutions
      .map((sub) => sub.participantId)
      .filter((id) => sideIndividualParticipantIds.includes(id));

    if (!participantId || substitutedParticipantIds.includes(participantId)) {
      validActions.push({
        method: REMOVE_TEAM_POSITION_METHOD,
        type: REMOVE_SUBSTITUTION,
        substitutedParticipantIds,
        payload: {
          participantId: undefined,
          tieMatchUpId: matchUpId,
          drawId,
        },
      });
    }
  }

  // the policy as resolved for this matchUp: the one passed with the call, else the one attached, else the default
  const substituteWithoutScore = matchUpActionsPolicy?.substituteWithoutScore;
  const substituteAfterCompleted = matchUpActionsPolicy?.substituteAfterCompleted;

  // SUBSTITUTION
  // substitution is only possible when both sides are present; otherwise => nonsensical
  if (
    isAvailableAction({ policyActions, action: SUBSTITUTION }) &&
    matchUpParticipantIds.length === 2 &&
    ((!sideNumber && existingParticipantIds?.length) || (sideNumber && side?.participant)) &&
    (substituteWithoutScore || checkScoreHasValue(matchUp)) &&
    (substituteAfterCompleted ||
      (matchUp.matchUpStatus && !completedMatchUpStatuses.includes(matchUp.matchUpStatus))) &&
    existingParticipants?.length &&
    availableParticipants.length
  ) {
    // action is not valid if there are no existing assignments or no available substitutions
    const existingParticipantIds = existingParticipants.map(getParticipantId);
    validActions.push({
      info: 'list of team players available for substitution',
      method: SUBSTITUTION_METHOD,
      availableParticipantIds,
      existingParticipantIds,
      availableParticipants,
      existingParticipants,
      type: SUBSTITUTION,
      payload: {
        substituteParticipantId: undefined,
        existingParticipantId: undefined,
        sideNumber,
        matchUpId,
        drawId,
      },
    });
  }
  return validActions;
}
