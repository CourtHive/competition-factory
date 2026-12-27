import { expectExit } from '@Tests/testHarness/outcome/directionFixtures';
import { setSubscriptions } from '@Global/state/globalState';

import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it, vi } from 'vitest';

// constants and types
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import {
  COMPASS,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';

import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';

/**
 * 1b (outcome v2 loser-seat transition): under `doubleExitPropagateBye: false` a double exit whose loser seat meets the
 * pending exit an earlier double exit produced there converges it (v1's `handleEmptyExitLoser`), produces on from it
 * (`advanceConvergedWinner`, its own advanced position taken back first), and meets the pending exit its winner target
 * holds. Where a converged matchUp links its loser on, v2 serves that link as v1 does (L2).
 */

const entries = vi.hoisted(() => ({ sources: [] as string[] }));

vi.mock('@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    doubleExitAdvancement: (args: any) => {
      entries.sources.push(args.targetData?.matchUp?.matchUpId);
      return actual.doubleExitAdvancement(args);
    },
  };
});

const drawId = 'pending-exit-convergence';

function scoreTwo(drawType: string, structureName: string, first: string[], second: string[], participantsCount = 8) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize: 8, participantsCount, drawId }],
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
    nonRandom: 9000230,
  });
  // a tournament loaded beside the draw, held live: a call stamps it only where a notice names no tournament
  const { tournamentRecord: bystander } = mocksEngine.generateTournamentRecord({ nonRandom: 9000231 });
  tournamentEngine.setState([tournamentRecord, bystander], false);
  tournamentEngine.setTournamentId(tournamentRecord.tournamentId);

  const stamped: boolean[] = [];
  const find = ([roundPosition]: string[]) =>
    tournamentEngine
      .allTournamentMatchUps()
      .matchUps?.find(
        (m) => m.structureName === structureName && m.roundNumber === 1 && m.roundPosition === Number(roundPosition),
      )?.matchUpId;
  const results = [first, second].map((step) => {
    entries.sources = [];
    delete bystander.factory;
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: step[1] },
      matchUpId: find(step),
      drawId,
    });
    expect(result.success).toBe(true);
    stamped.push(!!bystander.factory);
    return { success: !!result.success, cascaded: entries.sources.length };
  });
  expect(results[1]).toEqual({ success: true, cascaded: 0 });
  expect(stamped).toEqual([false, false]);
  const matches = tournamentEngine.allTournamentMatchUps().matchUps;
  const at = (name: string, round: number, pos: number) =>
    matches.find((m: any) => m.structureName === name && m.roundNumber === round && m.roundPosition === pos);
  const [left, right] = [first, second].sort(([a], [b]) => Number(a) - Number(b));
  const sources = { 1: at(structureName, 1, Number(left[0])), 2: at(structureName, 1, Number(right[0])) };
  expect(sources[1].matchUpStatus).toBe(left[1]);
  expect(sources[2].matchUpStatus).toBe(right[1]);
  const bothDefaulted = left[1] === DOUBLE_DEFAULT && right[1] === DOUBLE_DEFAULT;
  return {
    at,
    sources,
    double: bothDefaulted ? DOUBLE_DEFAULT : DOUBLE_WALKOVER,
    pending: bothDefaulted ? DEFAULTED : WALKOVER,
  };
}

const flavours = [DOUBLE_WALKOVER, DOUBLE_DEFAULT].flatMap((a) => [DOUBLE_WALKOVER, DOUBLE_DEFAULT].map((b) => [a, b]));
const orders = [
  ['1', '2'],
  ['2', '1'],
];
const cases = flavours.flatMap(([a, b]) => orders.map(([p, q]) => ({ first: [p, a], second: [q, b] })));

it.each(cases)('v2 converges the pending exit and produces on from it: $first then $second', ({ first, second }) => {
  const { at, sources, double, pending } = scoreTwo(FIRST_ROUND_LOSER_CONSOLATION, 'Main', first, second);
  const main = at('Main', 2, 1);
  const consolation = at('Consolation', 1, 1);
  expectExit(main, double, [], sources);
  expectExit(consolation, double, [1, 2], sources);
  expectExit(at('Main', 3, 1), pending, [], { 1: main });
  expectExit(at('Consolation', 2, 1), pending, [], { 1: consolation });
});

// L2: the converged loser matchUp's own loser link (`serveConvergedLoserLink`: the propagated BYE reclaimed, the exit
// produced there) and the landing's, served at its re-entry (`reclaimSingleExitBye`, then `handleLoserMatchUp`)
it.each(cases)("v2 serves the converged landings' loser links: COMPASS $first then $second", ({ first, second }) => {
  const { at, sources, double, pending } = scoreTwo(COMPASS, 'East', first, second);
  const east = at('East', 2, 1);
  const west = at('West', 1, 1);
  expectExit(east, double, [], sources);
  expectExit(west, double, [1, 2], sources);
  expectExit(at('East', 3, 1), pending, [], { 1: east });
  expectExit(at('West', 2, 1), pending, [], { 1: west });
  expectExit(at('North', 1, 1), pending, [1, 2], { 1: east });
  expectExit(at('South', 1, 1), pending, [1, 2], { 1: west });
});

// 1c: the converged winner's held carry. Under FIRST_MATCH_LOSER_CONSOLATION 8/7 the consolation's feed round holds a BYE
// on its fed seat, so the converged matchUp's produced exit passes it (`advanceConvergedWinner` onto a BYE-held target,
// then `advanceByeAdvancedDrawPosition`), as a call's own double exit passes a BYE-held matchUp (`byeHeldProduced`)
const heldCases = flavours.flatMap(([a, b]) =>
  [
    ['3', '4'],
    ['4', '3'],
  ].map(([p, q]) => ({ first: [p, a], second: [q, b] })),
);
it.each(heldCases)('v2 carries the converged exit past the held BYE: $first then $second', ({ first, second }) => {
  // subscribed, so the differential compares the notices too (a notice's event and tournament)
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: () => undefined } });
  const { at, sources, double, pending } = scoreTwo(FIRST_MATCH_LOSER_CONSOLATION, 'Main', first, second, 7);
  const main = at('Main', 2, 2);
  const consolation = at('Consolation', 1, 2);
  expectExit(main, double, [], sources);
  expectExit(consolation, double, [5, 6], sources);
  expectExit(at('Main', 3, 1), pending, [], { 2: main });
  expectExit(at('Consolation', 2, 2), BYE, [2], { 2: consolation });
  expectExit(at('Consolation', 3, 1), pending, [], { 2: consolation });
});
