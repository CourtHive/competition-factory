import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { deleteNotices, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { prepareCall, type RecordedCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { topicConstants } from '@Constants/topicConstants';
import { BYE_WITH_RESULT } from '@Query/drawDefinition/getStructureInconsistencies';
import { createSeededRandom } from '@Tools/prng';
import type { Tournament } from '@Types/tournamentTypes';
import { setClock } from '@Tools/clock';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const drawId = 'team-double-exit';
const main = (record: Tournament) =>
  matchUpsOf(record.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Main'))!;
const at = (record: Tournament, round: number, position: number) =>
  main(record).find((m) => m.roundNumber === round && m.roundPosition === position)!;
const stored = () => Object.values(getTournamentRecords())[0] as Tournament;

beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(289));
});
afterEach(() => {
  vi.restoreAllMocks();
  setClock();
  setSubscriptions({ subscriptions: {} });
});

function relabel(matchUpId: string) {
  return {
    drawId,
    matchUpId,
    outcome: { matchUpStatus: 'DOUBLE_DEFAULT' },
    propagateExitStatus: true,
    allowChangePropagation: true,
  };
}
function generate(drawSize: number, participantsCount: number) {
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawSize,
        participantsCount,
        eventType: 'TEAM',
        tieFormat: resolveTieFormat('DOMINANT_DUO'),
        drawType: 'FIRST_MATCH_LOSER_CONSOLATION',
      },
    ],
    nonRandom: 289,
    setState: true,
  });
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
}

function beforeHistoricalClinch() {
  return prepareCall(() => {
    generate(8, 6);
    const adjacent = at(stored(), 1, 2),
      lines = at(stored(), 1, 1).tieMatchUps!;
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId: adjacent.matchUpId,
        outcome: { matchUpStatus: 'DOUBLE_WALKOVER' },
        enableAutoCalc: true,
      }).success,
    ).toBe(true);
    expect(
      engine.setMatchUpStatus({ drawId, matchUpId: lines[0].matchUpId, outcome: { matchUpStatus: 'TO_BE_PLAYED' } })
        .success,
    ).toBe(true);
    // the dual at 1|1 is a BYE: since 8.0.0 none of its lines takes a result
    const line = {
      drawId,
      matchUpId: lines[2].matchUpId,
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 2 },
      propagateExitStatus: true,
    };
    expect(engine.setMatchUpStatus(line).error?.code).toBe('ERR_INVALID_MATCHUP_STATUS');
    // Older writers admitted it, and the line's tally took the dual off its BYE: planted as they stored it
    const dual = at(stored(), 1, 1);
    expect(dual.matchUpStatus).toBe('BYE');
    Object.assign(dual.tieMatchUps![2], {
      score: { scoreStringSide1: '', scoreStringSide2: '' },
      matchUpStatus: 'WALKOVER',
      winningSide: 2,
    });
    Object.assign(dual, {
      score: { scoreStringSide1: '0-1', scoreStringSide2: '1-0', sets: [{ side1Score: 0, side2Score: 1 }] },
      matchUpStatus: 'IN_PROGRESS',
    });
    return relabel(adjacent.matchUpId);
  });
}

function historicalClinch(winner: 1 | 2 = 2) {
  const call = beforeHistoricalClinch();
  // Older writers admitted the line that clinched for a BYE and kept both positions in the next duals.
  const sibling = at(call.prepared, 1, 1),
    semi = at(call.prepared, 2, 1),
    final = at(call.prepared, 3, 1);
  expect(sibling.drawPositions).toEqual([1, 2]);
  expect(semi.drawPositions).toEqual([1]);
  expect(final.drawPositions).toEqual([1]);
  sibling.matchUpStatus = 'COMPLETED';
  sibling.winningSide = winner;
  semi.drawPositions = [1, 2];
  final.drawPositions = [1, 2];
  final.matchUpStatus = 'BYE';
  return call;
}

const byeWithResult = () =>
  (engine.getDrawInconsistencies({ drawId }).inconsistencies ?? [])
    .filter((issue: any) => issue.issueType === BYE_WITH_RESULT)
    .map((issue: any) => issue.matchUpId);
function expectSettledBye() {
  const dual = at(stored(), 1, 1);
  expect([dual.matchUpStatus, dual.winningSide]).toEqual(['BYE', undefined]);
  expect(dual.tieMatchUps!.map((line) => [line.matchUpStatus, line.winningSide])).toEqual(
    dual.tieMatchUps!.map(() => ['TO_BE_PLAYED', undefined]),
  );
  expect(byeWithResult()).toEqual([]);
}

