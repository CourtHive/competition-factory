import { getPositionedParticipants } from '@Query/drawDefinition/avoidance/getPositionedParticipants';
import { getAvoidanceConflicts } from '@Query/drawDefinition/avoidance/getAvoidanceConflicts';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { POLICY_TYPE_AVOIDANCE } from '@Constants/policyConstants';
import { FEED_IN } from '@Constants/drawDefinitionConstants';

const nationalityAvoidance = {
  [POLICY_TYPE_AVOIDANCE]: { roundsToSeparate: 1, policyAttributes: [{ key: 'person.nationalityCode' }] },
};

describe('avoidance groups participants by the drawPositions that meet', () => {
  /**
   * A FEED_IN draw of 12 has fed positions 1-4 (no first-round opponent) and first-round pairs [5,6] ... [11,12].
   * Conflicts were counted over the positioned list chunked in twos, which paired fed positions 1 and 2 (and 3 and 4)
   * as if they met: one nationality throughout reported conflicts for opponents that do not exist.
   */
  it('reports only conflicts between first-round opponents', () => {
    let result: any = mocksEngine.generateTournamentRecord({
      participantsProfile: { nationalityCodesCount: 1 },
      policyDefinitions: nationalityAvoidance,
      drawProfiles: [{ drawType: FEED_IN, drawSize: 12, seedsCount: 0, automated: false }],
      nonRandom: 1,
    });
    expect(result.success).toBe(true);
    tournamentEngine.setState(result.tournamentRecord);
    const drawId = result.drawIds[0];
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    result = tournamentEngine.automatedPositioning({ drawId, structureId });
    expect(result.success).toBe(true);

    const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } });
    const nationality = (side) => side?.participant?.person?.nationalityCode;
    const firstRoundConflicts = matchUps.filter(({ sides }) => {
      const [first, second] = (sides ?? []).map(nationality);
      return first && first === second;
    }).length;
    expect(result.conflicts?.unseededConflicts ?? 0).toEqual(firstRoundConflicts);
  });

  it('a round robin group with an empty seat has no conflict to read from it', () => {
    const groupedParticipants = [[{ drawPosition: 1, participantId: 'a', values: ['X'] }, undefined]];
    expect(getAvoidanceConflicts({ isRoundRobin: true, groupedParticipants })).toEqual([]);

    const conflicted = [
      [
        { drawPosition: 1, participantId: 'a', values: ['X'] },
        undefined,
        { drawPosition: 3, participantId: 'c', values: ['X'] },
      ],
    ];
    expect(getAvoidanceConflicts({ isRoundRobin: true, groupedParticipants: conflicted })).toEqual([[1, 3]]);
  });

  it('an empty seat takes no values from a participant without a participantId', () => {
    const participantsWithGroupings: any[] = [
      { participantId: 'a', person: { nationalityCode: 'USA' } },
      { person: { nationalityCode: 'CAN' } },
    ];
    const positioned = getPositionedParticipants({
      candidatePositionAssignments: [{ drawPosition: 1, participantId: 'a' }, { drawPosition: 2 }],
      policyAttributes: [{ key: 'person.nationalityCode' }],
      participantsWithGroupings,
      idCollections: {},
    });
    expect(positioned[0].values).toEqual(['USA']);
    expect(positioned[1].values).toBeUndefined();
  });
});
