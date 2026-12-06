import { getTieMatchUpContext } from '@Query/hierarchical/tieFormats/getTieMatchUpContext';
import { removeCollectionAssignments } from '@Mutate/events/removeCollectionAssignments';
import { getPairedParticipant } from '@Query/participant/getPairedParticipant';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { deleteParticipants } from '@Mutate/participants/deleteParticipants';
import { updateTeamLineUp } from '@Mutate/drawDefinitions/updateTeamLineUp';
import { modifyParticipant } from '@Mutate/participants/modifyParticipant';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { getParticipants } from '@Query/participants/getParticipants';
import { addParticipant } from '@Mutate/participants/addParticipant';
import { decorateResult } from '@Functions/global/decorateResult';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { ensureSideLineUps } from './ensureSideLineUps';

// constants and types
import POLICY_MATCHUP_ACTIONS_DEFAULT from '@Fixtures/policies/POLICY_MATCHUP_ACTIONS_DEFAULT';
import { POLICY_TYPE_MATCHUP_ACTIONS, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { DrawDefinition, Event, MatchUp, Side, Tournament } from '@Types/tournamentTypes';
import { LineUp, PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import type { HydratedMatchUp, HydratedParticipant, HydratedSide } from '@Types/hydrated';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import { COMPETITOR } from '@Constants/participantRoles';
import { SUCCESS } from '@Constants/resultConstants';
import {
  EXISTING_OUTCOME,
  INVALID_PARTICIPANT,
  INVALID_PARTICIPANT_IDS,
  MISSING_MATCHUP,
  MISSING_PARTICIPANT_ID,
  PARTICIPANT_NOT_FOUND,
} from '@Constants/errorConditionConstants';

type RemoveSubstitutionProcessCodesArgs = {
  substitutionProcessCodes?: string[];
  inContextTieMatchUp?: HydratedMatchUp;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  tieMatchUp?: MatchUp;
  side: HydratedSide;
  stack: string;
  event: Event;
};

function removeSubstitutionProcessCodes({
  substitutionProcessCodes,
  inContextTieMatchUp,
  tournamentRecord,
  drawDefinition,
  tieMatchUp,
  stack,
  side,
  event,
}: RemoveSubstitutionProcessCodesArgs) {
  const otherSide = inContextTieMatchUp?.sides?.find((s) => s.sideNumber !== side.sideNumber);
  if (!otherSide?.substitutions?.length && tieMatchUp?.processCodes?.length) {
    for (const substitutionProcessCode of substitutionProcessCodes ?? []) {
      // an imported record may lack the code: never splice(-1), which removes an unrelated last code
      const codeIndex = tieMatchUp.processCodes.lastIndexOf(substitutionProcessCode);
      if (codeIndex >= 0) tieMatchUp.processCodes.splice(codeIndex, 1);
    }

    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      matchUp: tieMatchUp,
      context: stack,
      drawDefinition,
      event,
    });
  }
}

function handleDoublesPairModification({
  inContextTieMatchUp,
  previousParticipantIds,
  dualMatchUpSide,
  tournamentRecord,
  participantId,
  stack,
}: {
  inContextTieMatchUp?: HydratedMatchUp;
  previousParticipantIds?: string[];
  dualMatchUpSide: Side;
  tournamentRecord: Tournament;
  participantId: string;
  stack: string;
}) {
  const tieMatchUpSide = inContextTieMatchUp?.sides?.find((side) => side.sideNumber === dualMatchUpSide?.sideNumber);
  const { participantId: pairParticipantId } = tieMatchUpSide ?? {};

  const pairParticipant =
    pairParticipantId &&
    getParticipants({
      participantFilters: { participantIds: [pairParticipantId] },
      tournamentRecord,
      withDraws: true,
    })?.participants?.[0];

  if (!pairParticipant) {
    return decorateResult({
      result: { error: PARTICIPANT_NOT_FOUND },
      stack,
    });
  }

  const individualParticipantIds: string[] =
    pairParticipant?.individualParticipantIds?.filter((currentId) => currentId !== participantId) ?? [];

  if (previousParticipantIds) individualParticipantIds.push(...previousParticipantIds);

  if (individualParticipantIds.length > 2) {
    return decorateResult({
      result: { error: INVALID_PARTICIPANT_IDS },
      stack,
    });
  }

  if (!pairParticipant.draws?.length) {
    return modifyOrDeleteUnattachedPair({
      individualParticipantIds,
      pairParticipantId,
      tournamentRecord,
      pairParticipant,
      stack,
    });
  }

  if (individualParticipantIds.length === 1) {
    return createReplacementPairIfNeeded({
      individualParticipantIds,
      tournamentRecord,
      stack,
    });
  }

  return undefined;
}

