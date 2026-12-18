import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { getTournamentRecords } from '@Global/state/globalState';

import { registerTestSeedIdentity } from '@Tests/testHarness/seedMathRandom';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types

import type { Tournament } from '@Types/tournamentTypes';

const counter = vi.hoisted(() => ({ active: false, calls: 0 }));
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (load) => {
  const actual: any = await load();
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      if (counter.active) counter.calls++;
      return actual.setMatchUpState(...args);
    },
  };
});

registerTestSeedIdentity('src/tests/mutations/outcome/ownedDirectionWrites.identity.test.ts', (title, ordinal) => ({
  name: 'src/tests/mutations/outcome/ownedDirectionWrites.test.ts::' + title,
  ordinal,
}));

afterEach(() => {
  counter.active = false;

  vi.useRealTimers();
});

it('clearing writes a blank score of its own and no status codes in the stored record', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-08T12:00:00.000Z'));

  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }],
    nonRandom: 1,
    setState: true,
  });
  const drawId = generated.drawIds![0];
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const draw = record.events![0].drawDefinitions![0];
  const stored = getMatchUpsMap({ drawDefinition: draw }).drawMatchUps.find(
    (matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1,
  )!;
  const { outcome } = generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
  let result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: stored.matchUpId, outcome });
  expect(result.success).toBe(true);
  expect(stored.winningSide).toBe(1);

  const score = toBePlayed.score;

  counter.calls = 0;
  counter.active = true;
  try {
    result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: stored.matchUpId, outcome: toBePlayed });
  } finally {
    counter.active = false;
  }
  expect(result.success).toBe(true);
  expect(counter.calls).toBe(0);
  expect(stored.matchUpStatus).toBe(toBePlayed.matchUpStatus);
  // a clear writes a blank score of the matchUp's own, never the caller's or the fixture's object
  expect(stored.score).toEqual(score);
  expect(stored.score).not.toBe(score);
  expect(Object.hasOwn(stored, 'matchUpStatusCodes')).toBe(false);
});
