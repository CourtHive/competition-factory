import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getDrawPosition } from '@Functions/global/extractors';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { findEvent } from '@Acquire/findEvent';
import { xa } from '@Tools/extractAttributes';
import { shuffleArray } from '@Tools/arrays';
import { randomInt } from '@Tools/math';
import { expect } from 'vitest';
import {
  replaceWithBye,
  removeAssignment,
  assignDrawPosition,
} from '@Tests/mutations/drawDefinitions/testingUtilities';

// constants
import { PARTICIPANT_ID } from '@Constants/attributeConstants';
import { SUCCESS } from '@Constants/resultConstants';

// pseudocode...
// 1. Generate drawType of drawSize
// 2. Shuffle all drawPositions
// 3. Replace X participants in shuffled order with BYEs
// 4. Shuffle all drawPositions
// 5. Replace Y BYEs in shuffled order with Alternates
// 6. Complete all draw matchUps
// 7. All matchUps should be either byeMatchUps or completedMatchUps
// 8. number of byeMatchUps + number of completedMatchUps should equal totalMatchUps

type ReplacementTestArgs = {
  /** the drawPositions to replace with BYEs; by default a shuffled selection of the participants' positions */
  positionsToReplaceWithBye?: number[];
  participantsCount?: number;
  byeLimit?: number;
  drawType?: string;
  drawSize: number;
  devMode?: boolean;
};

export function replacementTest(params: ReplacementTestArgs) {
  let { positionsToReplaceWithBye, participantsCount, byeLimit } = params;
  const { drawType, drawSize, devMode } = params;
  participantsCount = participantsCount || drawSize;
  const drawProfiles = [
    {
      drawSize,
      drawType,
      participantsCount,
    },
  ];

  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles,
  });

  tournamentEngine.setState(tournamentRecord);

  // returns the first structureId and its positionAssignments
  const { structureId, positionAssignments } = drawPositionAssignments({
    drawId,
  });

  // find all drawPositions assigned to participantIds and shuffle the array
  const participantDrawPositions = positionAssignments?.filter(xa(PARTICIPANT_ID)).map(getDrawPosition);
  const shuffledDrawPositions = shuffleArray(participantDrawPositions);

  // if no byeLimit or positionsToReplaceWithBye array is provided, replace all positions with BYEs
  // and then reassign a random number of them; a byeLimit of zero replaces none
  byeLimit = byeLimit ?? positionsToReplaceWithBye?.length;
  const replacementCount = byeLimit ?? shuffledDrawPositions.length;

  positionsToReplaceWithBye = positionsToReplaceWithBye ?? shuffledDrawPositions.slice(0, replacementCount);

  // replace subset of randomized drawPositions with BYEs
  positionsToReplaceWithBye.forEach((drawPosition: number) => {
    replaceWithBye({ drawId, structureId, drawPosition });
  });

  if (byeLimit === undefined) {
    // get the updated positionAssignments
    const { positionAssignments: updatedPositionAssignments } = drawPositionAssignments({ drawId });

    // shuffle updated positionAssignments and slice to select random number of drawPositions to assign
    const assignmentCount = randomInt(0, participantsCount);
    const drawPositionsToAssign = shuffleArray(updatedPositionAssignments?.map(xa('drawPosition')) ?? []).slice(
      0,
      assignmentCount,
    );

    // for each targeted drawPosition remove the BYE and assign participantId from availableParticipantIds
    drawPositionsToAssign.forEach((drawPosition) => {
      removeAssignment({ drawId, structureId, drawPosition });
      assignDrawPosition({ drawId, structureId, drawPosition });
    });
  }

  // determine the total number of matchUps (only one draw is present)
  const { matchUps: allMatchUps } = tournamentEngine.allTournamentMatchUps();
  const totalMatchUpsCount = allMatchUps.length;

  // complete all matchUps in the target draw
  const { tournamentRecord: updatedTournamentRecord } = tournamentEngine.getTournament();
  const { drawDefinition } = findEvent({
    tournamentRecord: updatedTournamentRecord,
    drawId,
  });
  mocksEngine.completeDrawMatchUps({ drawDefinition: drawDefinition as any });
  tournamentEngine.setState(updatedTournamentRecord);

  const result = tournamentEngine.tournamentMatchUps();
  const { byeMatchUps, completedMatchUps } = result;

  if (devMode) {
    // expect that all matchUps are either BYEs or COMPLETED
    // this is true if the combined count equals the totalMatchUpsCount
    expect(byeMatchUps.length + completedMatchUps.length).toEqual(totalMatchUpsCount);
  }

  return { ...SUCCESS };
}

function drawPositionAssignments({ drawId }: { drawId: string }) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const {
    structures: [{ structureId }],
  } = drawDefinition;
  const { positionAssignments } = getPositionAssignments({
    drawDefinition,
    structureId,
  });

  return { positionAssignments, drawDefinition, structureId };
}
