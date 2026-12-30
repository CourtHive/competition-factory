import { directResult, history, reportOfferedActions, takeOfferedResult } from '@Tests/testHarness/offeredActions';
import { removeDoubleExit } from '@Mutate/drawDefinitions/matchUpGovernor/removeDoubleExit';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';

import { captureReturn, expectReturnParity } from '@Tests/testHarness/outcome/returnParity';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { createSeededRandom } from '@Tools/prng';
import { setClock } from '@Tools/clock';

// constants and types

import { LUCKY_DRAW } from '@Constants/drawDefinitionConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import {
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * A LUCKY DRAW'S DOUBLE EXIT ADVANCES NOBODY. It is written on its own matchUp and produces nothing
 * in the next round, in a round of even size (whose winners go on as in any elimination draw) as in one of odd size
 * (whose advancement is chosen, `luckyDrawAdvancement`). A lucky draw's later rounds store no drawPositions until
 * somebody reaches them, and nothing reads them as though they did.
 */
afterEach(() => {
  vi.restoreAllMocks();

  setSubscriptions({ subscriptions: {} });
  setClock();
});

type Call = { matchUpId: string; outcome: Record<string, unknown>; params?: Record<string, unknown> };

const won = (winningSide: number) => generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;

function generate(drawSize: number, nonRandom = 1) {
  setClock('2026-10-25T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'd', drawSize, drawType: LUCKY_DRAW }],
    setState: true,
    nonRandom,
  });
}

const stored = () => structuredClone(tournamentEngine.getTournament().tournamentRecord);
const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps as any[];
const storedMatchUps = (record: string): MatchUp[] =>
  JSON.parse(record).events[0].drawDefinitions[0].structures[0].matchUps;

