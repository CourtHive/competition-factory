import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';

// constants and types
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import { MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import type { BuildViewArgs } from './types';
import type { OutcomeOp } from './ops';

type Owner = Pick<BuildViewArgs, 'drawDefinition' | 'tournamentRecord' | 'event'>;

/** An explicit assignment notice, or a writer that declares its own notice. */
export const announcesAssignments = (
  op: OutcomeOp,
): op is Extract<OutcomeOp, { op: 'assignPosition' | 'assignBye' | 'withdrawBye' | 'announcePositionAssignments' }> =>
  op.op === 'announcePositionAssignments' ||
  ((op.op === 'assignPosition' || op.op === 'assignBye' || op.op === 'withdrawBye') &&
    op.announcesAssignments !== false);

/** A native program names its writers. Only compare assignments that lack a declared notice. */
export function plannedAssignmentSnapshot(draw: DrawDefinition, ops: OutcomeOp[]) {
  const candidates = new Set<string>();
  const announced = new Set<string>();
  for (const op of ops) {
    if (announcesAssignments(op)) {
      announced.add(op.structureId);
    } else if (op.op === 'announceRecorded') {
      for (const notice of op.notices) if (notice.topic === MODIFY_POSITION_ASSIGNMENTS) announced.add(notice.key);
    } else if (
      ('structureId' in op && 'drawPosition' in op) ||
      op.op === 'setParticipantResults' ||
      op.op === 'replaceStructureState'
    ) {
      candidates.add(op.structureId);
    }
  }
  for (const id of announced) candidates.delete(id);
  return assignmentSnapshot(draw, candidates);
}

/** Compare the stored assignments of candidate owners across a successful write. A replay has no op list. */
export function assignmentSnapshot(draw: DrawDefinition, candidates?: Set<string>) {
  const before = new Map<Structure, string | undefined>();
  function visit(structure: Structure) {
    if ((!candidates || candidates.has(structure.structureId)) && !structuresOf(structure))
      before.set(structure, JSON.stringify(positionAssignmentsOf(structure)));
    structuresOf(structure)?.forEach(visit);
  }
  if (!candidates || candidates.size) draw.structures?.forEach(visit);
  return before;
}

export function announceChangedAssignments(
  before: ReturnType<typeof assignmentSnapshot>,
  { drawDefinition, tournamentRecord, event }: Owner,
  announced?: Set<string>,
) {
  for (const [structure, previous] of before) {
    if (announced?.has(structure.structureId) || JSON.stringify(positionAssignmentsOf(structure)) === previous)
      continue;
    modifyPositionAssignmentsNotice({
      stampOwner: true,
      drawDefinition,
      structure,
      tournamentId: tournamentRecord?.tournamentId,
      event,
    });
  }
}
