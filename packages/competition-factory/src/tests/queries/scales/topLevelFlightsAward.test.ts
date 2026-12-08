import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import * as tools from '@Assemblies/tools';

// constants and types
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';
import type { PointAward } from '@Types/rankingTypes';

// `{ flights: [...] }` is a documented position value: the award of each flight, read by flightNumber. Only the form
// nested in a level (`{ level: { 4: { flights: [...] } } }`) was read; on its own it awarded nothing.
describe('a position value keyed by flight', () => {
  const { getAwardPoints } = tools.rankings;

  it('awards the flight its flightNumber names', () => {
    const valueObj = { flights: [540, 351, 270, 189] };
    expect(getAwardPoints({ valueObj, flightNumber: 1 }).awardPoints).toEqual(540);
    expect(getAwardPoints({ valueObj, flightNumber: 3 })).toEqual({ awardPoints: 270, awardDefined: true });
    expect(getAwardPoints({ valueObj: { f: [540, 351] }, flightNumber: 2 }).awardPoints).toEqual(351);
  });

  it('defers to a level that names a value, and to the value when the flight is not named', () => {
    const valueObj = { flights: [540, 351], level: { 1: { flights: [900, 600] } }, value: 100 };
    expect(getAwardPoints({ valueObj, flightNumber: 2, level: 1 }).awardPoints).toEqual(600);
    expect(getAwardPoints({ valueObj, flightNumber: 2, level: 2 }).awardPoints).toEqual(351);
    expect(getAwardPoints({ valueObj, flightNumber: 3, level: 2 }).awardPoints).toEqual(100);
    expect(getAwardPoints({ valueObj, level: 2 }).awardPoints).toEqual(100);
  });

  it('names no award for a flight it does not list, or without a flight number', () => {
    expect(getAwardPoints({ valueObj: { flights: [540] }, flightNumber: 2 })).toEqual({
      awardPoints: 0,
      awardDefined: false,
    });
    expect(getAwardPoints({ valueObj: { flights: [540] } }).awardDefined).toEqual(false);
  });

  it('scores each flight of an event by its own award', () => {
    mocksEngine.generateTournamentRecord({
      eventProfiles: [{ drawProfiles: [{ drawSize: 8 }, { drawSize: 8 }] }],
      completeAllMatchUps: true,
      setState: true,
    });
    const finishingPositionRanges = { 1: { flights: [100, 60] }, 2: { flights: [50, 30] } };
    const result = tournamentEngine.getTournamentPoints({
      policyDefinitions: { [POLICY_TYPE_RANKING_POINTS]: { awardProfiles: [{ finishingPositionRanges }] } },
    });
    expect(result.success).toEqual(true);
    const awards = Object.values(result.personPoints ?? {}).flat() as PointAward[];
    expect(awards.map((award) => award.points).sort((a, b) => b - a)).toEqual([100, 60, 50, 30]);
  });
});
