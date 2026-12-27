import { expectExit, expectExitNotices } from '@Tests/testHarness/outcome/directionFixtures';
import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { setSubscriptions } from '@Global/state/globalState';

import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';

import { FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';

/**
 * PR-A (outcome v2, 2026-11-13 L2 ruling §1): under `doubleExitPropagateBye: false`, a double exit whose produced exit
 * converges in the next matchUp, the converged exit producing on into a matchUp that links its loser on. v1 places the
 * BYE on that onward matchUp's loser seat whatever the policy (`advanceByeToLoserMatchUp`, DEA:1050–1063); v2 used to
 * refuse it under the policy off (`producedConvergence.ts`'s onward target) and now plans it.
 *
 * Found by a seeded sweep (`randomConfig(103)`, FEED_IN_CHAMPIONSHIP 32/31, the policy off, 60 generated steps): the
 * sixth step is the first call v2 owns only with this change.
 */

const entries = vi.hoisted(() => ({ cascades: 0 }));

vi.mock('@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    doubleExitAdvancement: (args: any) => {
      entries.cascades += 1;
      return actual.doubleExitAdvancement(args);
    },
  };
});

const drawId = 'policy-off-onward-loser-seat';
const key = (m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}`;
const find = (k: string) => getDrawMatchUps(drawId).find((m: any) => key(m) === k);
const policyDefinitions = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };

const STEPS: [string, any][] = [
  ['Main|1|5', { winningSide: 2 }],
  ['Main|1|4', { winningSide: 1 }],
  ['Main|1|16', { winningSide: 1 }],
  ['Main|1|8', { matchUpStatus: DOUBLE_WALKOVER }],
  ['Main|1|12', { winningSide: 2 }],
];

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

it('the onward loser gets a BYE even with double-exit BYE propagation off', () => {
  setSubscriptions({ subscriptions: {} });
  const config = { participantsCount: 31, propagateExitStatus: true, drawSize: 32, drawType: FEED_IN_CHAMPIONSHIP };
  expect(prepareDraw({ ...config, seed: 103 } as any, drawId, policyDefinitions)).toEqual(true);
  for (const [k, outcome] of STEPS)
    tournamentEngine.setMatchUpStatus({ matchUpId: find(k).matchUpId, propagateExitStatus: true, outcome, drawId });

  const notices: string[] = [];
  const record = (topic: string) => (payloads: any[]) =>
    notices.push(
      ...payloads.map((payload) =>
        JSON.stringify([
          topic,
          payload.matchUp?.matchUpId ?? payload.structureId,
          payload.eventId,
          payload.tournamentId,
        ]),
      ),
    );
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: record(MODIFY_MATCHUP),
      [MODIFY_POSITION_ASSIGNMENTS]: record(MODIFY_POSITION_ASSIGNMENTS),
    },
  });
  entries.cascades = 0;
  const result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_DEFAULT },
    matchUpId: find('Main|1|7').matchUpId,
    propagateExitStatus: true,
    drawId,
  });
  expect(result.error).toBeUndefined();
  const sources = { 1: find('Main|1|7'), 2: find('Main|1|8') };
  expect(sources[1].matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(sources[2].matchUpStatus).toBe(DOUBLE_WALKOVER);
  const main = find('Main|2|4');
  const consolation = find('Consolation|1|4');
  expectExit(main, DOUBLE_WALKOVER, [], sources);
  expectExit(consolation, DOUBLE_WALKOVER, [22, 23], sources);
  expectExit(find('Main|3|2'), WALKOVER, [], { 2: main });
  expectExit(find('Consolation|2|4'), WALKOVER, [11], { 2: consolation });
  expect(find('Consolation|3|2')).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [11] });
  expectExit(find('Consolation|4|2'), BYE, [5], {});
  expectExitNotices(
    notices,
    [
      sources[1],
      main,
      consolation,
      find('Main|3|2'),
      find('Consolation|2|4'),
      find('Consolation|3|2'),
      find('Consolation|4|2'),
    ],
    [consolation],
  );
  expect(entries.cascades).toBe(0);
});
