import { checkConnectedStructures } from '@Mutate/drawDefinitions/matchUpGovernor/checkConnectedStructures';
import { changesWinner, indexed, REMOVE_DIRECTED, removesDirection } from './planShared';
import { findStructure } from '@Acquire/findStructure';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { OutcomeView, PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/** The return describes the finishing positions affected before the new tally.
 * No playoff position moves as part of this result. A line reports them itself (`reportClearedLine`). */
export function reportStandingsLinks({ view, route, write, request, drawDefinition }: PlanArgs, result: OutcomeOp) {
  if (
    !view.draw.winRatio ||
    view.draw.standsAlone ||
    !view.group ||
    view.line ||
    !drawDefinition ||
    !write ||
    result.op !== 'setMatchUpResult' ||
    !(changesWinner(view, route, write) || removesDirection(view, route, write))
  )
    return;
  if (feedsPlayoff(view, drawDefinition, request.matchUpId)) result.connectedStructures = true;
}

/** Clearing a line that had a winner reopens a finished group, as clearing its dual does. */
export function reportClearedLine({ view, route, request, drawDefinition }: PlanArgs, ops: OutcomeOp[] = []) {
  if (route !== REMOVE_DIRECTED || !view.line || view.line.autoCalcDisabled || !view.existing.winningSide) return;
  if (!drawDefinition || !feedsPlayoff(view, drawDefinition, view.line.dualMatchUpId)) return;
  for (const op of ops)
    if (op.op === 'setMatchUpResult' && op.matchUpId === request.matchUpId) op.connectedStructures = true;
}

function feedsPlayoff(view: OutcomeView, drawDefinition: DrawDefinition, matchUpId?: string) {
  const matchUp = indexed(view, matchUpId);
  const { structure } = findStructure({ structureId: matchUp?.structureId, drawDefinition });
  if (!matchUp || !structure) return false;
  return !!checkConnectedStructures({ drawDefinition, structure, matchUp }).connectedStructureIds.length;
}
