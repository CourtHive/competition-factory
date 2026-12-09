import POLICY_SEEDING_DEFAULT from '@Fixtures/policies/POLICY_SEEDING_DEFAULT';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, test } from 'vitest';

// constants
import { INVALID_POLICY_DEFINITION } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SEEDING } from '@Constants/policyConstants';

// getEntriesAndSeedsCount used to hand getSeedsCount no record, event or draw, so a seeding policy
// attached to any of them was never found: the call failed unless the caller passed the policy in.

test('an attached seeding policy is used when none is passed', () => {
  const {
    drawIds: [drawId],
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 32, seedsCount: 8 }],
    policyDefinitions: POLICY_SEEDING_DEFAULT,
    setState: true,
  });

  const passed = tournamentEngine.getEntriesAndSeedsCount({
    policyDefinitions: POLICY_SEEDING_DEFAULT,
    drawId,
    eventId,
  });
  expect(passed.seedsCount).toBeGreaterThan(0);

  // the same answer from the attached policy alone, at draw and at event scope
  const fromDraw = tournamentEngine.getEntriesAndSeedsCount({ drawId, eventId });
  expect(fromDraw.error).toBeUndefined();
  expect(fromDraw.seedsCount).toEqual(passed.seedsCount);

  const fromEvent = tournamentEngine.getEntriesAndSeedsCount({ eventId });
  expect(fromEvent.error).toBeUndefined();
  expect(fromEvent.seedsCount).toEqual(passed.seedsCount);
});

test('with no seeding policy passed or attached, the call is still refused', () => {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ participantsProfile: { participantsCount: 16 } }],
    setState: true,
  });

  const { appliedPolicies } = tournamentEngine.getAppliedPolicies({ eventId });
  expect(appliedPolicies?.[POLICY_TYPE_SEEDING]).toBeUndefined();

  const result: any = tournamentEngine.getEntriesAndSeedsCount({ eventId });
  expect(result.error).toEqual(INVALID_POLICY_DEFINITION);
});
