import { byeTargetsHoldScheduling } from '@Query/matchUps/scheduling/byeTargetScheduling';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { luckyDrawByeLimitReached } from '@Query/drawDefinition/isLuckyBasedDraw';
import { getNumericSeedValue } from '@Query/drawDefinition/getNumericSeedValue';
import { getNextSeedBlock } from '@Query/drawDefinition/seedGetter';
import { getParticipantId } from '@Functions/global/extractors';
import { getDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { definedAttributes } from '@Tools/definedAttributes';
import { findStructure } from '@Acquire/findStructure';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { unique } from '@Tools/arrays';

// constants and types
import type { DrawDefinition, Event, PositionAssignment, SeedAssignment } from '@Types/tournamentTypes';
import { PolicyDefinitions, SeedingProfile } from '@Types/factoryTypes';
import { POLICY_TYPE_SEEDING } from '@Constants/policyConstants';
import { HydratedParticipant } from '@Types/hydrated';
import { PositionAction } from './actionPolicyUtils';
import { TEAM } from '@Constants/eventConstants';
import {
  ASSIGN_BYE,
  ASSIGN_BYE_METHOD,
  ASSIGN_PARTICIPANT,
  ASSIGN_PARTICIPANT_METHOD,
} from '@Constants/positionActionConstants';

type GetValidAssignmentActionsArgs = {
  tournamentParticipants?: HydratedParticipant[];
  positionAssignments: PositionAssignment[];
  positionSourceStructureIds: string[];
  unassignedParticipantIds: (string | undefined)[];
  appliedPolicies?: PolicyDefinitions;
  possiblyDisablingAction?: boolean;
  provisionalPositioning?: boolean;
  isWinRatioFedStructure?: boolean | number;
  seedingProfile?: SeedingProfile;
  returnParticipants?: boolean;
  drawDefinition: DrawDefinition;
  isByePosition?: boolean;
  /** a BYE here would meet a BYE across a WINNER link, or take a seat reserved for an arrival (`positionActions`) */
  byeWithheld?: boolean;
  drawPosition: number;
  structureId: string;
  event?: Event;
};
export function getValidAssignmentActions({
  positionSourceStructureIds,
  unassignedParticipantIds,
  possiblyDisablingAction,
  provisionalPositioning,
  tournamentParticipants,
  isWinRatioFedStructure,
  positionAssignments,
  returnParticipants,
  appliedPolicies,
  drawDefinition,
  seedingProfile,
  isByePosition,
  byeWithheld,
  drawPosition,
  structureId,
  event,
}: GetValidAssignmentActionsArgs) {
  const { drawId } = drawDefinition;
  const validAssignmentActions: PositionAction[] = [];

  let unplacedSeedParticipantIds: (string | undefined)[] | undefined,
    unplacedSeedAssignments,
    unfilledPositions: number[] = [];

  const ignoreSeedPositions = appliedPolicies?.[POLICY_TYPE_SEEDING]?.validSeedPositions?.ignore;

  if (!ignoreSeedPositions) {
    const result = getNextSeedBlock({
      provisionalPositioning,
      returnAllProxies: true,
      randomize: true,
      drawDefinition,
      seedingProfile,
      structureId,
      event,
    });
    ({ unplacedSeedParticipantIds, unplacedSeedAssignments, unfilledPositions } = result);
  }

  // if there are no unfilledPositions for available seeds then return all unfilled positions
  if (!unfilledPositions?.length) {
    unfilledPositions = positionAssignments
      .filter((assignment) => !assignment.participantId && !assignment.bye && !assignment.qualifier)
      .map((assignment) => assignment.drawPosition);
  }

  // a lucky-based draw holds at most one BYE: a second is refused (LUCKY_DRAW_BYE_LIMIT), so it is not offered
  const luckyByeLimitReached = luckyDrawByeLimitReached({
    drawType: drawDefinition.drawType,
    positionAssignments,
    drawPosition,
  });
  if (!isByePosition && !luckyByeLimitReached && !byeWithheld) {
    validAssignmentActions.push({
      payload: {
        drawId,
        structureId,
        drawPosition,
        isPositionAction: true,
        ...byeSchedulingDecision({ drawDefinition, structureId, drawPosition }),
      },
      willDisableLinks: possiblyDisablingAction,
      method: ASSIGN_BYE_METHOD,
      type: ASSIGN_BYE,
    });
  }

  if (isWinRatioFedStructure && ignoreSeedPositions) {
    const assignedParticipantIds = positionAssignments.map((assignment) => assignment.participantId).filter(Boolean);

    const matchUpFilters = { structureIds: positionSourceStructureIds };
    const { completedMatchUps } = getDrawMatchUps({
      inContext: true,
      matchUpFilters,
      drawDefinition,
    });

    const availableParticipantIds = unique(
      (completedMatchUps ?? [])
        // filter completedMatchUps to exclude SINGLES/DOUBLES for TEAM events
        .filter(({ matchUpType }) => event?.eventType !== TEAM || matchUpType === TEAM)
        ?.map(({ sides }) => sides?.map(getParticipantId))
        .flat()
        .filter((participantId) => participantId && !assignedParticipantIds.includes(participantId)),
    );

    const participantsAvailable = returnParticipants
      ? tournamentParticipants
          ?.filter((participant) => availableParticipantIds?.includes(participant.participantId))
          .map((participant) => makeDeepCopy(participant, undefined, true))
      : undefined;

    participantsAvailable?.forEach((participant) => {
      const entry = (drawDefinition.entries ?? []).find((entry) => entry.participantId === participant.participantId);
      participant.entryPosition = entry?.entryPosition;
    });
    if (participantsAvailable?.length) {
      validAssignmentActions.push(
        definedAttributes({
          payload: { drawId, structureId, drawPosition },
          willDisableLinks: possiblyDisablingAction,
          method: ASSIGN_PARTICIPANT_METHOD,
          type: ASSIGN_PARTICIPANT,
          availableParticipantIds,
          participantsAvailable,
        }),
      );
    }
    return { validAssignmentActions };
  }

  if (unfilledPositions.includes(drawPosition) || isByePosition) {
    let availableParticipantIds;

    if (unplacedSeedAssignments?.length) {
      // return any valid seedAssignments
      const validToAssign = unplacedSeedAssignments.filter((seedAssignment) =>
        unplacedSeedParticipantIds?.includes(seedAssignment.participantId),
      );

      validToAssign.sort(validAssignmentsSort);
      availableParticipantIds = validToAssign.map((assignment) => assignment.participantId);
    } else {
      // otherwise look for any unplaced entries
      availableParticipantIds = unassignedParticipantIds;
    }

    // add structureId and drawPosition to the payload so the client doesn't need to discover
    const participantsAvailable = returnParticipants
      ? tournamentParticipants
          ?.filter((participant) => availableParticipantIds.includes(participant.participantId))
          .map((participant) => makeDeepCopy(participant, undefined, true))
      : undefined;
    if (participantsAvailable?.length) {
      validAssignmentActions.push(
        definedAttributes({
          payload: { drawId, structureId, drawPosition },
          willDisableLinks: possiblyDisablingAction,
          method: ASSIGN_PARTICIPANT_METHOD,
          type: ASSIGN_PARTICIPANT,
          availableParticipantIds,
          participantsAvailable,
        }),
      );
    }
  }

  return { validAssignmentActions };
}

type SortableSeed = Partial<Pick<SeedAssignment, 'seedNumber' | 'seedValue'>> & Pick<PositionAssignment, 'bye'>;

function validAssignmentsSort(a: SortableSeed, b: SortableSeed) {
  if (a.bye) return -1;
  if (getNumericSeedValue(a.seedValue) < getNumericSeedValue(b.seedValue) || (a.seedValue && !b.seedValue)) return -1;
  return (a.seedNumber || 0) - (b.seedNumber || 0);
}

/**
 * The operator's decision a BYE offer needs before it can be sent.
 *
 * A BYE at a seat whose matchUp holds a court or a time is refused `MATCHUP_HAS_SCHEDULING` until the caller says
 * whether the placement is kept (`preserveScheduling: true`) or released (`false`). The offer at such a seat carries
 * `preserveScheduling: undefined`, a placeholder in the way `ADD_PENALTY` carries `penaltyCode: undefined`: the client
 * asks the operator and fills it in. The question is the writer's own (`byeTargetsHoldScheduling`), asked of the
 * structure the payload names, so the placeholder appears exactly where sending the payload unchanged is refused.
 */
function byeSchedulingDecision({
  drawDefinition,
  structureId,
  drawPosition,
}: {
  drawDefinition: DrawDefinition;
  structureId: string;
  drawPosition: number;
}) {
  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return {};
  const { matchUps } = getAllStructureMatchUps({
    matchUpFilters: { isCollectionMatchUp: false },
    drawDefinition,
    structure,
  });
  return byeTargetsHoldScheduling({ structure, matchUps, drawPosition }) ? { preserveScheduling: undefined } : {};
}
