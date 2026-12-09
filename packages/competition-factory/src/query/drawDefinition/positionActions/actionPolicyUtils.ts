// constants, fixtures and types
import { DrawDefinition, MatchUpStatusUnion, PositionAssignment, Structure } from '@Types/tournamentTypes';
import { POLICY_TYPE_POSITION_ACTIONS, POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { POLICY_POSITION_ACTIONS_DEFAULT } from '@Fixtures/policies/POLICY_POSITION_ACTIONS_DEFAULT';
import { POLICY_MATCHUP_ACTIONS_DEFAULT } from '@Fixtures/policies/POLICY_MATCHUP_ACTIONS_DEFAULT';
import type { ActionsStructurePolicy, MatchUpActionsPolicy, PositionActionsPolicy } from '@Types/policyShapes';
import { PolicyDefinitions } from '@Types/factoryTypes';
import { HydratedParticipant } from '@Types/hydrated';

export type { ActionsStructurePolicy, MatchUpActionsPolicy } from '@Types/policyShapes';

export const POSITION_ACTION = 'positionAction';
export const MATCHUP_ACTION = 'matchUpAction';

/**
 * What every position and matchUp action carries: its `type`, and for most the `method` to call with
 * `payload` as its params. `willDisableLinks` warns that taking it disables a structure's links.
 */
type ValidActionBase = {
  payload?: { [key: string]: unknown };
  willDisableLinks?: boolean;
  method?: string;
  info?: string;
  type: string;
};

/** A position a SWAP_PARTICIPANTS action can exchange with, and who holds it. */
type SwapAssignment = PositionAssignment & { participant?: HydratedParticipant; sourceDrawPositionRange?: string };

/** An entry of `positionActions`' `validActions`, with the options each action type offers. */
export type PositionAction = ValidActionBase & {
  availableAssignments?: SwapAssignment[];
  availableIndividualParticipants?: HydratedParticipant[];
  existingIndividualParticipants?: HydratedParticipant[];
  availableAlternatesParticipantIds?: string[];
  availableLuckyLoserParticipantIds?: string[];
  availableIndividualParticipantIds?: string[];
  existingIndividualParticipantIds?: string[];
  availableAlternates?: HydratedParticipant[];
  availableLuckyLosers?: HydratedParticipant[];
  qualifyingParticipants?: HydratedParticipant[];
  participantsAvailable?: HydratedParticipant[];
  qualifyingParticipantIds?: string[];
  availableParticipantIds?: string[];
  participant?: HydratedParticipant;
  seedNumber?: number;
};

/** A TEAM collection matchUp offers its available participants per side when no sideNumber is given. */
type SideAvailability<T> = { participants?: T[]; sideNumber: number };

/** An entry of `matchUpActions`' `validActions`, with the options each action type offers. */
export type MatchUpAction = ValidActionBase & {
  /** SCORE-only metadata: statuses refused by scope, not a guarantee that other outcomes succeed. */
  disabledMatchUpStatuses?: MatchUpStatusUnion[];
  availableParticipants?: HydratedParticipant[] | SideAvailability<HydratedParticipant>[];
  availableParticipantIds?: string[] | SideAvailability<string>[];
  participantsAvailable?: HydratedParticipant[];
  swappableParticipants?: HydratedParticipant[];
  existingParticipants?: HydratedParticipant[];
  substitutedParticipantIds?: string[];
  /** SCHEDULE_DATE, SCHEDULE_TIME, START and END: where the write accepts the value (`getMatchUpScheduleBounds`) */
  bounds?: { [key: string]: unknown };
  /** SCHEDULE_LOCK: whether the placement is locked now, so the action unlocks it */
  scheduleLocked?: boolean;
  swappableParticipantIds?: string[];
  existingParticipantIds?: string[];
};

type StructureCriteria = {
  stages?: (string | undefined)[];
  stageSequences?: (number | undefined)[];
  structureTypes?: (string | undefined)[];
  feedProfiles?: string[];
};

type GetEnabledStructuresArgs = {
  appliedPolicies?: PolicyDefinitions;
  drawDefinition: DrawDefinition;
  structure?: Structure;
  actionType?: string;
};
type EnabledStructures<P extends { enabledStructures?: unknown }> = {
  enabledStructures?: P['enabledStructures'];
  actionsDisabled?: ActionsStructurePolicy;
  actionsPolicy?: P;
};

/** The policy an action type reads: the matchUp actions policy for MATCHUP_ACTION, else the position actions policy. */
export function getEnabledStructures(
  params: GetEnabledStructuresArgs & { actionType: typeof MATCHUP_ACTION },
): EnabledStructures<MatchUpActionsPolicy>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function getEnabledStructures(params: GetEnabledStructuresArgs): EnabledStructures<PositionActionsPolicy>;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function getEnabledStructures({
  actionType = POSITION_ACTION,
  appliedPolicies,
  drawDefinition,
  structure,
}: GetEnabledStructuresArgs): EnabledStructures<MatchUpActionsPolicy | PositionActionsPolicy> {
  const policyType =
    (actionType === POSITION_ACTION && POLICY_TYPE_POSITION_ACTIONS) ||
    (actionType === MATCHUP_ACTION && POLICY_TYPE_MATCHUP_ACTIONS);

  // each default is read by its own policy type, which is the one `policyType` names for the same action type
  const defaultPolicy: MatchUpActionsPolicy | PositionActionsPolicy | undefined =
    (actionType === POSITION_ACTION && POLICY_POSITION_ACTIONS_DEFAULT[POLICY_TYPE_POSITION_ACTIONS]) ||
    (actionType === MATCHUP_ACTION && POLICY_MATCHUP_ACTIONS_DEFAULT[POLICY_TYPE_MATCHUP_ACTIONS]) ||
    undefined;

  const actionsPolicy = policyType ? (appliedPolicies?.[policyType] ?? defaultPolicy) : undefined;

  const relevantLinks = drawDefinition.links?.filter((link) => link?.target?.structureId === structure?.structureId);
  const targetFeedProfiles: (string | undefined)[] = relevantLinks?.map(({ target }) => target.feedProfile) ?? [];

  const enabledStructures = actionsPolicy?.enabledStructures;
  // only the position actions policy names structures to disable
  const disabledStructures =
    actionsPolicy && 'disabledStructures' in actionsPolicy ? actionsPolicy.disabledStructures : undefined;
  const actionsDisabled = disabledStructures?.find((structurePolicy: ActionsStructurePolicy) => {
    const { stages, stageSequences, structureTypes, feedProfiles }: StructureCriteria = structurePolicy;
    return (
      (!feedProfiles?.length ||
        (Array.isArray(feedProfiles) &&
          feedProfiles.some((feedProfile) => targetFeedProfiles.includes(feedProfile)))) &&
      (!stages?.length || (Array.isArray(stages) && stages?.includes(structure?.stage))) &&
      (!structureTypes?.length ||
        (Array.isArray(structureTypes) && structureTypes?.includes(structure?.structureType))) &&
      (!stageSequences?.length || (Array.isArray(stageSequences) && stageSequences.includes(structure?.stageSequence)))
    );
  });

  return { enabledStructures, actionsDisabled, actionsPolicy };
}

/**
 * Whether a structure-wide action is still open: until play has begun in the structure, or when the policy overrides it.
 * Play is read from `playedDrawPositions`, not `activeDrawPositions`: an exit recorded against one participant makes
 * their seat active, and does not start play everywhere else (`getStructureDrawPositionProfiles`).
 */
export function activePositionsCheck({
  activePositionOverrides,
  playedDrawPositions,
  action,
}: {
  activePositionOverrides: string[];
  playedDrawPositions: number[];
  action: string;
}) {
  if (action && activePositionOverrides.includes(action)) return true;
  return !playedDrawPositions.length;
}

export function getPolicyActions({
  enabledStructures,
  drawDefinition,
  structure,
}: Pick<GetEnabledStructuresArgs, 'drawDefinition' | 'structure'> & Pick<PositionActionsPolicy, 'enabledStructures'>) {
  if (enabledStructures === false) return {};

  if (!enabledStructures?.length) return { policyActions: { enabledActions: [], disabledActions: [] } };

  const { stage, stageSequence, structureType } = structure ?? {};

  const relevantLinks = drawDefinition.links?.filter((link) => link?.target?.structureId === structure?.structureId);
  const targetFeedProfiles: (string | undefined)[] = relevantLinks?.map(({ target }) => target.feedProfile) ?? [];

  const policyActions = enabledStructures.find((structurePolicy) => {
    const { stages, stageSequences, structureTypes, feedProfiles }: StructureCriteria = structurePolicy ?? {};

    const matchesStage = !stages?.length || (Array.isArray(stages) && stages.includes(stage));
    const matchesStageSequence =
      !stageSequences?.length || (Array.isArray(stageSequences) && stageSequences.includes(stageSequence));
    const matchesStructureType =
      !structureTypes?.length || (Array.isArray(structureTypes) && structureTypes.includes(structureType));
    const matchesFeedProfile =
      !feedProfiles?.length ||
      (Array.isArray(feedProfiles) && feedProfiles.some((feedProfile) => targetFeedProfiles.includes(feedProfile)));
    return matchesStageSequence && matchesStructureType && matchesFeedProfile && structurePolicy && matchesStage;
  });

  return { policyActions };
}

export function isAvailableAction({
  action,
  policyActions,
}: {
  action: string;
  policyActions?: ActionsStructurePolicy;
}) {
  const disabled =
    !policyActions?.enabledActions ||
    (policyActions?.disabledActions?.length && policyActions.disabledActions.includes(action));
  if (disabled) return false;

  type EnabledPolicy = { enabledActions: string[] };
  const enabled =
    (policyActions as EnabledPolicy)?.enabledActions.length === 0 ||
    (policyActions as EnabledPolicy)?.enabledActions.includes(action);

  return enabled && !disabled;
}
