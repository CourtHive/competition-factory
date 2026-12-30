import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import * as advancement from '@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement';
import { withoutDoubleExitArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as placement from '@Mutate/matchUps/outcome/plan/directionOps';
import * as carried from '@Mutate/matchUps/outcome/plan/carriedExit';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import * as seats from '@Mutate/matchUps/outcome/plan/byeChain';
import { setSubscriptions } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import {
  playCall,
  prepareCall,
  strictReturn,
  unversionedNotice,
  type RecordedCall,
} from '@Tests/testHarness/outcome/recordedCallHarness';

// constants and types
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { TEAM } from '@Constants/matchUpTypes';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  COMPASS,
} from '@Constants/drawDefinitionConstants';
import {
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  RETIRED,
  DEFAULTED,
  WALKOVER,
  BYE,
} from '@Constants/matchUpStatusConstants';

type Step = [address: string, outcome: { winningSide?: number; matchUpStatus?: MatchUpStatusUnion; score?: Score }];
type Draw = {
  team?: boolean;
  drawType: string;
  drawSize: number;
  participantsCount: number;
  doubleExitPropagateBye: boolean;
  propagateExitStatus: boolean;
  allowChangePropagation?: boolean;
};

const drawId = 'linked-arrivals';
const clear: Step[1] = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: { sets: [] } };

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function at(address: string) {
  const match = getDrawMatchUps(drawId).find(
    (m) => [m.structureName, m.roundNumber, m.roundPosition].join('|') === address,
  );
  expect(match, address).toBeDefined();
  return match;
}

function prepare(draw: Draw, steps: Step[], last: Step) {
  return prepareCall(() => {
    const { doubleExitPropagateBye, propagateExitStatus, allowChangePropagation, team, ...profile } = draw;
    const dual = team ? { eventType: TEAM, tieFormat: resolveTieFormat('COLLEGE_D3') } : {};
    mocksEngine.generateTournamentRecord({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye } },
      drawProfiles: [{ ...profile, ...dual, drawId }],
      nonRandom: 400101,
      setState: true,
    });
    if (team) expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).error).toBeUndefined();
    const params = ([address, outcome]: Step) => ({
      drawId,
      matchUpId: at(address).matchUpId,
      propagateExitStatus,
      allowChangePropagation,
      outcome,
    });
    for (const step of steps) {
      const request = params(step);
      const result = team ? playFixtureResult(request) : engine.setMatchUpStatus(request);
      expect(result.success, step[0]).toBe(true);
    }
    return params(last);
  });
}

// Each topic retains its full multiset of values. A draw notice may name either affected structure first.
function noticesOf(play: ReturnType<typeof playCall>) {
  return play.notices
    .map((notice) => {
      const split = notice.indexOf(' ');
      const topic = notice.slice(0, split);
      const { context: _context, structureId, ...payload } = JSON.parse(notice.slice(split + 1));
      return topic + ' ' + canonicalJson({ ...payload, ...(topic === MODIFY_DRAW_DEFINITION ? {} : { structureId }) });
    })
    .toSorted((a, b) => a.localeCompare(b, 'en'));
}

// The team case is saved from a fresh draw decided by lines. The other references were recorded
// with the plan withheld. Reference runs are only made with OUTCOME_SAVE_EXPECTATIONS=1.
const expectations = savedExpectations('plannedLinkedArrivals');
afterAll(() => expectations.close());

/** a run as it is compared: the return, strictly, with its stack shape; the stored record; the notices (`noticesOf`) */
const observed = (run: ReturnType<typeof playCall>) => ({
  results: { result: strictReturn(run.result), arrayStack: run.arrayStack },
  record: run.record,
  notices: noticesOf(run).map(unversionedNotice),
});

function compare(call: RecordedCall, withhold?: () => { mockRestore(): void }) {
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const cascade = vi.spyOn(advancement, 'doubleExitAdvancement');
  // the reference run, played only when the expectations are saved; its label is the test it is played in
  const expected = expectations.expectation(expect.getState().currentTestName ?? '', () => {
    if (!withhold) {
      const reference = playCall(call);
      expect(reference.result.success).toBe(true);
      expect(writer).not.toHaveBeenCalled();
      return { observed: observed(reference), facts: {} };
    }
    const planner = withhold();
    const reference = withoutDoubleExitArrivals(() => playCall(call));
    planner.mockRestore();
    expect(reference.result.success).toBe(true);
    expect(whole.mock.results.filter(({ value }) => value)).toHaveLength(1);
    expect(writer).toHaveBeenCalled();
    return { observed: observed(reference), facts: {} };
  });
  expect(expected).toBeDefined();
  whole.mockClear();
  writer.mockClear();
  cascade.mockClear();

  const actual = playCall(call);
  expect(whole).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
  expect(cascade).not.toHaveBeenCalled();
  expect(expectations.differing(expected!, observed(actual))).toEqual([]);
}

