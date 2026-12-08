import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import type { OutcomeContext } from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { MISSING_PARTICIPANT_ID } from '@Constants/errorConditionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DRAW } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import type { QualifierOutcome } from './placeQualifier';
import { ResultType } from '@Types/factoryTypes';

export function replaceQualifier(params: OutcomeContext): ResultType & { qualifierReplaced?: boolean } {
  let qualifierReplaced;
  const { inContextDrawMatchUps, drawDefinition } = params;

  const winnerTargetLink = params.targetData.targetLinks?.winnerTargetLink;

  // a qualifying structure that does not feed the main DRAW (or feeds nothing) has nothing to change there
  if (winnerTargetLink?.target.feedProfile !== DRAW) return { ...SUCCESS, qualifierReplaced };

  const refusal = qualifierReplacementRefusal(params);
  if (refusal) return refusal;
  const { previousWinningParticipantId, newWinningParticipantId } = qualifierSidesOf(params);

  const mainDrawTargetMatchUp = inContextDrawMatchUps.find(
    (m: HydratedMatchUp) =>
      m.structureId === winnerTargetLink.target.structureId &&
      m.roundNumber === winnerTargetLink.target.roundNumber &&
      // a target without hydrated sides holds no placed qualifier
      m.sides?.some(({ participantId }: HydratedSide) => participantId === previousWinningParticipantId),
  );
  if (mainDrawTargetMatchUp?.matchUpStatus === TO_BE_PLAYED) {
    // prevoius winningSide participant was placed in MAIN
    const downstream = getTargetsDownstream({
      matchUpId: mainDrawTargetMatchUp.matchUpId,
      inContextDrawMatchUps,
      drawDefinition,
    });
    if (downstream.error) return decorateResult({ result: downstream, stack: 'replaceQualifier' });
    if (!downstream.activeDownstream) {
      const { structure } = findStructure({
        structureId: mainDrawTargetMatchUp.structureId,
        drawDefinition,
      });
      const positionAssignments = getPositionAssignments({
        structure,
      }).positionAssignments;
      for (const positionAssignment of positionAssignments ?? []) {
        if (positionAssignment.participantId === previousWinningParticipantId) {
          positionAssignment.participantId = newWinningParticipantId;

          // update positionAssignments on structure
          if (structure && 'positionAssignments' in structure && structure.positionAssignments) {
            structure.positionAssignments = positionAssignments;
          } else if (structuresOf(structure)) {
            const assignmentMap = Object.assign(
              {},
              ...(positionAssignments ?? []).map((assignment) => ({
                [assignment.drawPosition]: assignment.participantId,
              })),
            );
            for (const subStructure of structuresOf(structure) ?? []) {
              positionAssignmentsOf(subStructure)?.forEach(
                (assignment) => (assignment.participantId = assignmentMap[assignment.drawPosition]),
              );
            }
          }

          modifyPositionAssignmentsNotice({
            tournamentId: params.tournamentRecord?.tournamentId,
            event: params.event,
            drawDefinition,
            structure,
          });
          qualifierReplaced = true;
        }
      }
    }
  }

  return { ...SUCCESS, qualifierReplaced };
}

function qualifierSidesOf({ inContextMatchUp, winningSide }: QualifierOutcome) {
  const sides: HydratedSide[] = inContextMatchUp?.sides ?? [];
  const previousSide = sides.find(({ sideNumber }) => sideNumber !== winningSide);
  const newSide = sides.find(({ sideNumber }) => sideNumber === winningSide);
  return {
    previousWinningParticipantId: previousSide?.participantId,
    newWinningParticipantId: newSide?.participantId,
  };
}

/**
 * Replacing a placed qualifier swaps the previous winner for the new one: both must be identified participants, or the
 * MAIN seat would be matched against, or handed to, nobody. Asked before the outcome is written, and again here.
 */
export function qualifierReplacementRefusal(params: QualifierOutcome): ResultType | undefined {
  const winnerTargetLink = params.targetData?.targetLinks?.winnerTargetLink;
  if (winnerTargetLink?.target?.feedProfile !== DRAW) return undefined;
  const { previousWinningParticipantId, newWinningParticipantId } = qualifierSidesOf(params);
  if (previousWinningParticipantId && newWinningParticipantId) return undefined;
  return decorateResult({
    info: 'replacing a qualifier needs both the previous and the new winner',
    result: { error: MISSING_PARTICIPANT_ID },
    stack: 'replaceQualifier',
  });
}
