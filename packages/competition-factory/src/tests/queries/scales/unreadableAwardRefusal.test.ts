import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import * as tools from '@Assemblies/tools';

// constants and types
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { APPLIED_POLICIES } from '@Constants/extensionConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';

// An award written as text that names no number ('abc', '', '40 points') was read as no award at all: the position
// earned nothing, or per-win points in its place, and nothing said the policy was wrong.
describe('an award value written as text that names no number', () => {
  const policyWith = (awardProfile: Record<string, unknown>) =>
    // the policy type declares no string award: this is a policy as a stored record or a form can hold it
    ({ policyDefinitions: { [POLICY_TYPE_RANKING_POINTS]: { awardProfiles: [{}, awardProfile] } } }) as {
      policyDefinitions: PolicyDefinitions;
    };

  it('is refused by getAwardPoints, which names where it is', () => {
    const cases: [unknown, string][] = [
      ['abc', ''],
      ['', ''],
      ['40 points', ''],
      [{ value: 'abc' }, '.value'],
      [{ v: 'abc' }, '.v'],
      [{ level: { 1: 40, 2: 'abc' } }, '.level.2'],
      [{ level: [40, { flights: [10, 'abc'] }] }, '.level[1].flights[1]'],
      [{ level: { 1: [{ flight: 1, value: 'abc' }] } }, '.level.1[0].value'],
      [[{ drawSize: 8, value: 40 }, { value: 'abc' }], '[1].value'],
      [{ won: 40, lost: 'abc' }, '.lost'],
    ];
    for (const [valueObj, path] of cases) {
      const result = tools.rankings.getAwardPoints({ valueObj, level: 1, drawSize: 8 });
      expect([valueObj, result.error]).toEqual([valueObj, INVALID_VALUES]);
      expect(result.info?.path).toEqual(`valueObj${path}`);
      expect(result.awardPoints).toEqual(0);
      expect(result.awardDefined).toEqual(false);
    }
  });

  it('is not what a level, flight or draw size left unnamed is', () => {
    for (const valueObj of [{ level: [null, 40] }, { level: { 2: 40 } }, [{ drawSize: 64, value: 40 }], {}, null]) {
      const result = tools.rankings.getAwardPoints({ valueObj, level: 1, drawSize: 8 });
      expect(result.error).toBeUndefined();
      expect(result.awardDefined).toEqual(false);
    }
  });

  it('refuses the points of a policy that holds one, passed or attached', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });

    const profiles: [Record<string, unknown>, string][] = [
      [{ finishingPositionRanges: { 1: 100, 2: 'abc' } }, 'awardProfiles[1].finishingPositionRanges.2'],
      // a position nobody in this draw finished at: the policy is refused all the same
      [
        { finishingPositionRanges: { 1: 100, 64: { level: { 3: 'abc' } } } },
        'awardProfiles[1].finishingPositionRanges.64.level.3',
      ],
      [{ finishingRound: { 1: { won: 100, lost: 'abc' } } }, 'awardProfiles[1].finishingRound.1.lost'],
      [{ groupOrderPoints: { 1: { value: 'abc' } } }, 'awardProfiles[1].groupOrderPoints.1.value'],
    ];
    for (const [awardProfile, path] of profiles) {
      const result = tournamentEngine.getTournamentPoints(policyWith(awardProfile));
      expect([path, result.error]).toEqual([path, INVALID_VALUES]);
      expect(result.info).toEqual({ param: 'awardProfiles', path, value: 'abc' });
      expect(result.personPoints).toBeUndefined();

      expect(tournamentEngine.getEventRankingPoints({ ...policyWith(awardProfile), eventId }).error).toEqual(
        INVALID_VALUES,
      );
      expect(tournamentEngine.getTournamentPointAwards(policyWith(awardProfile)).error).toEqual(INVALID_VALUES);
    }

    // attaching it is refused; a record that already holds it (attached before 8.0) is refused when read
    const [awardProfile, path] = profiles[0];
    expect(tournamentEngine.attachPolicies(policyWith(awardProfile)).error).toEqual(INVALID_VALUES);
    const { tournamentRecord } = tournamentEngine.getTournament();
    tournamentRecord.extensions = [{ name: APPLIED_POLICIES, value: policyWith(awardProfile).policyDefinitions }];
    expect(tournamentEngine.setState(tournamentRecord).success).toEqual(true);
    const attached = tournamentEngine.getTournamentPoints();
    expect(attached.error).toEqual(INVALID_VALUES);
    expect(attached.info).toEqual({ param: 'awardProfiles', path, value: 'abc' });
  });
});