function modifyOrDeleteUnattachedPair({
  individualParticipantIds,
  pairParticipantId,
  tournamentRecord,
  pairParticipant,
  stack,
}: {
  individualParticipantIds: string[];
  pairParticipantId: string;
  tournamentRecord: Tournament;
  pairParticipant: HydratedParticipant;
  stack: string;
}) {
  if (individualParticipantIds.length) {
    pairParticipant.individualParticipantIds = individualParticipantIds;
    const result = modifyParticipant({
      participant: pairParticipant,
      pairOverride: true,
      tournamentRecord,
    });
    if (result.error) return decorateResult({ result, stack });
  } else {
    const result = deleteParticipants({
      participantIds: [pairParticipantId],
      tournamentRecord,
    });
    if (result.error) pushGlobalLog({ method: 'removeTieMatchUpParticipant', stage: 'cleanup', result });
  }
  return undefined;
}

function createReplacementPairIfNeeded({
  individualParticipantIds,
  tournamentRecord,
  stack,
}: {
  individualParticipantIds: string[];
  tournamentRecord: Tournament;
  stack: string;
}) {
  const { participant: existingParticipant } = getPairedParticipant({
    participantIds: individualParticipantIds,
    tournamentRecord,
  });
  if (!existingParticipant) {
    const newPairParticipant: Parameters<typeof addParticipant>[0]['participant'] = {
      participantRole: COMPETITOR,
      individualParticipantIds,
      participantType: PAIR,
    };
    const result = addParticipant({
      participant: newPairParticipant,
      pairOverride: true,
      tournamentRecord,
    });
    if (result.error) return decorateResult({ result, stack });
  }
  return undefined;
}

type RemoveTieMatchUpParticipantIdArgs = {
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  participantId: string;
  tieMatchUpId: string;
  event: Event;
};

