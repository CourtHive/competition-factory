import { roundRobinWithPlayoffsTest } from '@Tests/mutations/drawDefinitions/structures/roundRobin/roundRobinWithPlayoffsTest';
import { assignIndividualParticipants } from '@Tests/mutations/utilities/assignIndividualParticipants';
import { generateTeamTournament } from '@Tests/mutations/participants/team/generateTestTeamTournament';
import { generateFMLC } from '@Tests/mutations/drawDefinitions/primitives/firstMatchLoserConsolation';
import { replacementTest } from '@Tests/mutations/drawDefinitions/structures/byeReplacementStressTest';
import { verifyStructure } from '@Tests/mutations/drawDefinitions/primitives/verifyStructure';
import { avoidanceTest } from '@Tests/mutations/drawDefinitions/avoidance/avoidanceTest';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { generateMatchUpOutcome } from '@Tests/helpers/generateMatchUpOutcome';
import { getFpMap } from '@Tests/queries/scales/awardTestUtils';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import {
  completeMatchUp,
  verifyMatchUps,
  verifySideNumbers,
} from '@Tests/mutations/drawDefinitions/primitives/verifyMatchUps';

// constants
import { ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { SINGLES_MATCHUP } from '@Constants/matchUpTypes';
import { SINGLES } from '@Constants/eventConstants';

function generateDraw(drawProfile: Record<string, unknown>) {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawType: SINGLE_ELIMINATION, ...drawProfile }] });
  tournamentEngine.setState(tournamentRecord);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structureId = drawDefinition.structures[0].structureId;
  return { drawDefinition, structureId };
}

