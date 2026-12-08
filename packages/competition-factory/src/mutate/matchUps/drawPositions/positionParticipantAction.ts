import { conditionallyDisableLinkPositioning } from '@Mutate/drawDefinitions/positionGovernor/conditionallyDisableLinkPositioning';
import { addPositionActionTelemetry } from '@Mutate/drawDefinitions/positionGovernor/addPositionActionTelemetry';
import { dueParticipantRefusal, reservedSeatRefusal } from '@Query/drawDefinition/positionActionRefusal';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { heldByeSeatRefusal } from '@Query/drawDefinition/heldByeSeatRefusal';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { advanceDrawPosition } from './assignDrawPositionBye';
import { assignDrawPosition } from './positionAssignment';
import { findStructure } from '@Acquire/findStructure';
import { clearDrawPosition } from './positionClear';
import {
  drawPositionAssignmentRefusal,
  placementStructureId,
} from '@Query/drawDefinition/drawPositionAssignmentRefusal';

import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import type { MatchUpsMap, PolicyDefinitions } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

// constants
import { MISSING_DRAW_DEFINITION, MISSING_PARTICIPANT_ID } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type PositionParticipantActionArgs = {
  /** the attribute naming the placed participant in the position action telemetry */
  participantIdAttributeName?: string;
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition?: DrawDefinition;
  isQualifierPosition?: boolean;
  tournamentRecord?: Tournament;
  positionActionName: string;
  matchUpsMap?: MatchUpsMap;
  participantId?: string;
  drawPosition: number;
  structureId: string;
  event?: Event;
};

