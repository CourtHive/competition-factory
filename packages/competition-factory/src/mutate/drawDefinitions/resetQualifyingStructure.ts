import { deleteMatchUpsNotice, modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { getLinkQualifiersCount } from '@Query/drawDefinition/getQualifiersCount';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';

// Constants
import { MISSING_DRAW_DEFINITION, SCORES_PRESENT, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, PendingQualifyingDrawLink, Tournament } from '@Types/tournamentTypes';
import { DRAW, POSITION, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { SUCCESS } from '@Constants/resultConstants';

export interface ResetQualifyingStructureArgs {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  structureId: string;
  event?: Event;
}

export function resetQualifyingStructure({
  tournamentRecord,
  drawDefinition,
  event,
  structureId,
}: ResetQualifyingStructureArgs) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const structure = drawDefinition.structures?.find(
    (structure) => structure.stage === QUALIFYING && structure.structureId === structureId,
  );

  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  // a round robin qualifying structure is a CONTAINER: its matchUps live on its groups
  const groups = structuresOf(structure);
  const matchUps = groups ? groups.flatMap((group) => matchUpsOf(group) ?? []) : matchUpsOf(structure);

  const scoresPresent = matchUps?.some(
    ({ matchUpStatus, score }) =>
      checkScoreHasValue({ score }) ?? (!!matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus)),
  );
  if (scoresPresent) return { error: SCORES_PRESENT };

  const removedMatchUpIds = matchUps?.map(({ matchUpId }) => matchUpId) ?? [];

  // the emptied structure is left as a placeholder: each link it feeds keeps the places it held, recorded on the link,
  // since a link's qualifier count is otherwise read from the source's matchUps or groups, which the reset removes.
  // Counted before anything is emptied; the target (structure, entry round) is kept as it was.
  drawDefinition.links = drawDefinition.links?.map((link) => {
    if (link.source?.structureId !== structureId) return link;
    const qualifyingPositions = getLinkQualifiersCount({ drawDefinition, link });
    const { structureId: targetStructureId, roundNumber } = link.target;
    const placeholder: PendingQualifyingDrawLink = {
      linkType: POSITION,
      source: { structureId, qualifyingPositions, roundNumber: 0 },
      target: { structureId: targetStructureId, roundNumber, feedProfile: DRAW },
    };
    return placeholder;
  });

  structure.seedAssignments = [];
  if ('structures' in structure) {
    structure.structures = [];
  } else {
    structure.positionAssignments = [];
    structure.matchUps = [];
  }

  deleteMatchUpsNotice({
    tournamentId: tournamentRecord?.tournamentId,
    action: 'resetQualifyingStructure',
    matchUpIds: removedMatchUpIds,
    drawDefinition,
  });

  modifyDrawNotice({
    tournamentId: tournamentRecord?.tournamentId,
    eventId: event?.eventId,
    drawDefinition,
    structureIds: [structure.structureId],
  });

  return { ...SUCCESS };
}
