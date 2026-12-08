import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and types
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import type { PointAward } from '@Types/rankingTypes';

// the policy type declares numbers: a policy holding text in their place is what a form or a stored record can send
const asPolicy = (rankingPolicy: unknown) => ({ [POLICY_TYPE_RANKING_POINTS]: rankingPolicy }) as PolicyDefinitions;

const unreadable: [unknown, Record<string, unknown>][] = [
  [
    { awardProfiles: [{ finishingPositionRanges: { 1: 100, 2: 'abc' } }] },
    { param: 'awardProfiles', path: 'awardProfiles[0].finishingPositionRanges.2', value: 'abc' },
  ],
  [
    { awardProfiles: [{ pointsPerWin: { level: { 1: 'ten' } } }] },
    { param: 'awardProfiles', path: 'awardProfiles[0].pointsPerWin.level.1', value: 'ten' },
  ],
  [
    { awardProfiles: [], qualityWinProfiles: [{ rankingRanges: [{ rankRange: [1, 4], value: '' }] }] },
    { param: 'qualityWinProfiles', path: 'qualityWinProfiles[0].rankingRanges[0].value', value: '' },
  ],
];

// A ranking policy every points query refuses was attached, and could then never be read.
describe('attaching a ranking policy holding a number written as text that names no number', () => {
  it('is refused, saying where, before anything is written: to the tournament, an event or a draw', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
    const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    expect(before.tournamentId).toEqual(tournamentRecord.tournamentId);

    for (const [rankingPolicy, info] of unreadable) {
      for (const target of [{}, { eventId }, { drawId }]) {
        const result = tournamentEngine.attachPolicies({ policyDefinitions: asPolicy(rankingPolicy), ...target });
        expect([target, result.error]).toEqual([target, INVALID_VALUES]);
        expect(result.info).toEqual(info);
      }
    }
    expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
  });

  it('is refused by draw generation, which attaches the policies it is given', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ participantsProfile: { participantsCount: 8 } }],
      setState: true,
    });
    const result = tournamentEngine.generateDrawDefinition({ eventId, policyDefinitions: asPolicy(unreadable[0][0]) });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('is attached when every number reads as one, and scores as the numbers it names', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });
    const policy = {
      awardProfiles: [{ finishingPositionRanges: { 1: '100', 2: { value: '60' } }, pointsPerWin: '5' }],
    };
    expect(tournamentEngine.attachPolicies({ policyDefinitions: asPolicy(policy) }).success).toEqual(true);
    const result = tournamentEngine.getTournamentPoints({});
    expect(result.success).toEqual(true);
    // the awards of every person, as the result lists them
    const awards = Object.values(result.personPoints ?? {}).flat() as PointAward[];
    const points = awards.map((award) => award.points).sort((a, b) => b - a);
    expect(points).toEqual([100, 60, 5, 5]);
  });
});