export function positionParticipantAction(params: PositionParticipantActionArgs) {
  const {
    participantIdAttributeName = 'participantId',
    isQualifierPosition,
    positionActionName,
    tournamentRecord,
    drawDefinition,
    participantId,
    drawPosition,
    event,
  } = params;

  const stack = 'positionParticipantAction';

  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  // a placement names its participant, whatever the seat holds. `drawPositionAssignmentRefusal` does not ask a
  // qualifier's placement for one, so a qualifier placement naming no one cleared a BYE seat and placed no one there
  // (found by randomized testing)
  if (!participantId) return decorateResult({ result: { error: MISSING_PARTICIPANT_ID }, stack });

  // a round robin group's seat is asked and placed through the group's container
  const structureId = params.structureId
    ? placementStructureId({ drawDefinition, drawPosition, structureId: params.structureId })
    : params.structureId;

  const appliedPolicies =
    getAppliedPolicies({
      tournamentRecord,
      drawDefinition,
      event,
    }).appliedPolicies ?? {};

  let { inContextDrawMatchUps, matchUpsMap } = params;

  if (!matchUpsMap) {
    matchUpsMap = getMatchUpsMap({ drawDefinition });
    Object.assign(params, { matchUpsMap });
  }

  if (!inContextDrawMatchUps) {
    ({ matchUps: inContextDrawMatchUps } = getAllDrawMatchUps({
      inContext: true,
      drawDefinition,
      matchUpsMap,
    }));
    Object.assign(params, { inContextDrawMatchUps });
  }

  const { positionAssignments } = getPositionAssignments({
    drawDefinition,
    structureId,
  });
  const positionAssignment = positionAssignments?.find((assignment) => assignment.drawPosition === drawPosition);

  // a BYE whose opponent has played on from it is not replaced (`heldByeSeatRefusal`)
  const held =
    positionAssignment?.bye &&
    heldByeSeatRefusal({ drawPositions: [drawPosition], drawDefinition, structureId, stack });
  if (held) return held;

  // a seat a matchUp not yet decided still owes is not filled by hand, where its arrival would then be refused; the
  // placement disables the seat's own links outside a first-stage MAIN or QUALIFYING structure
  const placedStructure = findStructure({ drawDefinition, structureId }).structure;
  const reserved =
    !isQualifierPosition &&
    reservedSeatRefusal({
      disablesSeat: !(
        ['MAIN', 'QUALIFYING'].includes(placedStructure?.stage as string) && placedStructure?.stageSequence === 1
      ),
      // read in context from a draw definition that is present, so the draw's matchUps are listed
      inContextDrawMatchUps: () => inContextDrawMatchUps ?? [],
      placing: 'PARTICIPANT',
      drawDefinition,
      drawPosition,
      structureId,
      stack,
    });
  if (reserved) return reserved;
  const due =
    !isQualifierPosition &&
    dueParticipantRefusal({
      // read in context from a draw definition that is present, so the draw's matchUps are listed
      inContextDrawMatchUps: () => inContextDrawMatchUps ?? [],
      drawDefinition,
      participantId,
      structureId,
      stack,
    });
  if (due) return due;

  if (positionAssignment?.participantId) {
    const removedParticipantId = positionAssignment.participantId;
    const result = assignDrawPosition({
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      participantId,
      drawPosition,
      structureId,
      matchUpsMap,
      event,
    });
    if (!result.success) {
      return decorateResult({ result, stack });
    }
    return successNotice({ appliedPolicies, drawDefinition, removedParticipantId });
  }

  /**
   * A BARE QUALIFIER PLACEHOLDER IS NOT CLEARED BEFORE THE QUALIFIER IS PLACED.
   *
   * The clear exists to withdraw what the seat holds — a BYE, or a participant the branch above
   * did not catch. A seat marked `qualifier` and holding nobody has nothing to withdraw, and
   * clearing it anyway walked `positionClear` over the seat's matchUp, which collapses a matchUp
   * to TO_BE_PLAYED: an exit a director had recorded there — a WALKOVER awarded to the qualifier
   * still to come, the case `exitAwardable` admits by name — was wiped by the arrival of the very
   * qualifier it was awarded to, who then sat in a TO_BE_PLAYED first round instead of advancing.
   * Placing the qualifier first and recording the walkover second kept it. Measured 2026-10-01
   * (assessment G3); `qualifierArrivesIntoStandingExit.test.ts`.
   */
  const placeholderOnly = !!positionAssignment && !positionAssignment.bye && !positionAssignment.participantId;

  // The seat is emptied before the participant is placed; a placement that would be refused is refused
  // FIRST, so the refusal leaves the BYE (and everything clearing it rewrites) where it was.
  const refusal = drawPositionAssignmentRefusal({
    isQualifierPosition,
    tournamentRecord,
    drawDefinition,
    participantId,
    drawPosition,
    structureId,
    event,
  });
  if (refusal) return decorateResult({ result: refusal, stack });

  const result = placeholderOnly
    ? { ...SUCCESS, participantId: undefined }
    : clearDrawPosition({
        inContextDrawMatchUps,
        // a loser seat emptied beside a BYE goes on as generation places it (`carryEmptiedSeatPastBye`)
        advanceDrawPosition,
        tournamentRecord,
        drawDefinition,
        drawPosition,
        structureId,
        matchUpsMap,
        event,
      });
  if (result.error) return decorateResult({ result, stack });
  const removedParticipantId = result.participantId;

  const assignResult = assignDrawPosition({
    inContextDrawMatchUps,
    isQualifierPosition,
    tournamentRecord,
    drawDefinition,
    participantId,
    drawPosition,
    structureId,
    matchUpsMap,
    event,
  });
  if (!assignResult.success) return decorateResult({ result: assignResult, stack });

  return successNotice({ appliedPolicies, drawDefinition, removedParticipantId });

  function successNotice({
    appliedPolicies,
    drawDefinition,
    removedParticipantId,
  }: {
    appliedPolicies: PolicyDefinitions;
    drawDefinition: DrawDefinition;
    removedParticipantId?: string;
  }) {
    const { structure } = findStructure({ drawDefinition, structureId });
    conditionallyDisableLinkPositioning({
      drawPositions: [drawPosition],
      structure,
    });
    const positionAction = {
      [participantIdAttributeName]: participantId,
      name: positionActionName,
      drawPosition,
      structureId,
    };

    addPositionActionTelemetry({ appliedPolicies, drawDefinition, positionAction });

    return decorateResult({
      context: { removedParticipantId },
      result: { ...SUCCESS },
      stack,
    });
  }
}
