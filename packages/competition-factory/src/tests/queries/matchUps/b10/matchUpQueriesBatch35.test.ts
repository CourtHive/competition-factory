import { addStructureParticipation } from '@Query/matchUps/addStructureParticipation';
import { getCompetitionMatchUps } from '@Query/matchUps/getCompetitionMatchUps';
import { getMinFinishingPositionRange } from '@Functions/sorters/structureSort';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { matchUpSort } from '@Functions/sorters/matchUpSort';
import { roundSort } from '@Functions/sorters/roundSort';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';

function twoEvents() {
  const { tournamentRecord, eventIds } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }, { drawSize: 8 }],
  });
  tournamentEngine.setState(tournamentRecord);
  return eventIds;
}

describe('tournament matchUp queries', () => {
  it('returns the matchUps of the one event a context filter names', () => {
    const [eventId] = twoEvents();
    const { upcomingMatchUps, pendingMatchUps }: any = tournamentEngine.tournamentMatchUps({
      contextFilters: { eventIds: [eventId] },
    });
    expect(upcomingMatchUps).toHaveLength(4);
    expect(pendingMatchUps).toHaveLength(3);
    for (const matchUp of [...upcomingMatchUps, ...pendingMatchUps]) expect(matchUp.eventId).toEqual(eventId);
  });

  it('accepts an explicit false for a next-matchUp group', () => {
    twoEvents();
    const result: any = tournamentEngine.tournamentMatchUps({ nextMatchUps: { completed: false, upcoming: true } });
    expect(result.error).toBeUndefined();
    expect(result.upcomingMatchUps.length).toBeGreaterThan(0);
  });

  it("leaves the caller's request unchanged when reading all draw matchUps", () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    tournamentEngine.setState(tournamentRecord);
    const { drawDefinition, event } = tournamentEngine.getEvent({ drawId });
    const request: any = { drawDefinition, event };
    getAllDrawMatchUps(request);
    expect(request.requireParticipants).toBeUndefined();
  });

  it('refuses a null tournament-record collection like an absent one', () => {
    const result: any = getCompetitionMatchUps({ tournamentRecords: null } as any);
    expect(result.error).toEqual(MISSING_TOURNAMENT_RECORDS);
  });
});

describe('sorters', () => {
  const round = (roundNumber: number, eventName?: string) => ({
    eventName,
    eventId: 'e',
    stage: 'MAIN',
    stageSequence: 1,
    matchUpsCount: 2,
    roundNumber,
    minFinishingSum: 3,
  });

  it('orders round 2 before round 10 when their counts match', () => {
    expect([round(10, 'A'), round(2, 'A')].sort(roundSort).map((r) => r.roundNumber)).toEqual([2, 10]);
  });

  it('sorts rounds of an event without a name', () => {
    expect(() => [round(1), round(2)].sort(roundSort)).not.toThrow();
  });

  it('treats a missing round number as 0', () => {
    const sorted = [{ roundNumber: 1, roundPosition: 1 }, { roundPosition: 6 }].sort(matchUpSort);
    expect(sorted[0].roundNumber).toBeUndefined();
  });

  it('finds the minimum finishing sum among ranged matchUps only, and 0 for none', () => {
    const ranged = { finishingPositionRange: { winner: [1, 2] } };
    const unranged = {};
    expect(getMinFinishingPositionRange({ matchUps: [] })).toEqual(0);
    expect(getMinFinishingPositionRange({ matchUps: [ranged, unranged] })).toEqual(3);
    expect(getMinFinishingPositionRange({ matchUps: [unranged, ranged] })).toEqual(3);
  });
});

describe('structure participation', () => {
  it('keeps a later narrower range after an empty one', () => {
    const participantMap: any = { p: { structureParticipation: {} } };
    const common = { participantMap, participantId: 'p', structureId: 's', matchUpId: 'm', drawId: 'd' };
    addStructureParticipation({
      ...common,
      participantWon: false,
      finishingPositionRange: { winner: [], loser: [] },
    } as any);
    addStructureParticipation({
      ...common,
      participantWon: true,
      finishingPositionRange: { winner: [1, 1], loser: [2, 2] },
    } as any);
    expect(participantMap.p.structureParticipation.s.finishingPositionRange).toEqual([1, 1]);
  });
});
