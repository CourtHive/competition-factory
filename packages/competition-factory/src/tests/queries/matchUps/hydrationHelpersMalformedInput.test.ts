import { getMatchUpContribution } from '@Query/matchUps/roundRobinTally/getParticipantResults';
import { getCollectionAssignment } from '@Query/matchUps/getCollectionAssignment';
import { getAggregateTeamResults } from '@Query/scales/getAggregateTeamResults';
import { getMappedStructureMatchUps } from '@Query/matchUps/getMatchUpsMap';
import { describe, expect, it } from 'vitest';

// constants
import { INDIVIDUAL, PAIR, TEAM as TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

/**
 * Internal query helpers called with input their declared types allow but their callers never pass. Each used to
 * throw or return NaN.
 */

describe('query helpers given incomplete input', () => {
  it('returns no matchUps from a structure lookup given neither map', () => {
    expect(getMappedStructureMatchUps({ structureId: 'absent' })).toEqual([]);
  });

  it('returns an empty side assignment when a dual has neither draw positions nor side lineUps', () => {
    const result = getCollectionAssignment({ positionAssignments: [], collectionPosition: 1, collectionId: 'c' });
    expect(result).toEqual({ sideNumberCollectionAssignment: {} });
  });

  it('counts no games for a manually scored dual whose score has no sets', () => {
    const matchUp: any = {
      tieFormat: {
        collectionDefinitions: [{ collectionId: 'c', matchUpType: SINGLES, matchUpCount: 1, scoreValue: 1 }],
        winCriteria: { valueGoal: 1 },
      },
      sides: [
        { sideNumber: 1, participantId: 'team1' },
        { sideNumber: 2, participantId: 'team2' },
      ],
      score: { scoreStringSide1: '1-0', scoreStringSide2: '0-1' },
      matchUpStatus: COMPLETED,
      disableAutoCalc: true,
      matchUpType: TEAM,
      matchUpId: 'dual',
      tieMatchUps: [],
      winningSide: 1,
    };
    const { contribution } = getMatchUpContribution({ matchUp });
    expect([contribution.team1.gamesWon, contribution.team1.gamesLost]).toEqual([0, 0]);
    expect([contribution.team2.gamesWon, contribution.team2.gamesLost]).toEqual([0, 0]);
    expect(contribution.team1.matchUpsWon).toEqual(1);
  });

  it('does not read a team from a pair that has a single individual', () => {
    const individual = (participantId: string) => ({
      person: { standardFamilyName: participantId, standardGivenName: 'Player' },
      participantType: INDIVIDUAL,
      participantRole: COMPETITOR,
      participantId,
    });
    const tournamentRecord: any = {
      tournamentId: 'aggregate',
      participants: [
        individual('a'),
        individual('b'),
        {
          participantType: TEAM_PARTICIPANT,
          individualParticipantIds: ['a', 'b'],
          participantRole: COMPETITOR,
          participantId: 'team',
        },
        { participantType: PAIR, individualParticipantIds: ['a'], participantRole: COMPETITOR, participantId: 'pair' },
      ],
    };
    // the call passes its arguments on to the participant query; these reach the grouping read with a PAIR
    let result: any = getAggregateTeamResults({
      participantFilters: { participantTypes: [PAIR] },
      withIndividualParticipants: true,
      tournamentRecord,
    } as any);
    expect(result.success).toEqual(true);
  });
});
