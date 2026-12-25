import { checkConnectedStructures } from '@Mutate/drawDefinitions/matchUpGovernor/checkConnectedStructures';
import { changesWinner, indexed, removesDirection } from './planShared';
import { findStructure } from '@Acquire/findStructure';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/** The return describes the finishing positions affected before the new tally.
 * No playoff position moves as part of this result. A line's result reports nothing, nor does the dual it decides or reopens. */
export function reportStandingsLinks(
  { asDual, view, route, write, request, drawDefinition }: PlanArgs,
  result: OutcomeOp,
) {
  if (
    !view.draw.winRatio ||
    view.draw.standsAlone ||
    !view.group ||
    view.line ||
    asDual ||
    !drawDefinition ||
    !write ||
    result.op !== 'setMatchUpResult' ||
    !(changesWinner(view, route, write) || removesDirection(view, route, write))
  )
    return;
  const matchUp = indexed(view, request.matchUpId);
  const { structure } = findStructure({ drawDefinition, structureId: view.group.structureId });
  if (!matchUp || !structure) return;
  if (checkConnectedStructures({ drawDefinition, structure, matchUp }).connectedStructureIds.length)
    result.connectedStructures = true;
}
