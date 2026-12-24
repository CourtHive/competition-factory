import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { setSubscriptions } from '@Global/state/globalState';
import {
  CARRIED,
  findTarget,
  MAIN,
  play,
  POLICY_OFF,
  R1,
  walkover,
  won,
} from '@Tests/testHarness/outcome/directionFixtures';

import { objectGraph, storedGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import type { Scenario, Step } from '@Tests/testHarness/outcome/directionFixtures';
import type { DrawDefinition, Tournament } from '@Types/tournamentTypes';
import { INVALID_STRUCTURE } from '@Constants/errorConditionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  ROUND_ROBIN_WITH_PLAYOFF,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

// counts v1's matchUp writes on the stored record (`directionCounter.ts`: a write to a recorded call's copy is not one)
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

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

type Row = Scenario & { setup?: Step[] };
const SE_16 = { drawType: SINGLE_ELIMINATION, drawSize: 16 };

const ROWS: [string, Row][] = [
  ['a result', { drawProfile: SE_16, steps: [{ target: R1(1), outcome: won(1) }] }],
  [
    'a result whose loser is directed',
    {
      drawProfile: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16 },
      steps: [{ target: R1(1, 'Main'), outcome: won(2) }],
    },
  ],
  [
    'a result into a matchUp holding a winner',
    { drawProfile: SE_16, setup: [{ target: R1(1), outcome: won(1) }], steps: [{ target: R1(2), outcome: won(1) }] },
  ],
  [
    'a walkover that propagates',
    {
      drawProfile: { drawType: COMPASS, drawSize: 16 },
      steps: [{ target: R1(1, 'East'), outcome: walkover(1), params: CARRIED }],
    },
  ],
  [
    'a default that propagates',
    {
      drawProfile: { drawType: CURTIS_CONSOLATION, drawSize: 16 },
      steps: [{ target: R1(1, 'Main'), outcome: { matchUpStatus: DEFAULTED, winningSide: 2 }, params: CARRIED }],
    },
  ],
  [
    'a retirement',
    {
      drawProfile: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16 },
      steps: [{ target: R1(1, 'Main'), outcome: { ...won(1), matchUpStatus: RETIRED }, params: CARRIED }],
    },
  ],
  [
    'a double walkover, which places a BYE',
    {
      drawProfile: { drawType: COMPASS, drawSize: 16, participantsCount: 13 },
      steps: [{ target: R1(2, 'East'), outcome: { matchUpStatus: DOUBLE_WALKOVER } }],
    },
  ],
  [
    'a double default, which produces an exit',
    {
      drawProfile: SE_16,
      policyDefinitions: POLICY_OFF,
      steps: [{ target: R1(1), outcome: { matchUpStatus: DOUBLE_DEFAULT } }],
    },
  ],
  [
    'a double walkover beside a result',
    {
      drawProfile: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16 },
      setup: [{ target: R1(2, 'Main'), outcome: won(1) }],
      steps: [{ target: R1(1, 'Main'), outcome: { matchUpStatus: DOUBLE_WALKOVER } }],
    },
  ],
  [
    'a result in a round robin with a playoff structure',
    {
      drawProfile: { drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 16 },
      steps: [{ target: { roundNumber: 1, nth: 0, structureName: 'Group 1' }, outcome: won(1) }],
    },
  ],
  [
    'a second-round result',
    {
      drawProfile: SE_16,
      setup: [
        { target: R1(1), outcome: won(1) },
        { target: R1(2), outcome: won(1) },
      ],
      steps: [{ target: MAIN(2, 1), outcome: won(2) }],
    },
  ],
];

const EDGES = ['winnerMatchUpId', 'loserMatchUpId'] as const;
const drawMatchUps = (record: Tournament) =>
  ((record.events?.[0].drawDefinitions?.[0] as DrawDefinition).structures ?? []).flatMap((structure) => [
    ...(matchUpsOf(structure) ?? []),
    ...(structuresOf(structure) ?? []).flatMap((group) => matchUpsOf(group) ?? []),
  ]);

