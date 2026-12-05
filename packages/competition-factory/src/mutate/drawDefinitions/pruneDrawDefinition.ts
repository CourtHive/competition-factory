import { deleteMatchUpsNotice, modifyDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { analyzeDraws, type DrawsAnalysis, type StructureAnalysis } from '@Query/tournaments/analyzeDraws';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { getMatchUpId } from '@Functions/global/extractors';
import { getDrawStructures } from '@Acquire/findStructure';

// constants and types
import { MISSING_DRAW_DEFINITION, MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { MAIN } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { MatchUp, DrawDefinition, Tournament } from '@Types/tournamentTypes';

type PruneDrawDefinitionArgs = {
  matchPlayDrawPositions?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  drawId?: string;
};
export function pruneDrawDefinition({
  matchPlayDrawPositions = true, // when simply extracting matchUps for aggregation, drawPositions are unnecessary
  tournamentRecord,
  drawDefinition,
  drawId,
}: PruneDrawDefinitionArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  let relevantMatchUps: MatchUp[] = [];

  // a tournamentRecord is present, so the analysis is returned
  const { drawsAnalysis } = analyzeDraws({ tournamentRecord }) as { drawsAnalysis: DrawsAnalysis };
  if (drawsAnalysis.canBePruned.includes(drawId as string)) {
    const isMatchPlay = drawsAnalysis.matchPlay.includes(drawId as string);
    const drawAnalysis = drawsAnalysis.drawAnalysis[drawId!];
    const {
      structures: [mainStructure],
    } = getDrawStructures({
      stageSequence: 1,
      drawDefinition,
      stage: MAIN,
    });

    // a round robin MAIN is a CONTAINER of groups: it has no draw size to reduce, so it is not pruned
    if (mainStructure && 'structures' in mainStructure) return { ...SUCCESS, matchUps: relevantMatchUps };

    // a prunable draw's analysis holds its MAIN structure, with its rounds profiled; a drawDefinition whose MAIN the
    // analysis did not profile has nothing to prune
    const structureData = drawAnalysis?.structuresData?.find(
      ({ structureId }) => mainStructure?.structureId === structureId,
    ) as (StructureAnalysis & { inactiveRounds: number[] }) | undefined;
    if (!mainStructure || !structureData?.inactiveRounds) return { ...SUCCESS, matchUps: relevantMatchUps };

    const matchUps = (matchUpsOf(mainStructure) ?? []).toSorted((a: any, b: any) => a.roundPosition - b.roundPosition);
    relevantMatchUps = matchUps.filter(
      ({ roundNumber }) => !structureData.inactiveRounds.includes(roundNumber as number),
    );
    const relevantMatchUpIds = relevantMatchUps.map(getMatchUpId);
    const deletedMatchUpIds = matchUps.map(getMatchUpId).filter((matchUpId) => !relevantMatchUpIds.includes(matchUpId));

    // only ifMatchPlay can the positionAssignments be reallocated
    if (isMatchPlay) {
      const matchPlayMatchUps = relevantMatchUps
        .filter(({ roundNumber }) => !structureData.inactiveRounds.includes(roundNumber as number))
        .filter(({ winningSide }) => winningSide);

      const matchPlayMatchUpIds = matchPlayMatchUps.map(getMatchUpId);
      const matchUpIdsToDelete = relevantMatchUpIds.filter((matchUpId) => !matchPlayMatchUpIds.includes(matchUpId));
      deletedMatchUpIds.push(...matchUpIdsToDelete);

      const existingDrawPositionPairings = matchPlayMatchUps
        .flatMap((matchUp) => matchUp.drawPositions ?? [])
        .filter(Boolean);
      const existingDrawPositions: number[] = existingDrawPositionPairings.flat();
      const drawPositionsMap = Object.assign(
        {},
        ...existingDrawPositions.map((drawPosition, i) => ({
          [drawPosition]: i + 1,
        })),
      );

      matchPlayMatchUps.forEach((matchUp: any) => {
        const before = JSON.stringify(matchUp.drawPositions);
        if (matchPlayDrawPositions) {
          // Renumbering, and self-normalising: `drawPositionsMap` assigns 1..n in the order the
          // positions are encountered, so the output is ascending whatever the input was. Still a
          // writer — see the canonical statement in `getOrderedDrawPositions`.
          matchUp.drawPositions = matchUp.drawPositions.map((drawPosition: number) => drawPositionsMap[drawPosition]);
        } else {
          delete matchUp.drawPositions;
        }
        // a kept matchUp whose drawPositions were renumbered or dropped is a modified matchUp
        if (JSON.stringify(matchUp.drawPositions) !== before) {
          modifyMatchUpNotice({
            tournamentId: tournamentRecord?.tournamentId,
            structureId: mainStructure.structureId,
            drawDefinition,
            matchUp,
          });
        }
      });

      if (matchPlayDrawPositions) {
        const updatedPositionAssignments = positionAssignmentsOf(mainStructure)
          ?.filter((assignment) => existingDrawPositions.includes(assignment.drawPosition))
          .map((assignment) => {
            assignment.drawPosition = drawPositionsMap[assignment.drawPosition];
            return assignment;
          });

        mainStructure.positionAssignments = updatedPositionAssignments;
      } else {
        mainStructure.positionAssignments = [];
      }
      mainStructure.matchUps = matchPlayMatchUps;
      relevantMatchUps = matchPlayMatchUps;
    }

    deleteMatchUpsNotice({
      tournamentId: tournamentRecord?.tournamentId,
      matchUpIds: deletedMatchUpIds,
      drawDefinition,
    });
    modifyDrawNotice({ drawDefinition });
  }

  return { ...SUCCESS, matchUps: relevantMatchUps };
}
