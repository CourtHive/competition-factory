import { getDrawStructures, findStructure } from '@Acquire/findStructure';
import { filterMatchUps } from '@Query/filterMatchUps';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { COMPASS, CONTAINER, ITEM, MAIN, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';

function compassTournament() {
  const {
    tournamentRecord,
    eventIds: [eventId],
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, drawType: COMPASS }],
  });
  tournamentEngine.setState(tournamentRecord);
  const sequences = tournamentEngine.getTournamentStructures().structures.map((s: any) => s.stageSequence);
  return { eventId, drawId, sequences };
}

describe('stage sequence filters', () => {
  it('selects stage sequence 1 whether it is given as a string or a number', () => {
    const { eventId, drawId, sequences } = compassTournament();
    expect(sequences).toContain(2);

    for (const stageSequences of [['1'], [1]]) {
      let result: any = tournamentEngine.getEventStructures({ eventId, stageSequences });
      expect(result.structures.length).toBeGreaterThan(0);
      expect(result.structures.every((s: any) => s.stageSequence === 1)).toEqual(true);

      result = tournamentEngine.getTournamentStructures({ stageSequences });
      expect(result.structures.length).toBeGreaterThan(0);
      expect(result.structures.every((s: any) => s.stageSequence === 1)).toEqual(true);

      const drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
      result = getDrawStructures({ drawDefinition, stageSequences });
      expect(result.structures.map((s: any) => s.stage)).toEqual([MAIN]);

      const matchUps = tournamentEngine.allTournamentMatchUps({ contextFilters: { stageSequences } }).matchUps;
      expect(matchUps.length).toBeGreaterThan(0);
      expect(matchUps.every((m: any) => m.stageSequence === 1)).toEqual(true);
    }
  });

  it('does not select stage sequence 2 for a filter of 1', () => {
    const matchUps: any[] = [
      { matchUpId: 'a', stageSequence: 1 },
      { matchUpId: 'b', stageSequence: 2 },
    ];
    expect(filterMatchUps({ matchUps, stageSequences: [2] }).map((m) => m.matchUpId)).toEqual(['b']);
    expect(filterMatchUps({ matchUps, stageSequences: ['1'] }).map((m) => m.matchUpId)).toEqual(['a']);
    expect(filterMatchUps({ matchUps, stageSequences: [0] })).toEqual([]);
  });
});

describe('court filters', () => {
  it('keeps a match on its assigned court when allocatedCourts also list that court', () => {
    const {
      tournamentRecord,
      venueIds: [venueId],
    } = mocksEngine.generateTournamentRecord({
      venueProfiles: [{ courtsCount: 2 }],
      drawProfiles: [{ drawSize: 4 }],
    });
    tournamentEngine.setState(tournamentRecord);
    const courtId = tournamentEngine.getVenuesAndCourts().courts[0].courtId;

    const record: any = tournamentEngine.getTournament().tournamentRecord;
    const matchUp = record.events[0].drawDefinitions[0].structures[0].matchUps[0];
    matchUp.schedule = { ...(matchUp.schedule ?? {}), courtId, venueId, allocatedCourts: [{ courtId, venueId }] };
    tournamentEngine.setState(record);

    const result: any = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { courtIds: [courtId] } });
    expect(result.matchUps.map((m: any) => m.matchUpId)).toEqual([matchUp.matchUpId]);
  });
});

describe('finding a round robin group', () => {
  it('returns the container for a group with no structureType tag', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: ROUND_ROBIN, drawSize: 8, structureOptions: { groupSize: 4 } }],
    });
    const drawDefinition: any = (tournamentRecord as any).events[0].drawDefinitions[0];
    const container: any = drawDefinition.structures[0];
    expect(container.structureType).toEqual(CONTAINER);
    const group = container.structures[0];
    expect(group.structureType).toEqual(ITEM);

    let result: any = findStructure({ drawDefinition, structureId: group.structureId });
    expect(result.containingStructure?.structureId).toEqual(container.structureId);

    delete group.structureType;
    result = findStructure({ drawDefinition, structureId: group.structureId });
    expect(result.structure.structureId).toEqual(group.structureId);
    expect(result.containingStructure?.structureId).toEqual(container.structureId);

    result = findStructure({ drawDefinition, structureId: container.structureId });
    expect(result.containingStructure).toBeUndefined();
  });
});

describe('explicit zero filters', () => {
  it('treats stageSequence 0 and roundTarget 0 as values when selecting structures', () => {
    const { eventId } = compassTournament();
    const drawDefinition: any = tournamentEngine.getEvent({ eventId }).event.drawDefinitions[0];
    expect(getDrawStructures({ drawDefinition }).structures.length).toBeGreaterThan(0);

    let result: any = getDrawStructures({ drawDefinition, stageSequence: 0 });
    expect(result.structures).toEqual([]);
    result = getDrawStructures({ drawDefinition, roundTarget: 0 });
    expect(result.structures).toEqual([]);

    result = tournamentEngine.getEventStructures({ eventId, stageSequence: 0 });
    expect(result.structures).toEqual([]);
    result = tournamentEngine.getTournamentStructures({ roundTarget: 0 });
    expect(result.structures).toEqual([]);
  });

  it('treats roundNumber 0 and roundPosition 0 as values when filtering matchUps', () => {
    const matchUps: any[] = [
      { matchUpId: 'a', roundNumber: 1, roundPosition: 1 },
      { matchUpId: 'b', roundNumber: 2, roundPosition: 2 },
    ];
    expect(filterMatchUps({ matchUps, roundNumbers: [2] }).map((m) => m.matchUpId)).toEqual(['b']);
    expect(filterMatchUps({ matchUps, roundNumbers: [0] })).toEqual([]);
    expect(filterMatchUps({ matchUps, roundPositions: [0] })).toEqual([]);
    expect(filterMatchUps({ matchUps, roundPositions: [0, 1] }).map((m) => m.matchUpId)).toEqual(['a']);
  });
});