type Route = 'direct' | 'queue-off' | 'queue-on';
function check(call: RecordedCall, route: Route, accepted: boolean, code = 'ERR_EXISTING_POSITION_ASSIGNMENT') {
  setSubscriptions({ subscriptions: {} });
  expect(engine.setState(structuredClone(call.prepared)).success).toBe(true);
  deleteNotices();
  const batches: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(Object.values(topicConstants).map((topic) => [topic, () => batches.push(topic)])),
  });
  setClock('2026-10-25T00:48:00Z');
  const before = storedGraph();
  const params = structuredClone(call.params);
  const result =
    route === 'direct'
      ? engine.setMatchUpStatus(params)
      : engine.executionQueue([{ method: 'setMatchUpStatus', params }], route === 'queue-on');
  if (accepted) {
    expect(result.success).toBe(true);
    expect(batches).toContain('modifyMatchUp');
  } else {
    expect(result.error?.code).toBe(code);
    expect(storedGraph()).toStrictEqual(before);
    expect(batches).toEqual([]);
    if (route !== 'direct') expect(result.rolledBack).toBe(route === 'queue-on');
  }
}

it.each(['direct', 'queue-off', 'queue-on'] as const)(
  'refuses before writing when the other feeder still holds both receiver positions (%s)',
  (route) => {
    check(historicalClinch(), route, false);
    check(historicalClinch(1), route, false);
    const reverse = historicalClinch();
    at(reverse.prepared, 1, 2).matchUpStatus = 'DOUBLE_DEFAULT';
    reverse.params.outcome = { matchUpStatus: 'DOUBLE_WALKOVER' };
    check(reverse, route, false);
    // a planted line result beside the BYE: an accepted write makes the dual the BYE again and clears its line
    const planted = beforeHistoricalClinch();
    engine.setState(structuredClone(planted.prepared));
    expect(byeWithResult()).toEqual([at(planted.prepared, 1, 1).matchUpId]);
    check(planted, route, true);
    expectSettledBye();
    const sparse = beforeHistoricalClinch();
    at(sparse.prepared, 2, 1).drawPositions!.length = 2;
    check(sparse, route, true);
    expectSettledBye();
    // whichever positions the next match holds, a BYE that won keeps the double exit beside it as it is
    for (const other of [3, 7]) {
      const call = historicalClinch();
      at(call.prepared, 2, 1).drawPositions = [1, other];
      check(call, route, false, 'ERR_INVALID_MATCHUP');
    }
  },
);

it.each(['direct', 'queue-off', 'queue-on'] as const)(
  'releases the source’s own advancement from a full TEAM receiver (%s)',
  (route) => {
    const call = prepareCall(() => {
      generate(4, 4);
      for (const position of [1, 2]) {
        const semi = at(stored(), 1, position);
        expect(playFixtureResult({ drawId, matchUpId: semi.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
          true,
        );
      }
      return relabel(at(stored(), 1, 1).matchUpId);
    });
    const final = at(call.prepared, 2, 1);
    expect(final.drawPositions).toHaveLength(2);
    check(call, route, true);
    expect(at(stored(), 2, 1).drawPositions).toEqual([3]);
  },
);

it.each(['LUCKY_DRAW', 'ADAPTIVE'] as const)(
  'a BYE that won keeps the double exit beside it in a %s too',
  (drawType) => {
    const call = historicalClinch();
    call.prepared.events![0].drawDefinitions![0].drawType = drawType;
    for (const route of ['direct', 'queue-off', 'queue-on'] as const) check(call, route, false, 'ERR_INVALID_MATCHUP');
  },
);

it('lines played beside a BYE are not a BYE that won: the call keeps the answer it had', () => {
  const call = prepareCall(() => {
    mocks.generateTournamentRecord({
      drawProfiles: [
        { tieFormat: resolveTieFormat('DOMINANT_DUO'), participantsCount: 7, eventType: 'TEAM', drawSize: 8, drawId },
      ],
      nonRandom: 289,
      setState: true,
    });
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const bye = main(stored()).find((m) => m.matchUpStatus === 'BYE')!;
    const [first, second] = main(stored()).filter(
      (m) => m.roundNumber === 1 && Math.ceil(m.roundPosition! / 2) !== Math.ceil(bye.roundPosition! / 2),
    );
    for (const [matchUp, matchUpStatus] of [
      [first, 'DOUBLE_DEFAULT'],
      [second, 'DOUBLE_WALKOVER'],
    ] as const)
      expect(
        engine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, outcome: { matchUpStatus }, drawId }).success,
      ).toBe(true);
    // older versions let a line be played beside the BYE, and stored receipts by side number
    const beside = main(stored()).find((m) => m.matchUpId === bye.matchUpId)!;
    Object.assign(beside.tieMatchUps![0], { matchUpStatus: 'DEFAULTED', winningSide: 2 });
    beside.matchUpStatus = 'IN_PROGRESS';
    const met = main(stored()).find((m) => m.matchUpId === first.winnerMatchUpId)!;
    met.sideExitProvenance = Object.fromEntries(Object.values(met.sideExitProvenance ?? {}).map((r, i) => [i + 1, r]));
    return { ...relabel(first.matchUpId), outcome: { matchUpStatus: 'DOUBLE_WALKOVER' } };
  });
  expect(engine.setState(structuredClone(call.prepared)).success).toBe(true);
  const result = engine.setMatchUpStatus(structuredClone(call.params));
  expect(result.error?.code).toBe('ERR_INVALID_VALUES');
  expect(result.info).toMatch(/unmigrated/);
});

