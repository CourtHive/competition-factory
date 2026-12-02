import { fixtures } from '../../../index';
import { expect, it } from 'vitest';

// POLICY_PRINT_DEFAULT held only a policyName, so attachPolicies refused it; the fixture is removed in 8.0.0
it('fixtures.policies no longer carries POLICY_PRINT_DEFAULT', () => {
  expect(fixtures.policies.POLICY_SCORING_DEFAULT).toBeDefined();
  expect('POLICY_PRINT_DEFAULT' in fixtures.policies).toEqual(false);
});
