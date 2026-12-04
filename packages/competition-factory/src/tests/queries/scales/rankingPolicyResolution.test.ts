import { POLICY_RANKING_POINTS_BASIC } from '@Fixtures/policies/POLICY_RANKING_POINTS_BASIC';
import { validateRankingPolicy } from '@Tests/queries/scales/policyEncoding/validatePolicy';
import { getEventRankingPoints } from '@Query/scales/getEventRankingPoints';
import { getParticipantPoints } from '@Query/scales/getParticipantPoints';
import { generateRankingList } from '@Query/scales/generateRankingList';
import { getTournamentPoints } from '@Query/scales/getTournamentPoints';
import { getAwardPoints } from '@Query/scales/getAwardPoints';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

const BASIC = POLICY_RANKING_POINTS_BASIC[POLICY_TYPE_RANKING_POINTS];

describe('getEventRankingPoints reads an attached ranking policy', () => {
  function championPoints(eventAwards: any[]) {
    return Math.max(...eventAwards.map((award) => award.positionPoints ?? award.points ?? 0));
  }

  it('uses a policy attached to the tournament, as getTournamentPoints does', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });
    tournamentEngine.attachPolicies({ policyDefinitions: POLICY_RANKING_POINTS_BASIC });
    const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;

    const tournamentPoints: any = getTournamentPoints({ tournamentRecord });
    expect(tournamentPoints.success).toEqual(true);
    const result: any = getEventRankingPoints({ tournamentRecord, eventId });
    expect(result.success).toEqual(true);
    expect(championPoints(result.eventAwards)).toEqual(100);
  });

  it("uses the event's policy ahead of the tournament's", () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });
    const eventPolicy = structuredClone(BASIC);
    eventPolicy.awardProfiles[0].finishingPositionRanges[1] = 999;
    tournamentEngine.attachPolicies({ policyDefinitions: POLICY_RANKING_POINTS_BASIC });
    tournamentEngine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_RANKING_POINTS]: eventPolicy }, eventId });
    const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;

    const result: any = getEventRankingPoints({ tournamentRecord, eventId });
    expect(result.success).toEqual(true);
    expect(championPoints(result.eventAwards)).toEqual(999);
  });
});

describe('default point components include linePoints', () => {
  const awards: any[] = [
    { personId: 'p', eventType: 'SINGLES', points: 100, endDate: '2026-06-01' },
    { personId: 'p', eventType: 'TEAM', linePoints: 50, endDate: '2026-06-02' },
  ];

  it('getParticipantPoints and generateRankingList total a team line award', () => {
    expect(getParticipantPoints({ pointAwards: awards, personId: 'p' }).totalPoints).toEqual(150);
    const [entry] = generateRankingList({ pointAwards: awards });
    expect(entry.totalPoints).toEqual(150);
  });

  it('a line award competes for a bestOf slot on its points', () => {
    const bestOne: any[] = [...awards, { personId: 'p', eventType: 'SINGLES', points: 20, endDate: '2026-06-03' }];
    const result = getParticipantPoints({ pointAwards: bestOne, personId: 'p', aggregationRules: { bestOfCount: 2 } });
    expect(result.totalPoints).toEqual(150);
  });
});

describe('tiebreak criteria', () => {
  const tied: any[] = [
    { personId: 'p1', points: 500, endDate: '2026-06-01' },
    { personId: 'p2', points: 500, endDate: '2026-06-01' },
  ];

  it("refuses 'rating', which no ranking applies, and any other unknown criterion", () => {
    for (const criterion of ['rating', 'unknownCriterion', { levelPoints: [] }]) {
      const result: any = generateRankingList({
        pointAwards: tied,
        aggregationRules: { tiebreakCriteria: [criterion as any] },
      });
      expect(result.error).toEqual(INVALID_VALUES);
    }
  });

  it('accepts the known criteria', () => {
    const result: any = generateRankingList({
      pointAwards: tied,
      aggregationRules: { tiebreakCriteria: ['headToHead', 'mostWins', { levelPoints: [1] }] },
    });
    expect(Array.isArray(result)).toEqual(true);
  });

  it("the ranking schema does not list 'rating'", () => {
    const policy = { awardProfiles: [{ finishingPositionRanges: { 1: 100 } }] };
    const withRating = { ...policy, aggregationRules: { tiebreakCriteria: ['rating'] } };
    expect(validateRankingPolicy({ [POLICY_TYPE_RANKING_POINTS]: withRating }).valid).toEqual(false);
  });
});

describe('AwardProfile drawSize', () => {
  it('is accepted by the closed ranking schema, as getAwardProfile honours it', () => {
    const policy = { awardProfiles: [{ drawSize: 32, finishingPositionRanges: { 1: 100 } }] };
    const { valid, errorsText } = validateRankingPolicy({ [POLICY_TYPE_RANKING_POINTS]: policy });
    expect(errorsText ?? '').toEqual('');
    expect(valid).toEqual(true);
  });
});

describe('getAwardPoints', () => {
  it('works without a drawSize: only a default definition applies', () => {
    const valueObj = [{ drawSizes: [64], value: 500 }, { value: 100 }];
    expect(getAwardPoints({ valueObj }).awardPoints).toEqual(100);
    expect(getAwardPoints({ valueObj, drawSize: 64 }).awardPoints).toEqual(500);
  });

  it('does not throw when no flight entry matches the flight number', () => {
    const valueObj = { value: 40, level: { 1: [{ flight: 1, value: 100 }] } };
    expect(getAwardPoints({ valueObj, level: 1, flightNumber: 1 }).awardPoints).toEqual(100);
    expect(getAwardPoints({ valueObj, level: 1, flightNumber: 2 }).awardPoints).toEqual(40);
  });
});
