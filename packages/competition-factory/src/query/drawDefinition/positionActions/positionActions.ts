import { getSourceStructureIdsAndRelevantLinks } from '@Query/structure/getSourceStructureIdsAndRelevantLinks';
import { arrivedRemovalRefusal, standingByeRefusal } from '@Query/drawDefinition/positionActionRefusal';
import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { isLuckyBasedDraw, luckyDrawByeLimitReached } from '@Query/drawDefinition/isLuckyBasedDraw';
import { findParticipantSeedAssignment } from '@Query/structure/findParticipantSeedAssignment';
import { getAssignedParticipantIds } from '@Query/drawDefinition/getAssignedParticipantIds';
import { getStructureSeedAssignments } from '@Query/structure/getStructureSeedAssignments';
import { getValidQualifierPlaceholderAction } from './getValidQualifierPlaceholderAction';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { getValidModifyAssignedPairAction } from './getValidModifyAssignedPairAction';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { isEntryStructure } from '@Helpers/drawTopology/entryStructure';
import { matchUpActions } from '@Query/drawDefinition/matchUpActions/matchUpActions';
import { getEventScopedRecord } from '@Query/participants/getEventScopedRecord';
import { isCompletedStructure } from '@Query/drawDefinition/structureActions';
import { seatRemovalRefusal } from '@Query/drawDefinition/seatRemovalRefusal';
import { byeBesideByeAcrossWinnerLink } from './byeBesideByeAcrossWinnerLink';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { getValidSeedCascadeAction } from './getValidSeedCascadeAction';
import { getValidLuckyLosersAction } from './getValidLuckyLoserAction';
import { isValidSeedPosition } from '@Query/drawDefinition/seedGetter';
import { getValidAlternatesAction } from './getValidAlternatesAction';
import { getValidQualifiersAction } from './getValidQualifiersAction';
import { getParticipants } from '@Query/participants/getParticipants';
import { getValidAssignmentActions } from './participantAssignments';
import { getStageEntries } from '@Query/drawDefinition/stageGetter';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getValidSwapAction } from './getValidSwapAction';
import { byeAtReservedSeat } from './byeAtReservedSeat';
import { findStructure } from '@Acquire/findStructure';
import { unique } from '@Tools/arrays';
import {
  activePositionsCheck,
  getEnabledStructures,
  getPolicyActions,
  isAvailableAction,
  MatchUpAction,
  POSITION_ACTION,
  PositionAction,
} from './actionPolicyUtils';

