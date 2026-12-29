import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { setSubscriptions } from '@Global/state/globalState';

import { registerTestSeedIdentity } from '@Tests/testHarness/seedMathRandom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';
import { stored } from './clearRecord';
import {
  won,
  cleared,
  findTarget,
  play,
  HELD_BYE_REMOVALS,
  HELD_BYE_TEAMS,
  storedLineUpFields,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { Scenario } from '@Tests/testHarness/outcome/directionFixtures';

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

registerTestSeedIdentity('src/tests/mutations/outcome/ownedDirectionWrites.heldByes.test.ts', (title, ordinal) => ({
  name: 'src/tests/mutations/outcome/ownedDirectionWrites.test.ts::' + title,
  ordinal,
}));

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

describe('C21 removing or relabelling a loser held beside a structural BYE', () => {
  it.each(HELD_BYE_REMOVALS)('%s', (_label, scenario, owned) => {
    const v1 = play(scenario);
    expect(v1.results.every((result: any) => result.success)).toEqual(true);
    const compared = play(scenario);

    expect(compared.v1Writes === 0).toEqual(owned);

    expect(compared.results).toEqual(v1.results);
    expect(compared.record).toEqual(v1.record);
    expect(compared.notices).toEqual(v1.notices);
  });
});

describe('C21 TEAM correction and a fresh line undoing a decided dual', () => {
  it.each(HELD_BYE_TEAMS.map((testCase) => [testCase.label, testCase] as const))(
    '%s',
    (_label, { drawProfile, target, side, action }) => {
      setClock('2026-10-25T00:00:00.000Z');
      setSubscriptions({ subscriptions: {} });
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ ...drawProfile, drawId: 'd' }],
        nonRandom: 1,
        setState: true,
      });
      expect(generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' }).success).toEqual(
        true,
      );
      expect(
        playFixtureResult({
          drawId: 'd',
          matchUpId: findTarget(target),
          outcome: { winningSide: side },
        }).success,
      ).toEqual(true);
      const heldByeClear =
        action === 'clear control' &&
        drawProfile.drawType === DOUBLE_ELIMINATION &&
        drawProfile.participantsCount === 2;
      const source = heldByeClear ? stored(findTarget(target)) : undefined;
      const lineUps = source?.sides?.map((s) => s.lineUp);
      const landingId = source?.loserMatchUpId;
      if (heldByeClear) {
        expect(lineUps?.filter((lineUp) => lineUp?.length)).toHaveLength(2);
        expect(stored(landingId!).sides?.filter((s) => s.lineUp?.length)).toHaveLength(1);
      }
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      let outcome: Record<string, unknown> = cleared;
      if (action === 'undecide') outcome = won(side);
      if (action === 'correct') outcome = { winningSide: side === 1 ? 2 : 1 };
      const scenario: Scenario = {
        drawProfile,
        steps: [
          {
            // The first four singles now decide the team. Keep the next call on a fresh line.
            target: action === 'undecide' ? { ...target, singlesLine: 4 } : target,
            outcome,
          },
        ],
      };
      const v1 = play(scenario, { prepared, checkSteps: action === 'correct' });
      const v1LineUpFields = storedLineUpFields();
      const compared = play(scenario, { prepared, checkSteps: action === 'correct' });

      if (action === 'correct') {
        const corrected = stored(findTarget(target));
        expect(corrected.winningSide).toBe(outcome.winningSide);
        expect(corrected.tieMatchUps?.filter((line) => line.winningSide === corrected.winningSide)).toHaveLength(4);
      }
      expect(storedLineUpFields()).toEqual(v1LineUpFields);
      expect(v1.results.every((result: any) => result.success)).toEqual(true);
      if (heldByeClear) {
        expect(stored(source!.matchUpId).sides?.map((s) => s.lineUp)).toStrictEqual(lineUps);
        const landing = stored(landingId!);
        expect(landing.matchUpStatus).toBe(BYE);
        expect(landing.sides?.some((s) => Object.hasOwn(s, 'lineUp'))).toBe(false);
      }
      expect(compared.v1Writes).toEqual(0);

      expect(compared.results).toEqual(v1.results);
      expect(compared.record).toEqual(v1.record);
      expect(compared.notices).toEqual(v1.notices);
    },
  );
});
