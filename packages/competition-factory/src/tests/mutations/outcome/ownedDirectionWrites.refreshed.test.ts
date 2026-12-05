import { play, REFRESHED_ARRIVAL_CASES } from '@Tests/testHarness/outcome/directionFixtures';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { setSubscriptions } from '@Global/state/globalState';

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

registerTestSeedIdentity('src/tests/mutations/outcome/ownedDirectionWrites.refreshed.test.ts', (title, ordinal) => ({
  name: 'src/tests/mutations/outcome/ownedDirectionWrites.test.ts::' + title,
  ordinal,
}));

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

describe('C23 relabelled arrival origins retain exact records and notice identities', () => {
  it.each(REFRESHED_ARRIVAL_CASES)('%s', (_label, scenario, owned) => {
    const v1 = play(scenario);
    const compared = play(scenario);

    expect(v1.results.every((result: any) => result.success)).toEqual(true);
    expect(compared.v1Writes === 0).toEqual(owned);

    expect(compared.results).toEqual(v1.results);
    expect(compared.record).toEqual(v1.record);
    expect(compared.notices).toEqual(v1.notices);

    assertResultNotices(compared);
  });
});
