import { POLICY_ROUND_ROBIN_TALLY_DEFAULT } from '@Fixtures/policies/POLICY_ROUND_ROBIN_TALLY_DEFAULT';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';

// drawPosition 1 wins two matchUps and concedes a WALKOVER; drawPosition 2 also wins two, and loses to 1. Without a
// tally policy 1 heads the group on head to head; the attached policy puts a walkover conceder at the bottom.
const outcomes = [
  { drawPositions: [1, 2], scoreString: '6-1 6-1', winningSide: 1 },
  { drawPositions: [1, 3], scoreString: '6-1 6-1', winningSide: 1 },
  { drawPositions: [1, 4], matchUpStatus: WALKOVER, winningSide: 2 },
  { drawPositions: [2, 3], scoreString: '6-2 6-2', winningSide: 1 },
  { drawPositions: [2, 4], scoreString: '6-2 6-2', winningSide: 1 },
  { drawPositions: [3, 4], scoreString: '6-3 6-3', winningSide: 1 },
];

it('finishing positions in participant views follow the attached round robin tally policy', () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, drawType: ROUND_ROBIN, outcomes }],
    policyDefinitions: POLICY_ROUND_ROBIN_TALLY_DEFAULT,
  });
  tournamentEngine.setState(tournamentRecord);

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const group = drawDefinition.structures[0].structures[0];
  const { positionAssignments } = getPositionAssignments({ structure: group });
  const conceder = positionAssignments.find(({ drawPosition }) => drawPosition === 1);
  const participantId = conceder?.participantId as string;
  const storedGroupOrder = conceder?.tally?.groupOrder;
  expect(storedGroupOrder).toEqual(4);

  const { participantMap } = tournamentEngine.getParticipants({ withRankingProfile: true });
  const finishingPositionRange = participantMap[participantId].draws[drawId].finishingPositionRange;
  expect(finishingPositionRange).toEqual([storedGroupOrder, storedGroupOrder]);
});