export function removeTieMatchUpParticipantId(
  params: RemoveTieMatchUpParticipantIdArgs,
): ResultType & { modifiedLineUp?: LineUp } {
  const { tournamentRecord, drawDefinition, participantId, event } = params;
  const stack = 'removeTieMatchUpParticiapantId';

  if (!participantId) return decorateResult({ result: { error: MISSING_PARTICIPANT_ID }, stack });

  const matchUpContext = getTieMatchUpContext(params);
  if (matchUpContext.error) return matchUpContext;

  const { appliedPolicies } = getAppliedPolicies({
    tournamentRecord,
    drawDefinition,
    event,
  });

  const matchUpActionsPolicy =
    params.policyDefinitions?.[POLICY_TYPE_MATCHUP_ACTIONS] ??
    appliedPolicies?.[POLICY_TYPE_MATCHUP_ACTIONS] ??
    POLICY_MATCHUP_ACTIONS_DEFAULT[POLICY_TYPE_MATCHUP_ACTIONS];

  const substitutionProcessCodes = matchUpActionsPolicy?.processCodes?.substitution;

  const {
    inContextDualMatchUp,
    inContextTieMatchUp,
    relevantAssignments,
    collectionPosition,
    teamParticipants,
    collectionId,
    matchUpType,
    dualMatchUp,
    tieMatchUp,
    tieFormat,
  } = matchUpContext;

  if (!dualMatchUp) return decorateResult({ result: { error: MISSING_MATCHUP }, stack });

  const side = inContextTieMatchUp?.sides?.find(
    (side) =>
      side.participant?.participantId === participantId ||
      side.participant?.individualParticipantIds?.includes(participantId),
  );
  if (!side) return decorateResult({ result: { error: PARTICIPANT_NOT_FOUND }, stack });

  const scoringPolicy = params.policyDefinitions?.[POLICY_TYPE_SCORING] ?? appliedPolicies?.[POLICY_TYPE_SCORING];

  if (
    !side.substitutions?.length &&
    (checkScoreHasValue({ score: inContextTieMatchUp?.score }) || inContextTieMatchUp?.winningSide) &&
    scoringPolicy?.requireParticipantsForScoring !== false
  )
    return decorateResult({ result: { error: EXISTING_OUTCOME }, stack });

  const teamParticipantId = inContextDualMatchUp?.sides?.find(
    ({ sideNumber }) => sideNumber === side.sideNumber,
  )?.participantId;

  if (!teamParticipantId) return decorateResult({ result: { error: PARTICIPANT_NOT_FOUND }, stack });

  const participantToRemove = getParticipants({
    participantFilters: { participantIds: [participantId] },
    tournamentRecord,
  })?.participants?.[0];

  if (!participantToRemove) {
    return decorateResult({ result: { error: PARTICIPANT_NOT_FOUND }, stack });
  }

  if (matchUpType === SINGLES && participantToRemove.participantType === PAIR) {
    return decorateResult({ result: { error: INVALID_PARTICIPANT }, stack });
  }

  const participantIds =
    participantToRemove.participantType === INDIVIDUAL ? [participantId] : participantToRemove.individualParticipantIds;

  ensureSideLineUps({
    tournamentId: tournamentRecord.tournamentId,
    eventId: event.eventId,
    inContextDualMatchUp,
    drawDefinition,
    dualMatchUp,
    event,
  });

  let dualMatchUpSide = dualMatchUp.sides?.find(({ sideNumber }) => sideNumber === side.sideNumber);

  if (!dualMatchUpSide && (dualMatchUp.sides?.filter(({ lineUp }) => !lineUp).length || 0) < 2) {
    const drawPositionMap = teamParticipants?.map(({ participantId: teamParticipantId }) => ({
      drawPosition: relevantAssignments?.find((assignment) => assignment.participantId === teamParticipantId)
        ?.drawPosition,
      teamParticipantId,
    }));

    dualMatchUpSide = dualMatchUp.sides?.find(
      (side: any) =>
        drawPositionMap?.find(({ drawPosition }) => drawPosition === side.drawPosition)?.teamParticipantId ===
        teamParticipantId,
    );
  }

  if (!dualMatchUpSide) {
    return decorateResult({
      result: { error: PARTICIPANT_NOT_FOUND, context: { participantId } },
    });
  }

  const { modifiedLineUp, previousParticipantIds } = removeCollectionAssignments({
    collectionPosition,
    teamParticipantId,
    dualMatchUpSide,
    participantIds,
    drawDefinition,
    collectionId,
  });

  dualMatchUpSide.lineUp = modifiedLineUp;

  teamParticipantId &&
    tieFormat &&
    updateTeamLineUp({
      participantId: teamParticipantId,
      lineUp: modifiedLineUp,
      drawDefinition,
      tieFormat,
    });

  if (matchUpType === DOUBLES && participantToRemove.participantType === INDIVIDUAL) {
    const pairResult = handleDoublesPairModification({
      inContextTieMatchUp,
      previousParticipantIds,
      dualMatchUpSide,
      tournamentRecord,
      participantId,
      stack,
    });
    if (pairResult?.error) return pairResult;
  }

  if (side.substitutions?.length === 1) {
    removeSubstitutionProcessCodes({
      substitutionProcessCodes,
      inContextTieMatchUp,
      tournamentRecord,
      drawDefinition,
      tieMatchUp,
      stack,
      side,
      event,
    });
  }

  modifyMatchUpNotice({
    tournamentId: tournamentRecord?.tournamentId,
    matchUp: dualMatchUp,
    context: stack,
    drawDefinition,
    event,
  });

  return { ...SUCCESS, modifiedLineUp };
}
