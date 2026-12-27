import { expectExit, expectExitNotices } from '@Tests/testHarness/outcome/directionFixtures';
import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { setSubscriptions } from '@Global/state/globalState';

import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';

import { BYE, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * Two double walkovers meet in West. Reclaiming its loser link replaces a
 * propagated BYE with a pending walkover and affects the next round too.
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

const drawId = 'reclaimed-dispatch-convergence';
const key = (m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}`;
const find = (k: string) => getDrawMatchUps(drawId).find((m: any) => key(m) === k);
const policyDefinitions = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false, propagateExitStatus: true } };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

it('reclaims the loser links and announces all affected matches and positions', () => {
  setSubscriptions({ subscriptions: {} });
  const config = { participantsCount: 16, propagateExitStatus: true, drawSize: 16, drawType: COMPASS };
  expect(prepareDraw({ ...config, seed: 9000230 } as any, drawId, policyDefinitions)).toEqual(true);
  const first: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    matchUpId: find('East|1|1').matchUpId,
    propagateExitStatus: true,
    drawId,
  });
  expect(first.error).toBeUndefined();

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
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    matchUpId: find('East|1|2').matchUpId,
    propagateExitStatus: true,
    drawId,
  });
  expect(result.error).toBeUndefined();
  const sources = { 1: find('East|1|1'), 2: find('East|1|2') };
  const east = find('East|2|1');
  const west = find('West|1|1');
  const north = find('North|1|1');
  const south = find('South|1|1');
  const northeast = find('Northeast|1|1');
  const southwest = find('Southwest|1|1');
  expectExit(east, DOUBLE_WALKOVER, [], sources);
  expectExit(west, DOUBLE_WALKOVER, [1, 2], sources);
  expectExit(find('East|3|1'), WALKOVER, [], { 1: east });
  expectExit(find('West|2|1'), WALKOVER, [], { 1: west });
  expectExit(north, WALKOVER, [1, 2], { 1: east });
  expectExit(south, WALKOVER, [1, 2], { 1: west });
  for (const bye of [northeast, southwest]) expectExit(bye, BYE, [1, 2], {});
  expectExitNotices(
    notices,
    [
      sources[2],
      east,
      west,
      north,
      south,
      northeast,
      southwest,
      find('East|3|1'),
      find('West|2|1'),
      find('South|2|1'),
      find('North|2|1'),
    ],
    [northeast, southwest, north, south],
  );
  expect(entries.cascades).toBe(0);
});
