import { getAllPositionedParticipantIds } from '@Query/drawDefinition/positionsGetter';
import { dueParticipantRefusal } from '@Query/drawDefinition/positionActionRefusal';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { definedAttributes } from '@Tools/definedAttributes';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { unique } from '@Tools/arrays';

// constants and types
import { DrawDefinition, Entry, Event, Participant, PositionAssignment, Structure } from '@Types/tournamentTypes';
import { CONSOLATION, MAIN, PLAY_OFF, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { ALTERNATE, UNGROUPED, UNPAIRED, WITHDRAWN } from '@Constants/entryStatusConstants';
import { POLICY_TYPE_POSITION_ACTIONS } from '@Constants/policyConstants';
import { PolicyDefinitions } from '@Types/factoryTypes';
import { PositionAction } from './actionPolicyUtils';
import { HydratedMatchUp } from '@Types/hydrated';
import {
  ALTERNATE_PARTICIPANT,
  ALTERNATE_PARTICIPANT_METHOD,
  ASSIGN_PARTICIPANT,
} from '@Constants/positionActionConstants';

// entries that hold no place in another flight
const NOT_IN_FLIGHT_STATUSES = new Set<string | undefined>([WITHDRAWN, UNGROUPED, UNPAIRED]);

type GetValidAlternatesActionArgs = {
  /** read only when a candidate is held in a structure linked with this one */
  inContextDrawMatchUps?: () => HydratedMatchUp[];
  positionAssignments: PositionAssignment[];
  tournamentParticipants?: Participant[];
  appliedPolicies?: PolicyDefinitions;
  possiblyDisablingAction?: boolean;
  activeDrawPositions: number[];
  returnParticipants?: boolean;
  drawDefinition: DrawDefinition;
  drawPosition: number;
  structureId?: string;
  structure: Structure;
  validActions: PositionAction[];
  drawId: string;
  event?: Event;
};

export function getValidAlternatesAction({
  tournamentParticipants = [],
  inContextDrawMatchUps,
  possiblyDisablingAction,
  activeDrawPositions,
  positionAssignments,
  returnParticipants,
  appliedPolicies,
  drawDefinition,
  drawPosition,
  validActions,
  structureId,
  structure,
  drawId,
  event,
}: GetValidAlternatesActionArgs) {
  if (activeDrawPositions.includes(drawPosition)) return {};

  const validAssignmentParticipantIds = validActions.find(
    (action) => action.type === ASSIGN_PARTICIPANT,
  )?.availableParticipantIds;

  const otherFlightEntries = appliedPolicies?.[POLICY_TYPE_POSITION_ACTIONS]?.otherFlightEntries;
  const restrictQualifyingAlternates = appliedPolicies?.[POLICY_TYPE_POSITION_ACTIONS]?.restrictQualifyingAlternates;

  const drawEnteredParticipantIds = (drawDefinition.entries ?? [])
    .filter(
      ({ entryStage }) =>
        !restrictQualifyingAlternates ||
        (structure.stage === QUALIFYING ? entryStage === QUALIFYING : entryStage !== QUALIFYING),
    )
    .sort((a, b) => (a.entryPosition ?? Infinity) - (b.entryPosition ?? Infinity))
    .map(({ participantId }) => participantId)
    .filter(Boolean);

  const { allPositionedParticipantIds } = getAllPositionedParticipantIds({ drawDefinition });
  const allPositionedSet = new Set(allPositionedParticipantIds ?? []);

  const assignedParticipantIds = new Set(
    positionAssignments.map((assignment) => assignment.participantId).filter(Boolean),
  );

  const availableDrawEnteredParticipantIds = drawEnteredParticipantIds.filter((participantId) =>
    structure.stage && [QUALIFYING, MAIN, PLAY_OFF].includes(structure.stage)
      ? !allPositionedSet.has(participantId)
      : !assignedParticipantIds.has(participantId),
  );

  const eventEntries = event?.entries ?? [];
  const availableEventAlternatesParticipantIds = eventEntries
    .filter(
      (entry) =>
        entry.entryStatus === ALTERNATE &&
        eligibleEntryStage({
          restrictQualifyingAlternates,
          structure,
          entry,
        }) &&
        (structure.stage && [QUALIFYING, MAIN, PLAY_OFF].includes(structure.stage)
          ? !allPositionedSet.has(entry.participantId)
          : !assignedParticipantIds.has(entry.participantId)),
    )
    .sort((a, b) => (a.entryPosition ?? Infinity) - (b.entryPosition ?? Infinity))
    .map((entry) => entry.participantId);

  let availableAlternatesParticipantIds = unique(
    availableDrawEnteredParticipantIds.concat(availableEventAlternatesParticipantIds),
  );

  if (otherFlightEntries) {
    const flightProfile = event ? getFlightProfile({ event }).flightProfile : undefined;
    const otherFlightEnteredParticipantIds = flightProfile?.flights
      ?.filter((flight) => flight.drawId !== drawId)
      .map((flight) =>
        flight.drawEntries
          .filter(
            (entry) =>
              entry.participantId &&
              !NOT_IN_FLIGHT_STATUSES.has(entry.entryStatus) &&
              !drawEnteredParticipantIds.includes(entry.participantId),
          )
          .map(({ participantId }) => participantId),
      )
      .flat()
      .filter(Boolean);

    if (otherFlightEnteredParticipantIds?.length) {
      // include direct acceptance participants from other flights
      availableAlternatesParticipantIds.push(...otherFlightEnteredParticipantIds);
    }
  }

  // ensure that participantId is not available in multiple assignment options
  if (validAssignmentParticipantIds?.length) {
    availableAlternatesParticipantIds = availableAlternatesParticipantIds.filter(
      (id) => !validAssignmentParticipantIds.includes(id),
    );
  }

  availableAlternatesParticipantIds = availableAlternatesParticipantIds.filter(
    notDue({ inContextDrawMatchUps, drawDefinition, structureId: structureId ?? structure.structureId }),
  );

  const availableAlternatesSet = new Set(availableAlternatesParticipantIds);
  const availableAlternates = returnParticipants
    ? tournamentParticipants
        ?.filter((participant: Participant) => availableAlternatesSet.has(participant.participantId))
        .map((participant) => makeDeepCopy(participant, undefined, true))
    : undefined;
  availableAlternates?.forEach((alternate: any) => {
    const entry = (drawDefinition.entries ?? []).find(
      (entry: Entry) => entry.participantId === alternate.participantId,
    );
    alternate.entryPosition = entry?.entryPosition;
  });
  availableAlternates?.sort((a: any, b: any) => (a.entryPosition || Infinity) - (b.entryPosition || Infinity));

  if (availableAlternatesParticipantIds.length) {
    const validAlternatesAction = definedAttributes({
      payload: { drawId, structureId, drawPosition },
      willDisableLinks: possiblyDisablingAction,
      method: ALTERNATE_PARTICIPANT_METHOD,
      availableAlternatesParticipantIds,
      type: ALTERNATE_PARTICIPANT,
      availableAlternates,
    });
    return { validAlternatesAction };
  }

  return {};
}

type EligibleEntryStageArgs = {
  restrictQualifyingAlternates?: boolean;
  // what is read of each: the structure's stage and the stage the entry was made for
  structure: { stage?: string };
  entry: { entryStage?: string };
};
export function eligibleEntryStage({ restrictQualifyingAlternates, structure, entry }: EligibleEntryStageArgs) {
  const { stage } = structure;
  if (
    !entry.entryStage ||
    entry.entryStage === stage ||
    (stage === QUALIFYING && !restrictQualifyingAlternates) ||
    (entry.entryStage === MAIN && stage === CONSOLATION)
  )
    return true;
  return undefined;
}

/**
 * A participant still playing in a structure linked with this one is not offered: `alternateDrawPositionAssignment`
 * refuses them (`dueParticipantRefusal`, CONTRADICTORY_POSITION_ACTION with `reservedFor` PARTICIPANT_DUE), since their
 * next result there would send them here a second time. The writer asks this of every alternate, provisional
 * positioning or not (only `assignDrawPosition` and `setPositionAssignments` set it aside), so the offer does too. A
 * participant held in no linked structure is answered without hydrating the draw. Found by a documentation check: a
 * consolation offered main-draw participants still playing as alternates.
 */
function notDue({
  inContextDrawMatchUps,
  drawDefinition,
  structureId,
}: {
  inContextDrawMatchUps?: () => HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  structureId: string;
}): (participantId: string) => boolean {
  let hydrated: HydratedMatchUp[] | undefined;
  const matchUps = () =>
    (hydrated ??= inContextDrawMatchUps?.() ?? getAllDrawMatchUps({ inContext: true, drawDefinition }).matchUps ?? []);
  return (participantId: string) =>
    !dueParticipantRefusal({
      inContextDrawMatchUps: matchUps,
      stack: 'positionActions',
      drawDefinition,
      participantId,
      structureId,
    });
}