it.each([
  ['the double exit', 2],
  ['the match the BYE won', 1],
])('%s can still be cleared where a BYE won', (_label, position) => {
  const { prepared } = historicalClinch();
  engine.setState(structuredClone(prepared));
  const { matchUpId } = at(prepared, 1, position);
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: 'TO_BE_PLAYED' } });
  expect(result.error).toBeUndefined();
  expect(at(stored(), 1, position).winningSide).toBeUndefined();
  // the draw is whole again: the BYE stands in no later match, and its opponent goes on
  expectSettledBye();
  expect(at(stored(), 2, 1).drawPositions).toEqual([1]);
  expect(at(stored(), 1, 2).matchUpStatus).toBe(position === 2 ? 'TO_BE_PLAYED' : 'DOUBLE_WALKOVER');
  expect(at(stored(), 3, 1).matchUpStatus).toBe('TO_BE_PLAYED');
  expect(at(stored(), 3, 1).drawPositions).toEqual(position === 2 ? [] : [1]);
});

it('checks the schedule before clearing a double exit where a BYE won', () => {
  const { prepared } = historicalClinch();
  const { matchUpId } = at(prepared, 1, 2);
  const request = { drawId, matchUpId, outcome: { matchUpStatus: 'TO_BE_PLAYED' } as const };
  const restart = () => expect(engine.setState(structuredClone(prepared)).success).toBe(true);
  restart();
  const answer = engine.setMatchUpStatus(request);
  expect(answer.success).toBe(true);
  const cleared = structuredClone(stored());
  restart();
  const before = structuredClone(stored());
  const matchNotice = vi.fn();
  const drawNotice = vi.fn();
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [topicConstants.MODIFY_MATCHUP]: matchNotice,
      [topicConstants.MODIFY_DRAW_DEFINITION]: drawNotice,
    },
  });
  const refused = engine.setMatchUpStatus({ ...request, schedule: { scheduledDate: 'not-a-date' } });
  expect(refused.error?.code).toBe('ERR_INVALID_DATE');
  expect(stored()).toStrictEqual(before);
  expect(matchNotice).not.toHaveBeenCalled();
  expect(drawNotice).not.toHaveBeenCalled();

  const accepted = engine.setMatchUpStatus({ ...request, schedule: { startTime: '10:00' } });
  expect(accepted).toStrictEqual(answer);
  expect(matchNotice).toHaveBeenCalledWith(
    expect.arrayContaining([
      expect.objectContaining({
        matchUp: expect.objectContaining({ matchUpId }),
      }),
    ]),
  );
  expect(drawNotice).toHaveBeenCalled();
  const after = structuredClone(stored());
  const source = at(after, 1, 2);
  expect(source.timeItems).toEqual([expect.objectContaining({ itemType: 'SCHEDULE.TIME.START', itemValue: '10:00' })]);
  delete source.timeItems;
  expect(after).toStrictEqual(cleared);
});

it('relabelling a double exit in a round robin group succeeds without a bracket receiver', () => {
  const call = prepareCall(() => {
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          drawId,
          drawSize: 4,
          eventType: 'TEAM',
          tieFormat: resolveTieFormat('DOMINANT_DUO'),
          drawType: 'ROUND_ROBIN',
        },
      ],
      nonRandom: 289,
      setState: true,
    });
    const groupMatch = engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.find((m) => m.matchUpType === 'TEAM')!;
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId: groupMatch.matchUpId,
        outcome: { matchUpStatus: 'DOUBLE_WALKOVER' },
      }).success,
    ).toBe(true);
    return relabel(groupMatch.matchUpId);
  });
  for (const route of ['direct', 'queue-off', 'queue-on'] as const) check(call, route, true);
});
