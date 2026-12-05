import { setSubscriptions } from '@Global/state/globalState';

import { SCENARIOS, play } from '@Tests/testHarness/outcome/directionFixtures';
import { registerTestSeedIdentity } from '@Tests/testHarness/seedMathRandom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setClock } from '@Tools/clock';

vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { v1Writes } = await import('@Tests/testHarness/outcome/directionCounter');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      v1Writes.count += 1;
      return actual.setMatchUpState(...args);
    },
  };
});

const suite = 'the outcome writer owns the first direction';
// Retain the seed used for each historical fixture.
const seedSuite = 'under v2, the first direction is v2s, and leaves exactly what v1 leaves';

registerTestSeedIdentity('src/tests/mutations/outcome/ownedDirectionWrites.test.ts', (title, ordinal) => ({
  name: 'src/tests/mutations/outcome/ownedDirectionWrites.test.ts::' + title.replace(suite, seedSuite),
  ordinal,
}));

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

describe(suite, () => {
  it.each(SCENARIOS)('%s', (_label, scenario) => {
    const actual = play(scenario);
    expect(actual.results.every((result: any) => result.success)).toEqual(true);
    expect(actual.v1Writes).toEqual(0);
  });
});