describe('draw test primitives', () => {
  it('a round count of zero fails for a round with four upcoming matches', () => {
    const { drawDefinition, structureId } = generateDraw({ drawSize: 8 });
    verifyMatchUps({ drawDefinition, structureId, expectedRoundUpcoming: [4, 0, 0] });
    expect(() => verifyMatchUps({ drawDefinition, structureId, expectedRoundUpcoming: [0] })).toThrow();
  });

  it('asking for no positions in an absent round compares an empty list', () => {
    const { drawDefinition, structureId } = generateDraw({ drawSize: 8 });
    expect(() => verifySideNumbers({ drawDefinition, structureId, expectedDrawPositions: { 5: [] } })).not.toThrow();
    // an expected position in an absent round is an assertion failure, not a TypeError
    expect(() =>
      verifySideNumbers({
        drawDefinition,
        structureId,
        expectedDrawPositions: {
          5: [
            [
              [1, 2],
              [1, 2],
            ],
          ],
        },
      }),
    ).toThrow(/expected/);
  });

  it('completes a matchUp with an empty score string as it does with none', () => {
    const { drawDefinition, structureId } = generateDraw({ drawSize: 8 });
    const result = completeMatchUp({
      roundPosition: 1,
      roundNumber: 1,
      scoreString: '',
      winningSide: 1,
      drawDefinition,
      structureId,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
  });

  it('zero expected qualifier seats fails with a reserved qualifier', () => {
    const { drawDefinition, structureId } = generateDraw({ drawSize: 8, qualifiersCount: 1 });
    const qualifiers = drawDefinition.structures[0].positionAssignments.filter((a) => a.qualifier);
    expect(qualifiers.length).toEqual(1);
    verifyStructure({ drawDefinition, structureId, expectedQualifierAssignments: 1 });
    expect(() => verifyStructure({ drawDefinition, structureId, expectedQualifierAssignments: 0 })).toThrow();
  });

  it('the bye distribution covers every first-round seat', () => {
    const { drawDefinition, structureId } = generateDraw({ drawSize: 8, participantsCount: 6 });
    const { byeAssignedDrawPositions, filteredQuarters }: any = verifyStructure({ drawDefinition, structureId });
    expect(byeAssignedDrawPositions.length).toEqual(2);
    expect(Math.max(...byeAssignedDrawPositions)).toBeGreaterThan(4);
    expect(filteredQuarters.length).toEqual(4);
    expect(filteredQuarters.flat().sort((a, b) => a - b)).toEqual([...byeAssignedDrawPositions].sort((a, b) => a - b));
  });

  const playoffGroups = [
    {
      finishingPositions: [1],
      structureName: 'Playoff 1',
      positionAssignmentsCount: 4,
      participantIdsCount: 4,
      byesCount: 0,
    },
    {
      finishingPositions: [2],
      structureName: 'Playoff 2',
      positionAssignmentsCount: 4,
      participantIdsCount: 4,
      byesCount: 0,
    },
  ];

  it('an extra expected finishing group fails', () => {
    roundRobinWithPlayoffsTest({ drawSize: 16, groupSize: 4, playoffGroups, finishingGroupSizes: [4, 4, 4, 4] });
    expect(() =>
      roundRobinWithPlayoffsTest({ drawSize: 16, groupSize: 4, playoffGroups, finishingGroupSizes: [4, 4, 4, 4, 4] }),
    ).toThrow();
  });

  it('reads the seats of a round-robin playoff from its groups', () => {
    const roundRobinPlayoff = [{ ...playoffGroups[0], drawType: ROUND_ROBIN }, playoffGroups[1]];
    expect(() =>
      roundRobinWithPlayoffsTest({
        playoffGroups: roundRobinPlayoff,
        finishingGroupSizes: [4, 4, 4, 4],
        drawSize: 16,
        groupSize: 4,
      }),
    ).not.toThrow();
  });

  it('requests zero seeds when the caller asks for zero', () => {
    const { drawDefinition } = avoidanceTest({
      avoidance: { policyName: 'Nationality Code', policyAttributes: [{ key: 'person.nationalityCode' }] },
      participantType: INDIVIDUAL,
      eventType: SINGLES,
      seedsCount: 0,
    });
    const seeded = drawDefinition.structures[0].seedAssignments?.filter((a) => a.participantId) ?? [];
    expect(seeded.length).toEqual(0);
  });

  const countByes = () => {
    const { tournamentRecord } = tournamentEngine.getTournament();
    const drawDefinition = tournamentRecord.events[0].drawDefinitions[0];
    const { positionAssignments } = getPositionAssignments({ drawDefinition, structure: drawDefinition.structures[0] });
    return positionAssignments.filter((assignment) => assignment.bye).length;
  };

  it('a bye limit of zero leaves no byes and a limit of one leaves one', () => {
    for (let i = 0; i < 3; i++) {
      replacementTest({ drawSize: 32, drawType: SINGLE_ELIMINATION, byeLimit: 0 });
      expect(countByes()).toEqual(0);
    }
    replacementTest({ drawSize: 32, drawType: SINGLE_ELIMINATION, byeLimit: 1 });
    expect(countByes()).toEqual(1);
  });
});

describe('other test fixtures and harness', () => {
  const byeSides = [
    { sideNumber: 1, bye: true, drawPosition: 1 },
    { sideNumber: 2, bye: true, drawPosition: 2 },
  ];

  it.each([1, 2])('flags an award to side %s when both sides are byes', (winningSide) => {
    const violations = getInvariantViolations({
      matchUps: [{ matchUpId: 'm1', matchUpStatus: COMPLETED, winningSide, sides: byeSides } as any],
    });
    expect(violations.map((violation) => violation.rule)).toContain('BYE_WON');
  });

  it('labels each score string with its own side for a side-two winner', () => {
    const outcome = generateMatchUpOutcome({
      setValues: [
        [2, 6],
        [3, 6],
      ],
    });
    expect(outcome.winningSide).toEqual(2);
    expect(outcome.score.scoreStringSide1).toEqual('2-6 3-6');
    expect(outcome.score.scoreStringSide2).toEqual('6-2 6-3');

    const sideOne = generateMatchUpOutcome({
      setValues: [
        [6, 2],
        [6, 3],
      ],
    });
    expect(sideOne.score.scoreStringSide1).toEqual('6-2 6-3');
    expect(sideOne.score.scoreStringSide2).toEqual('2-6 3-6');
  });

  it("stores the caller's valueGoal", () => {
    const { tournamentRecord, valueGoal } = generateTeamTournament({ doublesCount: 1, singlesCount: 3, valueGoal: 3 });
    expect(valueGoal).toEqual(3);
    expect(tournamentRecord.events?.[0].tieFormat?.winCriteria?.valueGoal).toEqual(3);
    // without one, the fixture still computes a majority of the rubbers
    expect(generateTeamTournament({ doublesCount: 1, singlesCount: 2 }).valueGoal).toEqual(2);
  });

  it('reports an individual with no draws', () => {
    const participants = [{ person: { personId: 'p0' } }, { person: { personId: 'p1' }, draws: [] }];
    expect(getFpMap(participants, { p1: [{ drawId: 'd1', points: 5 }] })).toEqual([
      [[], undefined, undefined],
      [[], undefined, 5],
    ]);
  });

  it('pairs each finishing range with the award for the same draw', () => {
    const participants = [
      {
        person: { personId: 'p2' },
        draws: [
          { drawId: 'd2', structureParticipation: [{ winCount: 2 }], finishingPositionRange: [1, 1] },
          { drawId: 'd1', structureParticipation: [{ winCount: 0 }], finishingPositionRange: [5, 8] },
        ],
      },
    ];
    const personPoints = {
      p2: [
        { drawId: 'd1', points: 10 },
        { drawId: 'd2', points: 100 },
      ],
    };
    const fpMap = getFpMap(participants, personPoints);
    expect(fpMap).toEqual([[[2], '1-1', 100]]);
  });

  it('seeds only the participants that exist', () => {
    const { drawDefinition, mainStructureId } = generateFMLC({ drawSize: 8, participantsCount: 2, seedsCount: 3 });
    const structure = drawDefinition.structures?.find((s) => s.structureId === mainStructureId);
    const seeded = structure?.seedAssignments?.filter((a) => a.participantId) ?? [];
    expect(seeded.length).toEqual(2);
  });

  it('skips an unassigned team and a team match without tie lines', () => {
    const drawDefinition = { drawId: 'd1', structures: [{ positionAssignments: [{ drawPosition: 1 }] }] };
    const teamParticipants = [{ participantId: 'unassigned', individualParticipantIds: ['i1'] }];
    const teamMatchUps = [
      { tieMatchUps: [{ matchUpId: 't1', matchUpType: SINGLES_MATCHUP, sides: [{ drawPosition: 1 }] }] },
    ];
    expect(() => assignIndividualParticipants({ drawDefinition, teamParticipants, teamMatchUps })).not.toThrow();
    expect(() =>
      assignIndividualParticipants({ drawDefinition, teamParticipants, teamMatchUps: [{ matchUpId: 'dual' }] }),
    ).not.toThrow();
  });
});
