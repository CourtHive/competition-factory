import { generateTieMatchUpScore } from '@Query/matchUp/tieMatchUpScore/generateTieMatchUpScore';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

describe('team tie scoring', () => {
  it('awards a collection group with the default majority to the side that won most of its lines', () => {
    // no winCriteria on the group: the default is a majority of the group's matchUps
    const tieFormat = {
      winCriteria: { aggregateValue: true },
      collectionGroups: [{ groupNumber: 1, groupValue: 4 }],
      collectionDefinitions: [
        {
          collectionId: 'c1',
          collectionName: 'Group Singles',
          matchUpFormat: 'SET3-S:6/TB7',
          collectionGroupNumber: 1,
          matchUpType: SINGLES,
          matchUpCount: 3,
          matchUpValue: 1,
        },
      ],
    };
    const matchUp = {
      matchUpId: 'm1',
      tieFormat,
      tieMatchUps: [1, 2, 3].map((collectionPosition) => ({
        collectionId: 'c1',
        matchUpStatus: COMPLETED,
        collectionPosition,
        winningSide: 1,
      })),
    };
    const result: any = generateTieMatchUpScore({ matchUp: matchUp as any, tieFormat: tieFormat as any });
    expect(result.scoreStringSide1).toBe('4-0');
  });

  it('offers ASSIGN on a line only for a side, with the profiles of the players it offers', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 2, eventType: TEAM }], setState: true });
    const line = tournamentEngine
      .allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [SINGLES] } })
      .matchUps.find(({ sides }) => sides?.every((side) => !side.participantId))!;
    expect(line).toBeDefined();

    const assignAction = (sideNumber?: number) =>
      tournamentEngine
        .matchUpActions({ drawId, matchUpId: line.matchUpId, sideNumber })
        .validActions?.find(({ type }) => type === ASSIGN_PARTICIPANT);

    expect(assignAction()).toBeUndefined();

    const forSide = assignAction(1);
    expect(forSide.availableParticipantIds.length).toBeGreaterThan(0);
    expect(forSide.availableParticipants.map(({ participantId }) => participantId)).toEqual(
      forSide.availableParticipantIds,
    );
  });
});