// constants and types
import { INVALID_DRAW_POSITION, MISSING_DRAW_POSITION, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { CONSOLATION, MAIN, POSITION, QUALIFYING, WIN_RATIO } from '@Constants/drawDefinitionConstants';
import { DIRECT_ENTRY_STATUSES, WITHDRAWN } from '@Constants/entryStatusConstants';
import { PolicyDefinitions, MatchUpsMap, ResultType } from '@Types/factoryTypes';
import type { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import { PAIR } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  ADD_NICKNAME_METHOD,
  ADD_NICKNAME,
  ADD_PENALTY_METHOD,
  ADD_PENALTY,
  ALTERNATE_PARTICIPANT,
  ASSIGN_BYE,
  ASSIGN_PARTICIPANT,
  LUCKY_PARTICIPANT,
  REMOVE_ASSIGNMENT_METHOD,
  REMOVE_ASSIGNMENT,
  SEED_VALUE_METHOD,
  SEED_VALUE,
  SWAP_PARTICIPANTS,
  WITHDRAW_PARTICIPANT_METHOD,
  WITHDRAW_PARTICIPANT,
  QUALIFYING_PARTICIPANT,
  ASSIGN_QUALIFIER,
  MODIFY_PAIR_ASSIGNMENT,
  REMOVE_SEED,
  REMOVE_SEED_METHOD,
  SEED_CASCADE,
} from '@Constants/positionActionConstants';
import type {
  DrawDefinition,
  Entry,
  Event,
  MatchUp,
  Participant,
  PositionAssignment,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';

type ActionBuilders = {
  getValidModifyAssignedPairAction: typeof getValidModifyAssignedPairAction;
  getValidAssignmentActions: typeof getValidAssignmentActions;
  getValidAlternatesAction: typeof getValidAlternatesAction;
  getValidLuckyLosersAction: typeof getValidLuckyLosersAction;
  getValidQualifiersAction: typeof getValidQualifiersAction;
  getValidSwapAction: typeof getValidSwapAction;
  activePositionsCheck: typeof activePositionsCheck;
};
type ActionList = Pick<RemoveAssignmentActionsArgs, 'validActions' | 'policyActions'>;
type ActionBuilderArgs<K extends keyof ActionBuilders> = ActionList &
  Pick<ActionBuilders, K> &
  Parameters<ActionBuilders[K]>[0];

type PositionActionsArgs = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  tournamentParticipants?: Participant[];
  policyDefinitions?: PolicyDefinitions;
  provisionalPositioning?: boolean;
  tournamentRecord?: Tournament;
  returnParticipants?: boolean;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  drawPosition: number;
  structureId: string;
  matchUpId?: string;
  event?: Event;
};

/**
 * Calculates the valid actions for a draw position based on the provided parameters.
 */
// Helper functions to reduce complexity
function getUnassignedParticipantIds(stageEntries: Entry[], stageAssignedParticipantIds: (string | undefined)[]) {
  // an entry without a participantId has no one to assign, so it is never offered
  return stageEntries
    .filter((entry) => entry.participantId && !stageAssignedParticipantIds.includes(entry.participantId))
    .map((entry) => entry.participantId);
}

function addAssignmentActions({
  validActions,
  policyActions,
  isActiveDrawPosition,
  positionAssignments,
  disablePlacementActions,
  positionAssignment,
  isByePosition,
  byeWithheld,
  getValidAssignmentActions,
  positionSourceStructureIds,
  unassignedParticipantIds,
  possiblyDisablingAction,
  isWinRatioFedStructure,
  tournamentParticipants,
  returnParticipants,
  appliedPolicies,
  drawDefinition,
  drawPosition,
  structureId,
  event,
}: ActionBuilderArgs<'getValidAssignmentActions'> & {
  isActiveDrawPosition: boolean;
  disablePlacementActions: boolean | 0;
  positionAssignment?: PositionAssignment;
}) {
  if (
    isAvailableAction({ policyActions, action: ASSIGN_PARTICIPANT }) &&
    !isActiveDrawPosition &&
    positionAssignments &&
    !disablePlacementActions &&
    (!positionAssignment || isByePosition)
  ) {
    const { validAssignmentActions } = getValidAssignmentActions({
      positionSourceStructureIds,
      unassignedParticipantIds,
      possiblyDisablingAction,
      isWinRatioFedStructure,
      tournamentParticipants,
      positionAssignments,
      returnParticipants,
      appliedPolicies,
      drawDefinition,
      isByePosition,
      byeWithheld,
      drawPosition,
      structureId,
      event,
    });
    validAssignmentActions?.forEach((action) => validActions.push(action));
  }
}

function addQualifyingActions({
  validActions,
  policyActions,
  isActiveDrawPosition,
  getValidQualifiersAction,
  drawPositionInitialRounds,
  tournamentParticipants,
  positionAssignments,
  returnParticipants,
  appliedPolicies,
  drawDefinition,
  drawPosition,
  structureId,
  drawId,
}: ActionBuilderArgs<'getValidQualifiersAction'> & { isActiveDrawPosition: boolean }) {
  if (isAvailableAction({ policyActions, action: QUALIFYING_PARTICIPANT }) && !isActiveDrawPosition) {
    const { validAssignmentActions } = getValidQualifiersAction({
      drawPositionInitialRounds,
      tournamentParticipants,
      positionAssignments,
      returnParticipants,
      appliedPolicies,
      drawDefinition,
      drawPosition,
      structureId,
      drawId,
    });
    validAssignmentActions?.forEach((action) => validActions.push(action));
  }

  if (isAvailableAction({ policyActions, action: ASSIGN_QUALIFIER }) && !isActiveDrawPosition && positionAssignments) {
    const { validQualifierPlaceholderAction } = getValidQualifierPlaceholderAction({
      drawPositionInitialRounds,
      positionAssignments,
      drawDefinition,
      drawPosition,
      structureId,
      drawId,
    });
    if (validQualifierPlaceholderAction) validActions.push(validQualifierPlaceholderAction);
  }
}

type RemoveAssignmentActionsArgs = {
  inContextDrawMatchUps: () => HydratedMatchUp[];
  tournamentRecord?: Tournament;
  event?: Event;
  positionAssignment?: PositionAssignment;
  isLuckyDrawAdvancedPosition: boolean;
  drawDefinition: DrawDefinition;
  structure: Structure;
  luckyByeLimitReached: boolean;
  validActions: PositionAction[];
  policyActions: ReturnType<typeof getPolicyActions>['policyActions'];
  isActiveDrawPosition: boolean;
  drawId: string;
  structureId: string;
  drawPosition: number;
  possiblyDisablingAction: boolean;
  isByePosition: boolean;
  byeWithheld: boolean;
};

function addRemoveAssignmentActions({
  isLuckyDrawAdvancedPosition,
  inContextDrawMatchUps,
  tournamentRecord,
  event,
  luckyByeLimitReached,
  positionAssignment,
  drawDefinition,
  structure,
  validActions,
  policyActions,
  isActiveDrawPosition,
  drawId,
  structureId,
  drawPosition,
  possiblyDisablingAction,
  isByePosition,
  byeWithheld,
}: RemoveAssignmentActionsArgs) {
  if (isAvailableAction({ policyActions, action: REMOVE_ASSIGNMENT }) && !isActiveDrawPosition) {
    // a participant a result that still stands sent here is neither removed nor withdrawn until it is cleared; the
    // writer refuses both (`arrivedRemovalRefusal`), but accepts a replacement with a BYE (a declined consolation)
    const arrived = !!arrivedRemovalRefusal({
      stack: 'positionActions',
      inContextDrawMatchUps,
      drawDefinition,
      drawPosition,
      structure,
    });
    // a BYE whose feeder sends nobody stands: the writer refuses its removal (`standingByeRefusal`). Found by randomized
    // testing: FIRST_MATCH_LOSER_CONSOLATION with every round-one result, a consolation BYE offered for REMOVE
    const standing =
      !arrived &&
      !!standingByeRefusal({
        seat: positionAssignment,
        stack: 'positionActions',
        inContextDrawMatchUps,
        tournamentRecord,
        drawDefinition,
        structureId,
        event,
      });
    if (!arrived && !standing) {
      validActions.push({
        type: REMOVE_ASSIGNMENT,
        method: REMOVE_ASSIGNMENT_METHOD,
        payload: { drawId, structureId, drawPosition },
        willDisableLinks: possiblyDisablingAction,
      });
    }

    // a withdrawal needs an entry to withdraw: a BYE is nobody's (`seatRemovalRefusal`)
    const withdrawable = !arrived && !seatRemovalRefusal({ seat: positionAssignment, entryStatus: WITHDRAWN });
    if (withdrawable && !isLuckyDrawAdvancedPosition) {
      validActions.push({
        type: WITHDRAW_PARTICIPANT,
        method: WITHDRAW_PARTICIPANT_METHOD,
        payload: { drawId, structureId, drawPosition },
        willDisableLinks: possiblyDisablingAction,
      });
    }

    // a lucky-based draw holds at most one BYE: a second is refused (LUCKY_DRAW_BYE_LIMIT), so it is not offered;
    // nor is a BYE beside a BYE across a WINNER link, or at a seat reserved for an arrival (`byeWithheld`)
    const byeAllowed = !isByePosition && !isLuckyDrawAdvancedPosition && !luckyByeLimitReached && !byeWithheld;
    if (isAvailableAction({ policyActions, action: ASSIGN_BYE }) && byeAllowed) {
      validActions.push({
        type: ASSIGN_BYE,
        method: REMOVE_ASSIGNMENT_METHOD,
        payload: { drawId, structureId, drawPosition, replaceWithBye: true },
        willDisableLinks: possiblyDisablingAction,
      });
    }
  }
}

function addSeedActions({
  validActions,
  policyActions,
  activePositionsCheck,
  activePositionOverrides,
  playedDrawPositions,
  drawDefinition,
  structureId,
  drawPosition,
  structure,
  isByePosition,
  participantId,
  participant,
  drawId,
}: ActionList &
  Pick<ActionBuilders, 'activePositionsCheck'> &
  Pick<PositionActionsArgs, 'drawDefinition' | 'drawPosition' | 'structureId'> & {
    activePositionOverrides: string[];
    playedDrawPositions: number[];
    structure: Structure;
    isByePosition: boolean;
    participantId?: string;
    participant?: HydratedParticipant;
    drawId: string;
  }) {
  const validToAssignSeed = isEntryStructure(structure);

  if (
    !isByePosition &&
    activePositionsCheck({
      activePositionOverrides,
      playedDrawPositions,
      action: SEED_VALUE,
    }) &&
    isAvailableAction({ policyActions, action: SEED_VALUE }) &&
    isValidSeedPosition({ drawDefinition, structureId, drawPosition }) &&
    validToAssignSeed
  ) {
    const { seedAssignments } = getStructureSeedAssignments({
      returnAllProxies: true,
      drawDefinition,
      structure,
    });
    const { seedNumber, seedValue } =
      seedAssignments?.find((assignment) => assignment.participantId === participantId) ?? {};

    validActions.push({
      type: SEED_VALUE,
      method: SEED_VALUE_METHOD,
      participant,
      seedNumber,
      payload: {
        drawId,
        structureId,
        participantId,
        seedValue,
      },
    });
  }

  // a seat whose participant holds no seed assignment has no seed to remove: `removeSeededParticipant` refuses it
  // (NOT_FOUND) by the same lookup, so it is not offered
  const seeded = !!participantId && !!findParticipantSeedAssignment({ structure, participantId });
  if (
    seeded &&
    !isByePosition &&
    activePositionsCheck({
      activePositionOverrides,
      playedDrawPositions,
      action: REMOVE_SEED,
    }) &&
    isAvailableAction({ policyActions, action: REMOVE_SEED }) &&
    isValidSeedPosition({ drawDefinition, structureId, drawPosition }) &&
    validToAssignSeed
  ) {
    const { seedAssignments } = getStructureSeedAssignments({
      returnAllProxies: true,
      drawDefinition,
      structure,
    });
    const { seedNumber } = seedAssignments?.find((assignment) => assignment.participantId === participantId) ?? {};

    validActions.push({
      method: REMOVE_SEED_METHOD,
      type: REMOVE_SEED,
      participant,
      seedNumber,
      payload: {
        participantId,
        structureId,
        drawId,
      },
    });
  }
}

function addPenaltyAndNicknameActions({
  validActions,
  policyActions,
  isByePosition,
  participantId,
  participant,
  drawId,
}: ActionList & { isByePosition: boolean; participantId?: string; participant?: HydratedParticipant; drawId: string }) {
  if (!isByePosition && participantId) {
    if (isAvailableAction({ policyActions, action: ADD_PENALTY })) {
      const addPenaltyAction = {
        type: ADD_PENALTY,
        method: ADD_PENALTY_METHOD,
        participant,
        payload: {
          penaltyCode: undefined,
          penaltyType: undefined,
          participantIds: [],
          notes: undefined,
          drawId,
        },
      };
      validActions.push(addPenaltyAction);
    }
    if (isAvailableAction({ policyActions, action: ADD_NICKNAME })) {
      const addNicknameAction = {
        type: ADD_NICKNAME,
        method: ADD_NICKNAME_METHOD,
        participant,
        payload: {
          participantId,
          otherName: undefined,
        },
      };
      validActions.push(addNicknameAction);
    }
  }
}

function addSwapAction({
  validActions,
  policyActions,
  getValidSwapAction,
  activePositionOverrides,
  possiblyDisablingAction,
  tournamentParticipants,
  inactiveDrawPositions,
  heldByeDrawPositions,
  activeDrawPositions,
  positionAssignments,
  returnParticipants,
  byeDrawPositions,
  drawDefinition,
  isByePosition,
  drawPosition,
  structureId,
  structure,
  drawId,
}: ActionBuilderArgs<'getValidSwapAction'> & { activePositionOverrides: string[] }) {
  if (isAvailableAction({ policyActions, action: SWAP_PARTICIPANTS })) {
    const { validSwapAction } = getValidSwapAction({
      // a policy's `activePositionOverrides` can offer SWAP at a seat with a result: the swap moves results with the seat
      activeSwapOverride: activePositionOverrides.includes(SWAP_PARTICIPANTS),
      possiblyDisablingAction,
      tournamentParticipants,
      inactiveDrawPositions,
      heldByeDrawPositions,
      activeDrawPositions,
      positionAssignments,
      returnParticipants,
      byeDrawPositions,
      drawDefinition,
      isByePosition,
      drawPosition,
      structureId,
      structure,
      drawId,
    });
    if (validSwapAction) validActions.push(validSwapAction);
  }
}

function addAlternateAction({
  validActions,
  policyActions,
  getValidAlternatesAction,
  inContextDrawMatchUps,
  possiblyDisablingAction,
  tournamentParticipants,
  positionAssignments,
  activeDrawPositions,
  returnParticipants,
  appliedPolicies,
  drawDefinition,
  drawPosition,
  structureId,
  structure,
  drawId,
  event,
  disablePlacementActions,
}: ActionBuilderArgs<'getValidAlternatesAction'> & { disablePlacementActions: boolean | 0 }) {
  if (isAvailableAction({ policyActions, action: ALTERNATE_PARTICIPANT }) && !disablePlacementActions) {
    const { validAlternatesAction } = getValidAlternatesAction({
      inContextDrawMatchUps,
      possiblyDisablingAction,
      tournamentParticipants,
      positionAssignments,
      activeDrawPositions,
      returnParticipants,
      appliedPolicies,
      drawDefinition,
      drawPosition,
      validActions,
      structureId,
      structure,
      drawId,
      event,
    });
    if (validAlternatesAction) validActions.push(validAlternatesAction);
  }
}

function addLuckyLoserAction({
  validActions,
  policyActions,
  getValidLuckyLosersAction,
  sourceStructuresComplete,
  possiblyDisablingAction,
  isWinRatioFedStructure,
  tournamentParticipants,
  activeDrawPositions,
  positionAssignments,
  drawDefinition,
  drawPosition,
  structureId,
  structure,
  drawId,
  disablePlacementActions,
  isActiveDrawPosition,
}: ActionBuilderArgs<'getValidLuckyLosersAction'> & {
  disablePlacementActions: boolean | 0;
  isActiveDrawPosition: boolean;
}) {
  if (
    isAvailableAction({ policyActions, action: LUCKY_PARTICIPANT }) &&
    !disablePlacementActions &&
    !isActiveDrawPosition &&
    positionAssignments
  ) {
    const { validLuckyLosersAction } = getValidLuckyLosersAction({
      sourceStructuresComplete,
      possiblyDisablingAction,
      isWinRatioFedStructure,
      tournamentParticipants,
      activeDrawPositions,
      positionAssignments,
      drawDefinition,
      drawPosition,
      structureId,
      structure,
      drawId,
    });
    if (validLuckyLosersAction) validActions.push(validLuckyLosersAction);
  }
}

function addModifyPairAssignmentAction({
  validActions,
  policyActions,
  getValidModifyAssignedPairAction,
  participant,
  tournamentParticipants,
  returnParticipants,
  drawPosition,
  drawId,
  event,
}: ActionList &
  Pick<ActionBuilders, 'getValidModifyAssignedPairAction'> & {
    participant?: HydratedParticipant;
    tournamentParticipants: Participant[];
    returnParticipants: boolean;
    drawPosition: number;
    drawId: string;
    event?: Event;
  }) {
  if (participant?.participantType === PAIR && isAvailableAction({ policyActions, action: MODIFY_PAIR_ASSIGNMENT })) {
    const { validModifyAssignedPairAction } = getValidModifyAssignedPairAction({
      tournamentParticipants,
      returnParticipants,
      drawPosition,
      participant,
      drawId,
      event,
    });
    if (validModifyAssignedPairAction) validActions.push(validModifyAssignedPairAction);
  }
}

export function positionActions(params: PositionActionsArgs): ResultType & {
  isActiveDrawPosition?: boolean;
  hasPositionAssigned?: boolean;
  isDrawPosition?: boolean;
  isByePosition?: boolean;
  validActions?: (PositionAction | MatchUpAction)[];
} {
  return positionActionsInternal(params);
}

function resolvePositionContext(params: PositionActionsArgs) {
  const paramsCheck = checkRequiredParameters(params, [{ event: true, drawDefinition: true, structureId: true }]);
  if (paramsCheck.error) return { earlyReturn: paramsCheck };

  const {
    policyDefinitions: specifiedPolicyDefinitions,
    returnParticipants = true,
    provisionalPositioning,
    tournamentRecord,
    drawDefinition,
    drawPosition,
    event,
  } = params;

  const tournamentParticipants =
    (params.tournamentParticipants as HydratedParticipant[] | undefined) ??
    (tournamentRecord &&
      // the position's actions offer participants from this event only (alternates, lucky losers, qualifiers, pairs)
      getParticipants({
        tournamentRecord: getEventScopedRecord({ tournamentRecord, event }),
        withIndividualParticipants: true,
      }).participants) ??
    [];

  let result: any = findStructure({
    structureId: params.structureId,
    drawDefinition,
  });
  if (result.error) return { earlyReturn: result };

  const structure = result.containingStructure || result.structure;
  if (!structure) return { earlyReturn: { error: STRUCTURE_NOT_FOUND } };

  const structureId = structure.structureId;

  result = getStructureDrawPositionProfiles({
    drawDefinition,
    structureId,
  });

  if (drawPosition === undefined && !result.isAdHoc) {
    return { earlyReturn: { error: MISSING_DRAW_POSITION } };
  }

  if (result.isAdHoc) return { earlyReturn: matchUpActions(params) };
  if (result.error) return { earlyReturn: result };

  const {
    drawPositionInitialRounds,
    playedDrawPositions,
    exitedDrawPositions,
    byeDrawPositions,
  }: {
    drawPositionInitialRounds: Record<number, number>;
    playedDrawPositions: number[];
    exitedDrawPositions: number[];
    byeDrawPositions: number[];
  } = result;
  // a BYE whose opponent has played on from it is offered nothing, nor offered to a swap, as an active seat is
  // (`heldByeSeatRefusal`)
  const heldByeDrawPositions: number[] = result.heldByeDrawPositions ?? [];
  const activeDrawPositions: number[] = unique([...result.activeDrawPositions, ...heldByeDrawPositions]);
  const inactiveDrawPositions: number[] = result.inactiveDrawPositions.filter(
    (position: number) => !heldByeDrawPositions.includes(position),
  );

  const appliedPolicies =
    getAppliedPolicies({
      tournamentRecord,
      drawDefinition,
      structure,
      event,
    }).appliedPolicies ?? {};

  Object.assign(appliedPolicies, specifiedPolicyDefinitions ?? {});

  const {
    actionsPolicy: positionActionsPolicy,
    enabledStructures,
    actionsDisabled,
  } = getEnabledStructures({
    actionType: POSITION_ACTION,
    appliedPolicies,
    drawDefinition,
    structure,
  });

  const activePositionOverrides = positionActionsPolicy?.activePositionOverrides ?? [];

  const { sourceStructureIds: positionSourceStructureIds } =
    getSourceStructureIdsAndRelevantLinks({
      finishingPosition: WIN_RATIO,
      targetRoundNumber: 1,
      linkType: POSITION,
      drawDefinition,
      structureId,
    }) ?? {};

  let sourceStructuresComplete: boolean | undefined;
  if (positionSourceStructureIds?.length) {
    sourceStructuresComplete = positionSourceStructureIds.every((sourceStructureId) =>
      isCompletedStructure({ structureId: sourceStructureId, drawDefinition }),
    );
  }

  const isWinRatioFedStructure = positionSourceStructureIds.length;
  const disablePlacementActions = positionSourceStructureIds.length && !sourceStructuresComplete;

  const { policyActions } = getPolicyActions({
    enabledStructures,
    drawDefinition,
    structure,
  });

  const possiblyDisablingAction = ![QUALIFYING, MAIN].includes(structure.stage) || structure.stageSequence !== 1;

  const { drawId } = drawDefinition;

  const { assignedPositions, positionAssignments } = structureAssignedDrawPositions({ structure });
  const positionAssignment = assignedPositions?.find(
    (assignment: PositionAssignment) => assignment.drawPosition === drawPosition,
  );
  const hasPositionAssigned = !!positionAssignment;

  const drawPositions = positionAssignments?.map((assignment) => assignment.drawPosition);

  // If drawPosition has no positionAssignment entry but is a valid matchUp drawPosition,
  // treat it as an unassigned position rather than invalid
  if (!drawPositions?.includes(drawPosition)) {
    const allMatchUpDrawPositions = structure.matchUps?.flatMap((m: MatchUp) => m.drawPositions ?? []) ?? [];
    if (!allMatchUpDrawPositions.includes(drawPosition)) return { earlyReturn: { error: INVALID_DRAW_POSITION } };
  }

  const { stage, stageSequence } = structure;

  const stages = [stage];

  if (stage === CONSOLATION) stages.push(MAIN);
  if (stage === MAIN) stages.push(CONSOLATION);

  const stageEntries = getStageEntries({
    entryStatuses: DIRECT_ENTRY_STATUSES,
    provisionalPositioning,
    drawDefinition,
    stageSequence,
    structureId,
    stages,
  });

  const stageAssignedParticipantIds =
    getAssignedParticipantIds({
      drawDefinition,
      stages,
    }).assignedParticipantIds ?? [];

  const unassignedParticipantIds = getUnassignedParticipantIds(stageEntries, stageAssignedParticipantIds);

  const isByePosition = byeDrawPositions.includes(drawPosition);
  const isActiveDrawPosition = activeDrawPositions.includes(drawPosition);

  // In lucky draws, positions beyond round 1 are virtual (created by advancement).
  // Restrict actions: no withdraw, bye assignment, or seeding for these positions.
  const isLuckyDrawAdvancedPosition =
    isLuckyBasedDraw(drawDefinition.drawType) && drawPositionInitialRounds?.[drawPosition] > 1;
  const luckyByeLimitReached = luckyDrawByeLimitReached({
    drawType: drawDefinition.drawType,
    positionAssignments,
    drawPosition,
  });

  if (actionsDisabled) {
    return {
      earlyReturn: {
        info: 'Actions Disabled for structure',
        isActiveDrawPosition,
        isDrawPosition: true,
        hasPositionAssigned,
        validActions: [],
        isByePosition,
      },
    };
  }

  return {
    positionSourceStructureIds,
    isLuckyDrawAdvancedPosition,
    drawPositionInitialRounds,
    unassignedParticipantIds,
    luckyByeLimitReached,
    sourceStructuresComplete,
    activePositionOverrides,
    tournamentParticipants,
    disablePlacementActions,
    possiblyDisablingAction,
    isWinRatioFedStructure,
    inactiveDrawPositions,
    heldByeDrawPositions,
    isActiveDrawPosition,
    positionAssignments,
    hasPositionAssigned,
    positionAssignment,
    activeDrawPositions,
    playedDrawPositions,
    exitedDrawPositions,
    returnParticipants,
    byeDrawPositions,
    appliedPolicies,
    drawDefinition,
    policyActions,
    isByePosition,
    drawPosition,
    structureId,
    structure,
    drawId,
    event,
  };
}

function positionActionsInternal(params: PositionActionsArgs): ResultType & {
  isActiveDrawPosition?: boolean;
  hasPositionAssigned?: boolean;
  isDrawPosition?: boolean;
  isByePosition?: boolean;
  validActions?: (PositionAction | MatchUpAction)[];
} {
  const context = resolvePositionContext(params);
  if ('earlyReturn' in context) return context.earlyReturn;

  const {
    positionSourceStructureIds,
    isLuckyDrawAdvancedPosition,
    drawPositionInitialRounds,
    unassignedParticipantIds,
    luckyByeLimitReached,
    sourceStructuresComplete,
    activePositionOverrides,
    tournamentParticipants,
    disablePlacementActions,
    possiblyDisablingAction,
    isWinRatioFedStructure,
    inactiveDrawPositions,
    heldByeDrawPositions,
    isActiveDrawPosition,
    positionAssignments,
    hasPositionAssigned,
    positionAssignment,
    activeDrawPositions,
    playedDrawPositions,
    exitedDrawPositions,
    returnParticipants,
    byeDrawPositions,
    appliedPolicies,
    drawDefinition,
    policyActions,
    isByePosition,
    drawPosition,
    structureId,
    structure,
    drawId,
    event,
  } = context;

  const validActions: PositionAction[] = [];
  // the draw is hydrated at most once per offer, and only when a refusal the offer asks needs it
  let hydratedMatchUps: HydratedMatchUp[] | undefined;
  const inContextDrawMatchUps = () =>
    (hydratedMatchUps ??=
      params.inContextDrawMatchUps ??
      getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap: params.matchUpsMap }).matchUps ??
      []);
  // a BYE is not offered beside a BYE across a WINNER link (`byeBesideByeAcrossWinnerLink`), nor at a seat a matchUp
  // not yet decided still owes (`byeAtReservedSeat`): the writers refuse both (`byeBesideByeRefusal`,
  // `reservedSeatRefusal`); both BYE offers need an inactive seat
  const byeWithheld =
    byeBesideByeAcrossWinnerLink({ byeDrawPositions, drawDefinition, drawPosition, structure }) ||
    (!isActiveDrawPosition &&
      !isByePosition &&
      byeAtReservedSeat({
        inContextDrawMatchUps: params.inContextDrawMatchUps,
        matchUpsMap: params.matchUpsMap,
        vacating: hasPositionAssigned,
        drawDefinition,
        drawPosition,
        structureId,
      }));

  addAssignmentActions({
    validActions,
    policyActions,
    isActiveDrawPosition,
    positionAssignments,
    disablePlacementActions,
    positionAssignment,
    isByePosition,
    byeWithheld,
    getValidAssignmentActions,
    positionSourceStructureIds,
    unassignedParticipantIds,
    possiblyDisablingAction,
    isWinRatioFedStructure,
    tournamentParticipants,
    returnParticipants,
    appliedPolicies,
    drawDefinition,
    drawPosition,
    structureId,
    event,
  });

  addQualifyingActions({
    validActions,
    policyActions,
    isActiveDrawPosition,
    getValidQualifiersAction,
    drawPositionInitialRounds,
    tournamentParticipants,
    positionAssignments,
    returnParticipants,
    appliedPolicies,
    drawDefinition,
    drawPosition,
    structureId,
    drawId,
  });

  const { participantId } = positionAssignment ?? {};
  const participant = participantId
    ? tournamentParticipants.find((participant) => participant.participantId === participantId)
    : undefined;

  if (positionAssignment) {
    addRemoveAssignmentActions({
      tournamentRecord: params.tournamentRecord,
      isLuckyDrawAdvancedPosition,
      inContextDrawMatchUps,
      event,
      luckyByeLimitReached,
      positionAssignment,
      drawDefinition,
      structure,
      validActions,
      policyActions,
      isActiveDrawPosition,
      drawId,
      structureId,
      drawPosition,
      possiblyDisablingAction,
      isByePosition,
      byeWithheld,
    });

    if (!isLuckyDrawAdvancedPosition) {
      addSeedActions({
        validActions,
        policyActions,
        activePositionsCheck,
        activePositionOverrides,
        playedDrawPositions,
        drawDefinition,
        structureId,
        drawPosition,
        structure,
        isByePosition,
        participantId,
        participant,
        drawId,
      });
    }

    // Seed withdrawal cascade: available when a seeded participant can be
    // withdrawn and seeds from lower blocks can cascade up, and the policy's enabledActions and disabledActions allow it
    if (!isLuckyDrawAdvancedPosition && !isByePosition && isAvailableAction({ policyActions, action: SEED_CASCADE })) {
      const { validSeedCascadeAction } = getValidSeedCascadeAction({
        positionAssignments,
        playedDrawPositions,
        exitedDrawPositions,
        drawDefinition,
        isByePosition,
        structure,
        drawPosition,
        structureId,
        drawId,
      });
      if (validSeedCascadeAction) validActions.push(validSeedCascadeAction);
    }

    addPenaltyAndNicknameActions({
      validActions,
      policyActions,
      isByePosition,
      participantId,
      participant,
      drawId,
    });

    addSwapAction({
      validActions,
      policyActions,
      getValidSwapAction,
      activePositionOverrides,
      possiblyDisablingAction,
      tournamentParticipants,
      inactiveDrawPositions,
      heldByeDrawPositions,
      activeDrawPositions,
      positionAssignments,
      returnParticipants,
      byeDrawPositions,
      drawDefinition,
      isByePosition,
      drawPosition,
      structureId,
      structure,
      drawId,
    });
  }

  addAlternateAction({
    validActions,
    policyActions,
    getValidAlternatesAction,
    inContextDrawMatchUps,
    possiblyDisablingAction,
    tournamentParticipants,
    positionAssignments,
    activeDrawPositions,
    returnParticipants,
    appliedPolicies,
    drawDefinition,
    drawPosition,
    structureId,
    structure,
    drawId,
    event,
    disablePlacementActions,
  });

  addLuckyLoserAction({
    validActions,
    policyActions,
    getValidLuckyLosersAction,
    sourceStructuresComplete,
    possiblyDisablingAction,
    isWinRatioFedStructure,
    tournamentParticipants,
    activeDrawPositions,
    positionAssignments,
    drawDefinition,
    drawPosition,
    structureId,
    structure,
    drawId,
    disablePlacementActions,
    isActiveDrawPosition,
  });

  addModifyPairAssignmentAction({
    validActions,
    policyActions,
    getValidModifyAssignedPairAction,
    participant,
    tournamentParticipants,
    returnParticipants,
    drawPosition,
    drawId,
    event,
  });

  return {
    isActiveDrawPosition,
    isDrawPosition: true,
    hasPositionAssigned,
    isByePosition,
    validActions,
    ...SUCCESS,
  };
}
