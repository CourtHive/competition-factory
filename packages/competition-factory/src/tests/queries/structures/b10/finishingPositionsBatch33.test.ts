import { getPlayoffRoundsRanges } from '@Query/drawDefinition/getSourceRounds';
import { getStructureGroups } from '@Query/structure/getStructureGroups';
import { createSubOrderMap } from '@Query/structure/createSubOrderMap';
import { positionIsInRange } from '@Query/structure/structureUtils';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MAIN, QUALIFYING, ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF, TOP_DOWN } from '@Constants/drawDefinitionConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { POSITION_ACTIONS } from '@Constants/extensionConstants';

function groupOrders(eventId: string) {
  const structure = tournamentEngine.getEventData({ eventId }).eventData.drawsData[0].structures[0];
  return Object.fromEntries(
    structure.participantResults.map(({ participantId, participantResult }: any) => [
      participantId,
      participantResult.groupOrder,
    ]),
  );
}

describe('round robin finishing positions', () => {
  it('ranks two completed groups of four by group order', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: ROUND_ROBIN, drawSize: 8, structureOptions: { groupSize: 4 } }],
      completeAllMatchUps: true,
    });
    tournamentEngine.setState(tournamentRecord);
    const orders = groupOrders(eventId);

    const positions: any = tournamentEngine.getParticipantIdFinishingPositions({ drawId });
    for (const [participantId, groupOrder] of Object.entries<number>(orders)) {
      expect(positions[participantId].finishingPositionRange).toEqual([groupOrder * 2 - 1, groupOrder * 2]);
    }
  });

  it('places group players around a playoff without inverted ranges', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawType: ROUND_ROBIN_WITH_PLAYOFF,
          drawSize: 8,
          structureOptions: { groupSize: 4, playoffGroups: [{ finishingPositions: [1], structureName: 'Gold' }] },
        },
      ],
      completeAllMatchUps: true,
    });
    tournamentEngine.setState(tournamentRecord);
    const orders = groupOrders(eventId);

    const positions: any = tournamentEngine.getParticipantIdFinishingPositions({ drawId });
    for (const [participantId, groupOrder] of Object.entries<number>(orders)) {
      for (const [min, max] of positions[participantId].finishingPositionRanges) expect(min).toBeLessThanOrEqual(max);
      if (groupOrder === 1) expect(positions[participantId].finishingPositionRanges).toContainEqual([1, 2]);
      else expect(positions[participantId].finishingPositionRange).toEqual([groupOrder * 2 - 1, groupOrder * 2]);
    }
  });

  it('reports positions for qualifying groups feeding an elimination main draw', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawSize: 8,
          qualifyingProfiles: [
            {
              structureProfiles: [
                { drawSize: 8, drawType: ROUND_ROBIN, qualifyingPositions: 2, structureOptions: { groupSize: 4 } },
              ],
            },
          ],
        },
      ],
      completeAllMatchUps: true,
    });
    tournamentEngine.setState(tournamentRecord);

    const positions: any = tournamentEngine.getParticipantIdFinishingPositions({ drawId });
    expect(positions.error).toBeUndefined();
    expect(Object.keys(positions).length).toBeGreaterThan(0);
  });
});

describe('structure groups', () => {
  const structure = (structureId: string, stage: string) => ({ structureId, stage, matchUps: [] });
  const link = (source: string, target: string) => ({
    linkType: 'WINNER',
    source: { structureId: source, finishingPositions: [1] },
    target: { structureId: target, feedProfile: TOP_DOWN, roundNumber: 1 },
  });

  it('keeps a linked qualifier’s targets and resolves its root stage through the Map', () => {
    const drawDefinition: any = {
      structures: [structure('q', QUALIFYING), structure('m', MAIN)],
      links: [link('q', 'm')],
    };
    const { structureProfiles } = getStructureGroups({ drawDefinition });
    expect(structureProfiles.q.targets).toEqual(['m']);
    expect(structureProfiles.m.sources).toEqual(['q']);
    expect(structureProfiles.q.rootStage).toEqual(MAIN);
  });

  it('returns each disconnected linked pair as its own group', () => {
    const drawDefinition: any = {
      structures: ['a', 'b', 'c', 'd'].map((id) => structure(id, MAIN)),
      links: [link('a', 'b'), link('c', 'd')],
    };
    const { structureGroups, allStructuresLinked } = getStructureGroups({ drawDefinition });
    expect(structureGroups.map((group) => [...group].sort())).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(allStructuresLinked).toEqual(false);
  });
});

describe('finishing range helpers', () => {
  it('refuses a playoff round that has no loser range', () => {
    const result: any = getPlayoffRoundsRanges({ playoffSourceRounds: [2], roundProfile: { 1: {} } });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('does not treat a fractional finishing position range as valid', () => {
    expect(positionIsInRange({ position: 1.5, rangeDefinition: [1.5, 3.5] })).toEqual(false);
  });

  it('keeps distinct stored subOrders as they are', () => {
    const { subOrderMap } = createSubOrderMap({
      positionAssignments: [
        { drawPosition: 1, participantId: 'a', subOrder: 9 },
        { drawPosition: 2, participantId: 'b', subOrder: 4 },
      ] as any,
    });
    expect(subOrderMap).toEqual({ a: 9, b: 4 });
  });
});

describe('structure report position actions', () => {
  it('counts the first action of a draw that has no initial main snapshot', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    const record: any = tournamentRecord;
    const drawDefinition = record.events[0].drawDefinitions[0];
    drawDefinition.extensions = [
      ...(drawDefinition.extensions ?? []),
      {
        name: POSITION_ACTIONS,
        value: [
          {
            name: 'swapDrawPositionAssignments',
            structureId: drawDefinition.structures[0].structureId,
            drawPositions: [1, 2],
          },
        ],
      },
    ];
    tournamentEngine.setState(record);

    const { eventStructureReports }: any = tournamentEngine.getStructureReports();
    const report = eventStructureReports.find((r: any) => r.eventId === eventId);
    expect(report.totalPositionManipulations).toEqual(1);
  });
});