/** the call from a copy of `prepared`: its result, the record, the notices, and the stored record object for object */
function play(prepared: any, { matchUpId, outcome, params }: Call) {
  setSubscriptions({ subscriptions: {} });
  tournamentEngine.setState(structuredClone(prepared));
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${canonicalJson(payload)}`)),
      ]),
    ),
  });

  setClock('2026-10-25T00:01:00.000Z');
  const returned = captureReturn(
    tournamentEngine.setMatchUpStatus({
      outcome: structuredClone(outcome),
      drawId: 'd',
      matchUpId,
      ...params,
    }),
  );
  return {
    record: canonicalJson(tournamentEngine.getTournament().tournamentRecord),
    graph: storedGraph(returned.result),
    returned,
    result: canonicalJson(returned.result),
    notices,
  };
}

/** v2 and the differential leave what v1 leaves */
function alike(prepared: any, call: Call, context?: string, assertNative = false) {
  const writer = assertNative ? vi.spyOn(stateWriter, 'setMatchUpState') : undefined;
  const v1 = play(prepared, call);
  {
    writer?.mockClear();
    const actual = play(prepared, call);
    if (writer) expect(writer).not.toHaveBeenCalled();
    expectReturnParity(actual.returned, v1.returned, context);
    expect(actual.record, context).toEqual(v1.record);
    expect(actual.notices, context).toEqual(v1.notices);
    expect(actual.graph, context).toEqual(v1.graph);
  }
  writer?.mockRestore();
  return v1;
}

// 5 and 11: a BYE, and rounds of odd size; 7: a BYE, every round even; 8: no lucky round at all; 12: an even round
// feeding an odd one
describe.each([5, 7, 8, 11, 12])('LUCKY_DRAW %i: a first-round double exit', (drawSize) => {
  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT])(
    '%s is written on its own matchUp and produces nothing',
    (matchUpStatus) => {
      generate(drawSize);
      const prepared = stored();
      const before = storedMatchUps(canonicalJson(prepared));
      const open = drawMatchUps().filter(
        (matchUp) => matchUp.roundNumber === 1 && matchUp.matchUpStatus === TO_BE_PLAYED,
      );
      expect(open.length).toBeGreaterThan(1);
      const recorder = vi.spyOn(recording, 'recordWholeCall').mockReturnValue(undefined);
      for (const { matchUpId } of open) {
        const v1 = alike(prepared, { matchUpId, outcome: { matchUpStatus } }, `R1 ${matchUpId}`, true);
        expect(recorder).not.toHaveBeenCalled();
        expect(JSON.parse(v1.result)).toEqual({ success: true });
        const after = storedMatchUps(v1.record);
        expect(after.find((matchUp) => matchUp.matchUpId === matchUpId)?.matchUpStatus).toEqual(matchUpStatus);
        // every other matchUp is as it was, stamp and all
        expect(after.filter((matchUp) => matchUp.matchUpId !== matchUpId)).toEqual(
          before.filter((matchUp) => matchUp.matchUpId !== matchUpId),
        );
      }
    },
  );

  it('asked again, it changes nothing; cleared, the matchUp is to be played again and nothing else moved', () => {
    generate(drawSize);
    const before = storedMatchUps(canonicalJson(stored()));
    const { matchUpId } = drawMatchUps().find(
      (matchUp) => matchUp.roundNumber === 1 && matchUp.matchUpStatus === TO_BE_PLAYED,
    );
    const doubleExit = { matchUpId, outcome: { matchUpStatus: DOUBLE_WALKOVER } };
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', ...doubleExit }).success).toEqual(true);
    const entered = stored();
    const recorder = vi.spyOn(recording, 'recordWholeCall').mockReturnValue(undefined);
    const again = alike(entered, doubleExit, undefined, true);
    expect(recorder).not.toHaveBeenCalled();
    expect(JSON.parse(again.result)).toEqual({ success: true });
    expect(storedMatchUps(again.record)).toEqual(storedMatchUps(canonicalJson(entered)));
    const cleared = alike(entered, { matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } });
    expect(recorder).not.toHaveBeenCalled();
    recorder.mockRestore();
    expect(JSON.parse(cleared.result)).toEqual({ success: true });
    const after = storedMatchUps(cleared.record);
    expect(after.find((matchUp) => matchUp.matchUpId === matchUpId)?.matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(after.filter((matchUp) => matchUp.matchUpId !== matchUpId)).toEqual(
      before.filter((matchUp) => matchUp.matchUpId !== matchUpId),
    );
  });
});

it('plans a noted double exit and a correction from a played result', () => {
  generate(8);
  const { matchUpId } = drawMatchUps().find((matchUp) => matchUp.roundNumber === 1);
  const before = stored();
  expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: won(1) }).success).toBe(true);
  const decided = stored();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  for (const [prepared, params] of [
    [before, { notes: 'director entry' }],
    [decided, {}],
  ] as const) {
    recorder.mockClear();
    const v1 = alike(prepared, { matchUpId, outcome: { matchUpStatus: DOUBLE_DEFAULT }, params }, undefined, true);
    expect(v1.returned.result.success).toBe(true);
    expect(recorder).not.toHaveBeenCalled();
  }
});

it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT])('the first winner after %s takes a waiting award', (matchUpStatus) => {
  generate(8);
  const fresh = stored();
  const matches = drawMatchUps();
  const at = (round: number, position: number) =>
    matches.find((m) => m.roundNumber === round && m.roundPosition === position).matchUpId;
  const enter = (matchUpId: string, outcome: Record<string, unknown>) =>
    expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome }).success).toBe(true);
  const play = (correct: boolean) => {
    setClock('2026-10-25T00:01:00.000Z');
    tournamentEngine.setState(structuredClone(fresh));
    enter(at(1, 1), won(1));
    if (correct) enter(at(1, 2), { matchUpStatus });
    setClock('2026-10-25T00:02:00.000Z');
    enter(at(2, 1), { matchUpStatus: WALKOVER, winningSide: 2 });
    setClock('2026-10-25T00:03:00.000Z');
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(at(1, 2), won(1));
    if (correct) expect(recorder).not.toHaveBeenCalled();
    recorder.mockRestore();
    return stored();
  };
  const corrected = play(true);
  const after = storedMatchUps(canonicalJson(corrected));
  expect(after.find((m) => m.matchUpId === at(2, 1))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(after.find((m) => m.matchUpId === at(3, 1))?.drawPositions).toContain(3);
  // A correction keeps the source's original scoring time. All other fields, including the award, match fresh play.
  const expected = play(false);
  const source = expected.events[0].drawDefinitions[0].structures[0].matchUps.find(
    (m: MatchUp) => m.matchUpId === at(1, 2),
  );
  expect(source.schedule.scoredTime).toBe('2026-10-25T00:03:00.000Z');
  source.schedule.scoredTime = '2026-10-25T00:01:00.000Z';
  expect(corrected).toStrictEqual(expected);
});

// a double exit stored with no `scoredTime` (an older record's, or one a failed write left): v1 stamps it when the same
// double exit is asked again, and v2 leaves what v1 leaves
it('a lucky double exit holding no scoredTime, asked again, is stamped under every pipeline', () => {
  generate(8);
  const { matchUpId } = drawMatchUps().find((matchUp) => matchUp.roundNumber === 1);
  const doubleExit = { matchUpId, outcome: { matchUpStatus: DOUBLE_WALKOVER } };
  expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', ...doubleExit }).success).toEqual(true);
  const entered = stored();
  const held = entered.events[0].drawDefinitions[0].structures[0].matchUps.find(
    (matchUp: MatchUp) => matchUp.matchUpId === matchUpId,
  );
  expect(held.schedule?.scoredTime).toBeDefined();
  delete held.schedule;
  const again = alike(entered, doubleExit);
  expect(JSON.parse(again.result)).toEqual({ success: true });
  expect(
    storedMatchUps(again.record).find((matchUp) => matchUp.matchUpId === matchUpId)?.schedule?.scoredTime,
  ).toBeDefined();
});

const DOUBLE_EXITS: string[] = [DOUBLE_WALKOVER, DOUBLE_DEFAULT];

/** the statuses of the sources the matchUps' sides record an exit from, where that source was a double exit */
const producedFrom = (matchUps: MatchUp[]) =>
  matchUps
    .flatMap((matchUp) => Object.values((matchUp as any).sideExitProvenance ?? {}) as any[])
    .map((provenance) => provenance?.previousMatchUpStatus)
    .filter((status) => DOUBLE_EXITS.includes(status));

reportOfferedActions(import.meta.url);

/** a result, a clear or an exit proposed for any matchUp that is not a BYE */
function proposeCall(random: () => number) {
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
  const matchUp = pick(drawMatchUps().filter((each) => each.matchUpStatus !== 'BYE'));
  const side = pick([1, 2]);
  const outcome = pick<Record<string, unknown>>([
    won(side),
    won(side),
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: DOUBLE_DEFAULT },
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
    { matchUpStatus: WALKOVER, winningSide: side },
    { matchUpStatus: DEFAULTED, winningSide: side },
    {
      ...generateOutcomeFromScoreString({ scoreString: '6-1 2-1', winningSide: side }).outcome,
      matchUpStatus: RETIRED,
    },
  ]);
  const params = random() < 0.3 ? { propagateExitStatus: true } : {};
  return { matchUp, outcome, params };
}

/**
 * A SEEDED WALK of a lucky draw: the results, clears, single and double exits its matchUps offer, each from the record
 * v1 leaves before it. No call throws, v2 and the differential leave what v1 leaves, and no matchUp ever holds an exit
 * a double exit produced. A proposal the matchUp does not offer is proposed again, up to four times a step.
 */
describe.each([7, 8, 11, 12])('LUCKY_DRAW %i: along a seeded walk', (drawSize) => {
  it('no call throws, v2 leaves what v1 leaves, and a double exit produces nothing', () => {
    generate(drawSize, drawSize);
    const random = createSeededRandom(drawSize);
    let record = stored();
    let doubleExits = 0;
    for (let step = 0; step < 60; step++) {
      tournamentEngine.setState(structuredClone(record));
      let offered: ReturnType<typeof proposeCall> | undefined;
      for (let proposal = 0; proposal < 4 && !offered; proposal += 1) {
        const proposed = proposeCall(random);
        const { matchUpId } = proposed.matchUp;
        const taken = takeOfferedResult({ drawId: 'd', matchUpId, outcome: proposed.outcome, ...proposed.params });
        if (taken) offered = { ...proposed, outcome: taken.params.outcome };
      }
      if (!offered) continue;
      const { matchUp, outcome, params } = offered;
      const call = { matchUpId: matchUp.matchUpId, outcome, params };
      const context = `step ${step}: R${matchUp.roundNumber}P${matchUp.roundPosition} ${JSON.stringify({ outcome, params }).slice(0, 120)}`;
      const v1 = alike(record, call, context);

      tournamentEngine.setState(structuredClone(record));
      tournamentEngine.setMatchUpStatus({ drawId: 'd', ...call, ...params });
      record = stored();
      const matchUps = storedMatchUps(v1.record);
      if (matchUps.some((each) => DOUBLE_EXITS.includes(each.matchUpStatus as string))) doubleExits += 1;
      // nothing a double exit produced: no side of any matchUp records an exit that came from one
      expect(producedFrom(matchUps), context).toEqual([]);
    }
    expect(doubleExits).toBeGreaterThan(5);
  });
});

// the same proposals on one draw, each sent whether or not it is offered
it('LUCKY_DRAW 8: direct calls are refused with nothing changed, or leave a consistent draw', () => {
  generate(8, 8);
  const random = createSeededRandom(8);
  const log = history('lucky direct | drawSize 8');
  for (let step = 0; step < 60; step++) {
    const { matchUp, outcome, params } = proposeCall(random);
    const request = { drawId: 'd', matchUpId: matchUp.matchUpId, outcome, ...params };
    if (log.finding(directResult(request, log, `R${matchUp.roundNumber}P${matchUp.roundPosition}`))) break;
  }
});

it('preserves the public error fields and diagnostic array on a refused lucky outcome', () => {
  generate(8);
  const { matchUpId } = drawMatchUps().find((matchUp) => matchUp.roundNumber === 1);
  const refused = alike(stored(), { matchUpId, outcome: { matchUpStatus: 'INVALID_STATUS' } });
  expect(refused.returned.result.error).toBeDefined();
  expect(refused.returned.arrayStack).toBe(true);
});

it('leaves a lucky draw untouched when an unwind has no indexed downstream receipts', () => {
  const source: MatchUp = { matchUpId: 'double-exit', matchUpStatus: DOUBLE_WALKOVER };
  const waiting: MatchUp = { matchUpId: 'next-round', matchUpStatus: TO_BE_PLAYED };
  const drawDefinition = {
    drawId: 'lucky',
    drawType: LUCKY_DRAW,
    structures: [{ structureId: 'main', matchUps: [source, waiting] }],
  };
  const before = structuredClone(drawDefinition);
  // a partial context: a lucky draw's unwind returns before it reads its targets
  const unwind = { drawDefinition, matchUp: source } as unknown as Parameters<typeof removeDoubleExit>[0];
  expect(removeDoubleExit(unwind).success).toBe(true);
  expect(drawDefinition).toEqual(before);
});