/** the row's draw after its setup, as it is stored once its edges are deleted: how many matchUps held one */
function prepare({ drawProfile, setup = [], policyDefinitions }: Row) {
  setClock('2026-10-25T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...drawProfile, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
  if (policyDefinitions) tournamentEngine.attachPolicies({ policyDefinitions });
  for (const { target, outcome, params } of setup) {
    const result: any = tournamentEngine.setMatchUpStatus({
      outcome: structuredClone(outcome),
      matchUpId: findTarget(target),
      drawId: 'd',
      ...params,
    });
    expect(result.success, JSON.stringify(result)).toEqual(true);
  }
  const prepared: Tournament = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const intact = structuredClone(prepared);
  let edged = 0;
  for (const matchUp of drawMatchUps(prepared)) {
    if (EDGES.some((edge) => matchUp[edge])) edged += 1;
    for (const edge of EDGES) delete matchUp[edge];
  }
  return { prepared, edged, intact };
}

/** Strip just the optional target IDs on a copy of the intact result. All other own keys,
 * shared references, stamps, assignments and receipts must survive unchanged. */
function expectedGraph() {
  const [fixture, record] = structuredClone([toBePlayed.score, storedRecord()] as const);
  for (const match of drawMatchUps(record)) for (const edge of EDGES) delete match[edge];
  return objectGraph([fixture, record]);
}

function comparableNotices(notices: string[]) {
  return notices.map((notice) => {
    const space = notice.indexOf(' ');
    const payload = JSON.parse(notice.slice(space + 1), (key, value) =>
      key === 'winnerMatchUpId' || key === 'loserMatchUpId' ? undefined : value,
    );
    return [notice.slice(0, space), payload];
  });
}

function playWithoutEdges(row: Row) {
  const { prepared, edged, intact } = prepare(row);
  expect(edged).toBeGreaterThan(0);
  const scenario: Scenario = { ...row, setup: [] };
  const full = play(scenario, { prepared: intact });
  expect(full.results.every((result: any) => result.success)).toBe(true);
  const expected = expectedGraph();

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const bare = play(scenario, { prepared });
  expect(recorder).not.toHaveBeenCalled();
  expect(bare.v1Writes).toBe(0);
  expect(bare.results).toStrictEqual(full.results);
  expect(storedGraph()).toStrictEqual(expected);
  expect(comparableNotices(bare.notices)).toStrictEqual(comparableNotices(full.notices));
  expect(bare.notices.filter((notice) => notice.startsWith(`${MODIFY_MATCHUP} `)).length).toBeLessThan(edged);
  for (const match of drawMatchUps(storedRecord())) {
    for (const edge of EDGES) expect(Object.hasOwn(match, edge)).toBe(false);
  }
}

describe('the planner reads missing edges without storing them', () => {
  it.each(ROWS)('%s', (_label, row) => playWithoutEdges(row));

  it.each([64, 128])('reads the links again for a second result in a draw of %i', (drawSize) => {
    playWithoutEdges({
      drawProfile: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize },
      steps: [
        { target: R1(1, 'Main'), outcome: won(1) },
        { target: R1(2, 'Main'), outcome: won(2) },
      ],
    });
  });

  it('refuses conflicting stored and derived targets without overwriting either link', () => {
    const row: Row = {
      drawProfile: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16 },
      steps: [{ target: R1(1, 'Main'), outcome: won(1) }],
    };
    const { prepared } = prepare(row);
    const main = prepared.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Main');
    const matches = matchUpsOf(main)!;
    const source = matches.find((match) => match.roundNumber === 1 && match.roundPosition === 1)!;
    const wrong = matches.find((match) => match.roundNumber === 2 && match.roundPosition === 2)!;
    source.winnerMatchUpId = wrong.matchUpId;
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const refused = play(row, { prepared });
    expect(refused.results[0].error).toEqual(INVALID_STRUCTURE);
    expect(refused.results[0].context.matchUpId).toBe(source.matchUpId);
    expect(storedRecord()).toStrictEqual(prepared);
    expect(refused.notices).toEqual([]);
    expect(refused.v1Writes).toBe(0);
    expect(recorder).not.toHaveBeenCalled();
  });

  it.each(['missing', 'duplicate'])('refuses a %s receiving position without changing the draw', (kind) => {
    const row: Row = { drawProfile: SE_16, steps: [{ target: R1(1), outcome: won(1) }] };
    const { prepared } = prepare(row);
    const secondRound = drawMatchUps(prepared).filter((match) => match.roundNumber === 2);
    const first = secondRound.find((match) => match.roundPosition === 1)!;
    const second = secondRound.find((match) => match.roundPosition === 2)!;
    if (kind === 'duplicate') second.roundPosition = 1;
    else delete first.roundPosition;
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const refused = play(row, { prepared });
    expect(refused.results[0].error).toEqual(INVALID_STRUCTURE);
    expect(refused.record).toEqual(refused.recordBefore);
    expect(storedRecord()).toStrictEqual(prepared);
    expect(refused.notices).toEqual([]);
    expect(refused.v1Writes).toBe(0);
    expect(recorder).not.toHaveBeenCalled();
  });
});
