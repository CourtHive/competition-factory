import { expectExit, expectExitNotices } from '@Tests/testHarness/outcome/directionFixtures';
import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { setSubscriptions } from '@Global/state/globalState';

import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import { DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';

import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { OLYMPIC } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';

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

type Step = [string, any];
const drawId = 'reclaimed-dispatch-structural-side';
const key = (m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}`;
const find = (k: string) => getDrawMatchUps(drawId).find((m: any) => key(m) === k);
const CONFIG = { drawType: OLYMPIC, propagateExitStatus: true, participantsCount: 32, drawSize: 32, seed: 21036479 };
const POLICY = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
// the converged double walkover, then the one whose reclaimed loser link is refused
const FIRST: Step = ['East|1|10', { matchUpStatus: DOUBLE_WALKOVER }];
const MEASURED: Step = ['East|1|9', { matchUpStatus: DOUBLE_WALKOVER }];

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

function apply([k, outcome]: Step) {
  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: find(k).matchUpId,
    propagateExitStatus: true,
    outcome,
    drawId,
  });
  expect(result.error).toBeUndefined();
}

it('the earlier round position feeds side one even when entered second', () => {
  setSubscriptions({ subscriptions: {} });
  expect(prepareDraw(CONFIG as any, drawId, POLICY)).toEqual(true);
  apply(FIRST);
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (payloads: any[]) =>
        notices.push(
          ...payloads.map((p) => JSON.stringify([MODIFY_MATCHUP, p.matchUp?.matchUpId, p.eventId, p.tournamentId])),
        ),
    },
  });
  entries.cascades = 0;
  apply(MEASURED);
  const sources = { 1: find(MEASURED[0]), 2: find(FIRST[0]) };
  const east = find('East|2|5');
  const west = find('West|1|5');
  expectExit(east, DOUBLE_WALKOVER, [], sources);
  expectExit(west, DOUBLE_WALKOVER, [9, 10], sources);
  expectExit(find('East|3|3'), WALKOVER, [], { 1: east });
  expectExit(find('West|2|3'), WALKOVER, [], { 1: west });
  expectExit(find('North|1|3'), WALKOVER, [5, 6], { 1: east });
  expectExit(find('South|1|3'), WALKOVER, [5, 6], { 1: west });
  expectExitNotices(notices, [
    sources[1],
    east,
    west,
    find('East|3|3'),
    find('West|2|3'),
    find('South|1|3'),
    find('North|1|3'),
    find('South|2|2'),
    find('North|2|2'),
  ]);
  expect(entries.cascades).toBe(0);
});
