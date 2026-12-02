import { CONTAINER } from '@Constants/drawDefinitionConstants';
import { mirrorFailure, mirrorStandingToScale, snapshotStanding } from '@Mutate/ladder/mirrorStandingToScale';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { ladderStandingNotice } from '@Mutate/ladder/ladderNotices';
import { getLadderOrdering } from '@Query/ladder/getLadderPolicy';
import { addTimeItem } from '@Mutate/timeItems/addTimeItem';
import { isLadder } from '@Query/drawDefinition/isLadder';

// constants and types
import { INVALID_VALUES, MISSING_DRAW_DEFINITION, PARTICIPANT_NOT_FOUND } from '@Constants/errorConditionConstants';
import { LADDER_PARTICIPANT_REMOVED, RANK } from '@Constants/ladderConstants';
import type { DrawDefinition, Event, Structure, Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type RemoveArgs = {
  /** Why — recorded, because a manual override with no reason is indistinguishable from a mistake. */
  reason?: string;
  removedAt: string;
  participantId: string;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  structureId?: string;
  event?: Event;
};

/**
 * Removes a participant from a ladder by hand, closing everyone below up one rank.
 *
 * WHY THIS EXISTS. Lapse consequences are evaluated only when a challenge resolves (D8), so someone
 * nobody challenges never lapses and keeps their position indefinitely — which is the right default,
 * since they have denied nobody. But it leaves no automatic route for the extenuating case: a member
 * who has left the club, is injured for a season, or has died. An operator must always be able to
 * act where policy deliberately does not.
 *
 * This is the ONLY position mutation not driven by a challenge, and it stays explicit rather than
 * being modelled as an automatic consequence — precisely so it cannot fire on its own.
 */
export function removeLadderParticipant(params: RemoveArgs): ResultType & { vacatedPosition?: number } {
  const { participantId, removedAt, drawDefinition, reason } = params;

  if (typeof drawDefinition !== 'object') return { error: MISSING_DRAW_DEFINITION };
  if (!isLadder(drawDefinition.drawType)) return { error: INVALID_VALUES, info: 'requires a LADDER drawType' };
  if (!participantId) return { error: INVALID_VALUES, info: 'participantId is required' };
  if (!removedAt) return { error: INVALID_VALUES, info: 'removedAt is required' };

  const structureId = params.structureId ?? drawDefinition.structures?.[0]?.structureId;
  const structures: Structure[] | undefined = drawDefinition.structures;
  const structure = structures?.find((s) => s.structureId === structureId);
  if (structure?.structureType === CONTAINER)
    return { error: INVALID_VALUES, info: 'ladder requires an item structure' };
  if (!structure) return { error: INVALID_VALUES, info: 'structure not found' };

  const assignments = positionAssignmentsOf(structure) ?? [];
  const target = assignments.find((a) => a.participantId === participantId);
  if (!target) return { error: PARTICIPANT_NOT_FOUND };

  const vacatedPosition = target.drawPosition;
  const restore = snapshotStanding(structure);
  structure.positionAssignments = assignments.filter((a) => a.participantId !== participantId);

  const touched: any[] = [];
  // Close the gap: a ladder with a hole in it is not a ranking. Only meaningful under RANK — a
  // RATING ladder's positions are a projection and will be recomputed from the scale.
  if (getLadderOrdering({ ...params, structure }) === RANK) {
    for (const assignment of positionAssignmentsOf(structure) ?? []) {
      if (assignment.drawPosition > vacatedPosition) {
        assignment.drawPosition -= 1;
        touched.push(assignment);
      }
    }
  }

  // The shared writer, as every other standing move uses: it skips an assignment with no
  // participantId and supplies the eventType without which no scale item is written at all. It runs
  // BEFORE the removal is recorded, so a refusal leaves neither the standing nor its log changed.
  const mirrored = mirrorStandingToScale({ ...params, appliedAt: removedAt, touched });
  if (mirrored.error) {
    restore();
    return mirrorFailure(mirrored);
  }

  addTimeItem({
    timeItem: { itemType: LADDER_PARTICIPANT_REMOVED, itemValue: { participantId, reason }, itemDate: removedAt },
    element: structure,
  });
  ladderStandingNotice({ ...params, structure });

  return { ...SUCCESS, vacatedPosition };
}