it('advances the arriving loser through a match already marked BYE', () => {
  const call = prepare(
    {
      drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
      drawSize: 8,
      participantsCount: 8,
      doubleExitPropagateBye: false,
      propagateExitStatus: true,
      allowChangePropagation: true,
    },
    [
      ['Main|1|3', { matchUpStatus: WALKOVER, winningSide: 2 }],
      ['Main|1|1', { matchUpStatus: DOUBLE_WALKOVER }],
    ],
    ['Main|1|4', { winningSide: 1 }],
  );
  compare(call, () => vi.spyOn(placement, 'planWinnerArrivals').mockReturnValue(undefined));
});

it('awards a carried default at the end of a BYE passage without directing its winner any further', () => {
  const call = prepare(
    {
      drawType: COMPASS,
      drawSize: 8,
      participantsCount: 6,
      doubleExitPropagateBye: false,
      propagateExitStatus: true,
      allowChangePropagation: true,
    },
    [['East|1|3', { winningSide: 1 }]],
    ['East|1|2', { matchUpStatus: DEFAULTED, winningSide: 1 }],
  );
  compare(call, () => {
    const reason = vi.spyOn(carried, 'carriedReason').mockReturnValue('exit');
    const arrivals = vi.spyOn(placement, 'planWinnerArrivals').mockReturnValue(undefined);
    return {
      mockRestore: () => {
        reason.mockRestore();
        arrivals.mockRestore();
      },
    };
  });
});

it('keeps both team sides and their lineups on a terminal carried walkover', () => {
  const call = prepare(
    {
      drawType: COMPASS,
      drawSize: 8,
      participantsCount: 6,
      doubleExitPropagateBye: false,
      propagateExitStatus: true,
      team: true,
    },
    [['East|1|3', { winningSide: 2 }]],
    ['East|1|2', { matchUpStatus: WALKOVER, winningSide: 1 }],
  );
  compare(call);
});

it('resolves the fed consolation seat of a first-match loser after a double default', () => {
  const call = prepare(
    {
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      drawSize: 8,
      participantsCount: 6,
      doubleExitPropagateBye: false,
      propagateExitStatus: true,
      allowChangePropagation: true,
    },
    [['Main|1|3', { winningSide: 1 }]],
    ['Main|2|2', { matchUpStatus: DOUBLE_DEFAULT }],
  );
  compare(call, () => vi.spyOn(seats, 'doubleExitSeatOps').mockReturnValue(undefined));
});

it('keeps a first-match reservation when a walkover becomes a double exit', () => {
  const call = prepare(
    {
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      drawSize: 8,
      participantsCount: 7,
      doubleExitPropagateBye: false,
      propagateExitStatus: true,
      allowChangePropagation: false,
    },
    [
      ['Main|1|3', { winningSide: 1 }],
      ['Main|1|4', { winningSide: 2 }],
      ['Main|2|2', { matchUpStatus: WALKOVER, winningSide: 2 }],
    ],
    ['Main|2|2', { matchUpStatus: DOUBLE_WALKOVER }],
  );
  compare(call, () => vi.spyOn(seats, 'doubleExitSeatOps').mockReturnValue(undefined));
});

