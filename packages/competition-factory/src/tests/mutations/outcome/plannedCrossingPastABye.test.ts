import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { sortedJson } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, OLYMPIC } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A loser arrives across a link where a carried exit waits, and is awarded it. The exit's own loser then crosses the
 * next link (`forwardCrossingOps`), here where a BYE stands: opposite the seat they take, so they go on through it and
 * the exit waits in the matchUp beyond; or opposite the seat past that one, which stays as it was.
 *
 * Each call is played twice from one prepared record: planned, and with the planner withheld, so the call is read off
 * the old writer's run on a copy of the record. Both leave the same stored record, the same return and the same notices
 * on each topic. The withheld call makes a recording and the planned call makes none.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/carriedExit', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    forwardCrossingOps: (...args: any[]) => (planner.withheld ? undefined : actual.forwardCrossingOps(...args)),
  };
});

// counts the calls read off the old writer's run on a copy
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (...args) => {
    const recording = actual.recordWholeCall(...args);
    if (recording) planner.recordings += 1;
    return recording;
  };
  return { ...actual, recordWholeCall };
});

afterEach(() => {
  planner.withheld = false;
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'crossing-past-a-bye';

// notices are compared by value within each topic: not the order the two writers deliver them in, the write that
// announces them (`context`), or which changed structure a draw's notice names
const byTopicAndValue = (notices: [string, string][]) =>
  notices
    .flatMap(([topic, json]) =>
      (JSON.parse(json) as any[]).map(({ context, structureId, ...item }) => {
        const named = topic === topicConstants.MODIFY_DRAW_DEFINITION ? {} : { structureId };
        return `${topic} ${sortedJson({ ...item, ...named })}`;
      }),
    )
    .sort();

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, string][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => notices.push([topic, JSON.stringify(payloads)]),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    record: sortedJson(tournamentEngine.getTournament().tournamentRecord),
    notices: byTopicAndValue(notices),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    result,
  };
}

const allMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps as any[];
const matchUpAt = (address: string) =>
  allMatchUps().find((m) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}` === address);

type Entry = [address: string, outcome: { winningSide?: number; matchUpStatus?: string }];
type Scenario = {
  expected: Record<string, { matchUpStatus: string; carriedSides: string[] }>;
  participantsCount: number;
  propagatesBye: boolean;
  drawType: string;
  drawSize: number;
  before: Entry[];
  call: Entry;
};

const walkover = (winningSide: number) => ({ matchUpStatus: WALKOVER, winningSide });

const SCENARIOS: [string, Scenario][] = [
  [
    'a BYE opposite the seat, the exit waiting in the matchUp beyond',
    {
      expected: {
        'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] },
        'South|2|1': { matchUpStatus: WALKOVER, carriedSides: ['1'] },
      },
      before: [['East|1|3', walkover(2)]],
      call: ['East|1|4', { winningSide: 2 }],
      participantsCount: 14,
      propagatesBye: false,
      drawType: COMPASS,
      drawSize: 16,
    },
  ],
  [
    'a BYE opposite the seat in the last round of its structure',
    {
      expected: { 'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] } },
      before: [['East|1|3', walkover(2)]],
      call: ['East|1|4', { winningSide: 2 }],
      participantsCount: 7,
      propagatesBye: true,
      drawType: OLYMPIC,
      drawSize: 8,
    },
  ],
  [
    'a BYE opposite the seat past the one taken',
    {
      expected: {
        'South|1|2': { matchUpStatus: WALKOVER, carriedSides: ['1'] },
        'Southeast|1|1': { matchUpStatus: BYE, carriedSides: [] },
        'South|2|1': { matchUpStatus: TO_BE_PLAYED, carriedSides: [] },
      },
      before: [['East|1|6', walkover(1)]],
      call: ['East|1|5', { winningSide: 2 }],
      participantsCount: 15,
      propagatesBye: false,
      drawType: COMPASS,
      drawSize: 16,
    },
  ],
  [
    'two BYEs passed, the second matchUp holding a blank score from an exit taken back',
    {
      expected: {
        'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] },
        'South|2|1': { matchUpStatus: BYE, carriedSides: ['1'] },
      },
      before: [
        ['East|1|4', walkover(1)],
        ['East|1|3', walkover(1)],
        ['East|1|3', { matchUpStatus: TO_BE_PLAYED }],
      ],
      call: ['East|1|3', { winningSide: 1 }],
      participantsCount: 13,
      propagatesBye: false,
      drawType: COMPASS,
      drawSize: 16,
    },
  ],
  [
    'a BYE opposite the seat in the last round, its matchUp holding a blank score from an exit taken back',
    {
      expected: { 'South|1|1': { matchUpStatus: BYE, carriedSides: ['1'] } },
      before: [
        ['East|1|3', { matchUpStatus: DOUBLE_DEFAULT }],
        ['East|1|2', walkover(1)],
        ['East|1|1', walkover(2)],
        ['East|1|4', { winningSide: 2 }],
        ['East|1|2', { matchUpStatus: TO_BE_PLAYED }],
      ],
      call: ['East|1|2', { winningSide: 2 }],
      participantsCount: 8,
      propagatesBye: false,
      drawType: OLYMPIC,
      drawSize: 8,
    },
  ],
  [
    'the arrival awarded two waiting exits, whose losers both cross',
    {
      expected: {
        'Southwest|1|1': { matchUpStatus: WALKOVER, carriedSides: ['1'] },
        'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] },
        'South|2|1': { matchUpStatus: BYE, carriedSides: ['1'] },
      },
      before: [
        ['East|1|4', walkover(1)],
        ['East|1|7', walkover(1)],
        ['East|1|2', walkover(1)],
        ['East|2|4', walkover(1)],
        ['East|2|1', walkover(2)],
      ],
      call: ['East|1|3', { winningSide: 1 }],
      participantsCount: 13,
      propagatesBye: false,
      drawType: COMPASS,
      drawSize: 16,
    },
  ],
  [
    'the arrival awarded a second waiting exit in the final, which sends nobody on',
    {
      expected: {
        'South|1|1': { matchUpStatus: BYE, carriedSides: ['2'] },
        'West|2|1': { matchUpStatus: WALKOVER, carriedSides: ['1'] },
      },
      before: [
        ['East|1|4', walkover(2)],
        ['East|1|2', walkover(1)],
        ['East|1|1', { matchUpStatus: DOUBLE_WALKOVER }],
      ],
      call: ['East|1|3', { winningSide: 1 }],
      participantsCount: 8,
      propagatesBye: true,
      drawType: COMPASS,
      drawSize: 8,
    },
  ],
];

it.each(SCENARIOS)('%s: the crossing is planned', (_, scenario) => {
  const { drawType, drawSize, participantsCount, propagatesBye } = scenario;
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: propagatesBye } },
    drawProfiles: [{ drawType, drawSize, participantsCount, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  const params = ([address, outcome]: Entry) => ({
    matchUpId: matchUpAt(address).matchUpId,
    propagateExitStatus: true,
    outcome,
    drawId,
  });
  for (const entry of scenario.before) {
    expect(tournamentEngine.setMatchUpStatus(params(entry)).success).toEqual(true);
  }
  const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const call = params(scenario.call);

  const read = play(prepared, call, true);
  const own = play(prepared, call, false);
  expect(own.result.success).toEqual(true);
  expect(own.result).toEqual(read.result);
  expect(own.arrayStack).toEqual(read.arrayStack);
  expect(own.record).toEqual(read.record);
  expect(own.notices).toEqual(read.notices);
  expect([read.recordings, own.recordings]).toEqual([1, 0]);

  // the state itself, so that two writers wrong in the same way do not pass
  for (const [address, { matchUpStatus, carriedSides }] of Object.entries(scenario.expected)) {
    const matchUp = matchUpAt(address);
    expect(matchUp.matchUpStatus, address).toEqual(matchUpStatus);
    expect(Object.keys(matchUp.sideExitProvenance ?? {}), address).toEqual(carriedSides);
  }
});
