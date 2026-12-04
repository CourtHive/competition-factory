import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { updateParticipantResults } from '@Mutate/structures/updateParticipantResults';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { CONTAINER } from '@Constants/drawDefinitionConstants';
import type { ResultType } from '@Types/factoryTypes';

type RoundRobinPlacementArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  structureId?: string;
  event?: Event;
};

/**
 * A placement in a round robin group — a participant or a BYE seated, removed, swapped, or replaced by an alternate,
 * qualifier or lucky loser — can change whether the group is complete: a BYE in place of a participant turns their
 * unplayed matchUps into BYEs, and a participant in place of a BYE turns BYEs into matchUps to play. A complete group's
 * tallies carry `groupOrder`, an incomplete one's `provisionalOrder`, so once a group's tallies have been written they
 * are written again after the placement, as after a score. Before, a placement left them as the last score wrote them
 * until the next score or clear (found by randomized testing).
 *
 * Called with a successful placement's result; any other result is returned as it is.
 */
export function withRoundRobinTallies<R extends ResultType>(params: RoundRobinPlacementArgs, result: R): R {
  if (result?.error) return result;
  const refreshed = refreshRoundRobinTallies(params);
  return (refreshed?.error ? refreshed : result) as R;
}

function refreshRoundRobinTallies({
  tournamentRecord,
  drawDefinition,
  structureId,
  event,
}: RoundRobinPlacementArgs): ResultType | undefined {
  if (!drawDefinition || !structureId) return undefined;
  const { structure, containingStructure } = findStructure({ drawDefinition, structureId });
  const container = structure?.structureType === CONTAINER ? structure : containingStructure;
  if (container?.structureType !== CONTAINER) return undefined;

  // a draw whose tallies were never written (nothing scored) is left as it is
  const tallied = structuresOf(container)?.some((group) =>
    positionAssignmentsOf(group)?.some((assignment) => assignment.tally),
  );
  if (!tallied) return undefined;

  return updateParticipantResults({
    structureId: container.structureId,
    tournamentRecord,
    drawDefinition,
    event,
  });
}