it('removes a departed team lineup when a walkover becomes a double exit', () => {
  const call = prepare(
    {
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      drawSize: 8,
      participantsCount: 5,
      doubleExitPropagateBye: false,
      propagateExitStatus: false,
      team: true,
    },
    [
      ['Main|1|3', { winningSide: 2 }],
      ['Main|2|2', { matchUpStatus: WALKOVER, winningSide: 1 }],
    ],
    ['Main|2|2', { matchUpStatus: DOUBLE_WALKOVER }],
  );
  const target = (record: RecordedCall['prepared']) => {
    const consolation = record.events![0].drawDefinitions![0].structures![1];
    return matchUpsOf(consolation)!.find((m) => m.roundNumber === 2 && m.roundPosition === 2)!;
  };
  const before = target(call.prepared);
  expect(before.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(before.sides![0].lineUp?.length).toBeGreaterThan(0);

  const whole = vi.spyOn(recording, 'recordWholeCall');
  const result = playCall(call);
  expect(whole.mock.results.filter(({ value }) => value)).toHaveLength(0);
  expect(result.result.success).toBe(true);
  const after = target(JSON.parse(result.record));
  expect(after.matchUpId).toBe(before.matchUpId);
  expect(after.matchUpStatus).toBe(BYE);
  expect(after.sides![0]).not.toHaveProperty('lineUp');
  expect(matchUpUpdates(result)).toContainEqual(
    expect.objectContaining({ matchUpId: after.matchUpId, matchUpStatus: BYE }),
  );
});

function matchUpUpdates(play: ReturnType<typeof playCall>) {
  return play.notices
    .filter((notice) => notice.startsWith(MODIFY_MATCHUP + ' '))
    .map((notice) => JSON.parse(notice.slice(MODIFY_MATCHUP.length + 1)).matchUp);
}

const arrival: Step = ['Consolation|2|2', { winningSide: 1 }];
const finalAddress = 'Consolation|4|1';

function openFinal(afterClear = true) {
  const standing: Step[] = [
    ['Main|1|3', { winningSide: 2 }],
    ['Main|2|1', { matchUpStatus: RETIRED, winningSide: 2 }],
    ['Main|2|2', { matchUpStatus: WALKOVER, winningSide: 2 }],
    ['Main|3|1', { matchUpStatus: DOUBLE_WALKOVER }],
  ];
  if (afterClear) standing.push(['Consolation|2|2', { matchUpStatus: DOUBLE_WALKOVER }], ['Consolation|2|2', clear]);
  return prepare(
    {
      drawType: FEED_IN_CHAMPIONSHIP,
      drawSize: 8,
      participantsCount: 5,
      doubleExitPropagateBye: false,
      propagateExitStatus: true,
    },
    standing,
    arrival,
  );
}

function clearAndRepeat(call: RecordedCall) {
  expect(playCall(call).result.success).toBe(true);
  return prepareCall(() => {
    expect(engine.setMatchUpStatus({ ...call.params, outcome: clear }).success).toBe(true);
    expect(at(finalAddress).matchUpStatus).toBe(BYE);
    return call.params;
  });
}

function finalOf(call: RecordedCall) {
  const consolation = call.prepared.events![0].drawDefinitions![0].structures!.find(
    (s) => s.structureName === 'Consolation',
  );
  const final = matchUpsOf(consolation)!.find((m) => m.roundNumber === 4)!;
  expect(positionAssignmentsOf(consolation)).toContainEqual(
    expect.objectContaining({ drawPosition: 1, bye: true, byeFromPropagation: true }),
  );
  expect(final.drawPositions).toEqual([1]);
  return final;
}

it('keeps the independent final bye after either clear, as on the four standing results alone', () => {
  // The two histories last touched the final on different calls.
  function standingFinal(call: RecordedCall) {
    const { updatedAt: _updatedAt, ...final } = finalOf(call);
    return final;
  }
  const fresh = standingFinal(openFinal(false));
  expect(fresh.matchUpStatus).toBe(BYE);
  const cleared = openFinal();
  expect(standingFinal(cleared)).toStrictEqual(fresh);
  expect(standingFinal(clearAndRepeat(cleared))).toStrictEqual(fresh);
});

it.each(['first entry', 're-entry'])(
  'plans the conversion of a playable final holding a propagated BYE on %s',
  (entry) => {
    let call = openFinal();
    if (entry === 're-entry') call = clearAndRepeat(call);
    // Both clears keep the independent bye. Reproduce a previously saved
    // final that lost its status while the assignment stayed in place.
    const final = finalOf(call);
    expect(final.matchUpStatus).toBe(BYE);
    final.matchUpStatus = TO_BE_PLAYED;
    const whole = vi.spyOn(recording, 'recordWholeCall');
    const result = playCall(call);
    expect(whole).not.toHaveBeenCalled();
    expect(result.result.success).toBe(true);
    expect(at(finalAddress).matchUpStatus).toBe(BYE);
    expect(matchUpUpdates(result)).toContainEqual(
      expect.objectContaining({ matchUpId: final.matchUpId, matchUpStatus: BYE }),
    );
  },
);

it('can plan the repeat after the first arrival has already converted the final to a BYE', () => {
  const repeat = clearAndRepeat(openFinal());
  compare(repeat, () => vi.spyOn(placement, 'planWinnerArrivals').mockReturnValue(undefined));
  expect(at(finalAddress).matchUpStatus).toBe(BYE);
});
