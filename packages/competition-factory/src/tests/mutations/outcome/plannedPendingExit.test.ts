import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { storedGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { COMPLETED, DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  SINGLE_ELIMINATION,
  CURTIS_CONSOLATION,
  COMPASS,
  FEED_IN,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

/**
 * A director's WALKOVER or DEFAULTED awarded to a side nobody holds yet is planned as ops (`plan/pendingExit.ts`).
 *
 * A position awaiting a loser now takes the award. For each new success the original refusal must match the saved
 * result. Replay the standing results from a new draw to verify the award, its receipt and the notices.
 * Every other call met along the seeded walk is played from a prepared record and compared with a saved
 * expectation (`saved/plannedPendingExit.json`): the same stored record, the same return with its stored-object graph
 * and the same ordered notices. The expectation was taken from the same call with the planner withheld, so read off
 * the old writer's run on a copy of the record; that reference run is played only when the expectations are saved
 * (`OUTCOME_SAVE_EXPECTATIONS=1`). The planned call makes no recording.
 *
 * A default keeps the submitted score even without propagation. The reference for that local write uses the
 * scored record and notices from the propagation case, with the local return. A pair of empty score
 * strings is equivalent to omitting the score on a pending default.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/pendingExit', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    pendingExitOps: (...args: any[]) => (planner.withheld ? undefined : actual.pendingExitOps(...args)),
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

const drawId = 'pending-exit';
const SEEDS = (process.env.PENDING_EXIT_SEEDS ?? '11').split(',').map(Number);
const STEPS = Number(process.env.PENDING_EXIT_STEPS ?? 7);

const all = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const occupants = (matchUp: any) => matchUp.sides?.filter((side: any) => side.participantId).length;
const open = (matchUp: any) => matchUp.matchUpStatus === TO_BE_PLAYED && !matchUp.winningSide;
const lone = (matchUp: any) =>
  open(matchUp) && occupants(matchUp) === 1 && !matchUp.sides.some((side: any) => side.bye);
const ready = (matchUp: any) => open(matchUp) && occupants(matchUp) === 2;
const presentSide = (matchUp: any) => matchUp.sides.find((side: any) => side.participantId).sideNumber;

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${JSON.stringify(payload)}`)),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    record: JSON.stringify(tournamentEngine.getTournament().tournamentRecord),
    graph: storedGraph(result),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    notices,
    result,
  };
}

type Submission = Parameters<typeof tournamentEngine.setMatchUpStatus>[0];

/** one step of the walk: a result, a scored result, a clear, a double exit or a pending exit, by the seeded roll */
function step(next: () => number, results: Submission[]) {
  const pick = (matchUps: any[]) => matchUps[Math.floor(next() * matchUps.length)];
  const matchUps = all();
  const playable = matchUps.filter(ready);
  const decided = matchUps.filter((matchUp: any) => matchUp.winningSide && matchUp.matchUpStatus !== 'BYE');
  const alone = matchUps.filter(lone);
  const roll = next();
  let params: any;
  if (roll < 0.15 && decided.length) {
    const score = { scoreStringSide1: '', scoreStringSide2: '' };
    params = {
      matchUpId: pick(decided).matchUpId,
      outcome: { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score },
    };
  } else if (roll < 0.25 && playable.length) {
    params = { matchUpId: pick(playable).matchUpId, outcome: { matchUpStatus: DOUBLE_WALKOVER } };
  } else if (roll < 0.4 && alone.length) {
    const target = pick(alone);
    const matchUpStatus = next() < 0.5 ? WALKOVER : DEFAULTED;
    params = {
      outcome: { matchUpStatus, winningSide: 3 - presentSide(target) },
      propagateExitStatus: next() < 0.5,
      matchUpId: target.matchUpId,
    };
  } else if (roll < 0.5 && playable.length) {
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({
      matchUpStatus: COMPLETED,
      scoreString: '6-1 6-2',
      winningSide: 1,
    });
    params = { matchUpId: pick(playable).matchUpId, propagateExitStatus: true, outcome };
  } else if (playable.length) {
    params = { matchUpId: pick(playable).matchUpId, outcome: { winningSide: 1 + Math.floor(next() * 2) } };
  } else return false;
  // Preserve the walk that produced the saved states. An award to a numbered
  // position awaiting a loser was refused there. Test it in the matrix below.
  const award = alone.find((m) => m.matchUpId === params.matchUpId);
  if (award?.sides?.some((side) => !side.participantId && side.drawPosition && !side.qualifier)) return true;
  const held = structuredClone({ ...params, drawId });
  if (tournamentEngine.setMatchUpStatus({ ...params, drawId }).success) results.push(held);
  return true;
}

/** the pending exits a director can enter on `matchUp`: each status, each propagation flag, each extra the call can carry */
function pendingExitCalls(matchUp: any) {
  const winningSide = 3 - presentSide(matchUp);
  const calls: { params: any; scored: boolean }[] = [];
  for (const matchUpStatus of [WALKOVER, DEFAULTED])
    for (const propagateExitStatus of [true, false, undefined]) {
      const base = { matchUpId: matchUp.matchUpId, propagateExitStatus, drawId };
      const outcome = { matchUpStatus, winningSide };
      calls.push(
        { params: { ...base, outcome }, scored: false },
        { params: { ...base, outcome, matchUpFormat: 'SET1-S:4/TB7' }, scored: false },
        {
          params: { ...base, outcome: { ...outcome, score: { scoreStringSide1: '', scoreStringSide2: '' } } },
          scored: false,
        },
      );
      if (matchUpStatus === DEFAULTED) {
        const scored = mocksEngine.generateOutcomeFromScoreString({
          scoreString: '6-1 2-0',
          matchUpStatus,
          winningSide,
        });
        calls.push({ params: { ...base, outcome: scored.outcome }, scored: true });
      }
    }
  return calls;
}

const DRAWS: [string, number][] = [
  [SINGLE_ELIMINATION, 16],
  [SINGLE_ELIMINATION, 12],
  [FIRST_MATCH_LOSER_CONSOLATION, 16],
  [FIRST_MATCH_LOSER_CONSOLATION, 12],
  [DOUBLE_ELIMINATION, 12],
  [FEED_IN_CHAMPIONSHIP, 16],
  [CURTIS_CONSOLATION, 12],
  [COMPASS, 16],
  [OLYMPIC, 12],
  [FEED_IN, 12],
];

// The double elimination walk is the slowest draw: ~6 s locally, 24-33 s under CI coverage instrumentation,
// which crossed the 30 s default. Its budget is sized to the coverage run.
const PER_DRAW_TIMEOUT = 180_000; // also the second-implementation budget in vitest.config.mts

const counts = { planned: 0, scored: 0, fed: 0 };
const saved = savedExpectations('plannedPendingExit');

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the ordered notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

function replay(initial: ReturnType<typeof storedRecord>, results: Submission[]) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(initial)).success).toBe(true);
  for (const [i, params] of results.entries()) {
    setClock(i === 0 ? '2026-10-25T00:00:00.000Z' : '2026-10-25T00:01:00.000Z');
    expect(tournamentEngine.setMatchUpStatus(structuredClone(params)).success).toBe(true);
  }
  return structuredClone(storedRecord());
}

function compareAward({
  expected,
  own,
  params,
  prepared,
  matchUp,
  standing,
  detail,
}: {
  expected: NonNullable<ReturnType<typeof saved.expectation>>;
  own: ReturnType<typeof play>;
  params: ReturnType<typeof pendingExitCalls>[number]['params'];
  prepared: ReturnType<typeof storedRecord> | undefined;
  matchUp: ReturnType<typeof all>[number];
  standing: ReturnType<typeof storedRecord>;
  detail: string;
}) {
  // Prove the saved answer was exactly the assigned-participants refusal.
  // The same exit for the occupied side still gives that answer.
  const opposite = structuredClone(params);
  opposite.outcome.winningSide = presentSide(matchUp);
  const refused = play(prepared, opposite, false);
  expect(refused.result.error, detail).toEqual(INVALID_MATCHUP_STATUS);
  expect(saved.differing(expected, observed(refused)), detail).toEqual([]);
  const seat = matchUp.sides?.find((s) => !s.participantId);
  expect(seat?.drawPosition, detail).toBeDefined();
  expect(
    all().some((m) => m.loserMatchUpId === matchUp.matchUpId && !m.winningSide),
    detail,
  ).toBe(true);
  const fresh = play(standing, params, false);
  expect(own, detail).toStrictEqual(fresh);
  expect(
    own.notices.some((n) => n.startsWith(MODIFY_MATCHUP + ' ') && n.includes(matchUp.matchUpId)),
    detail,
  ).toBe(true);
  const pending = tournamentEngine.findMatchUp({ matchUpId: matchUp.matchUpId, drawId }).matchUp;
  expect(pending?.matchUpStatus, detail).toBe(params.outcome.matchUpStatus);
  expect(pending?.winningSide, detail).toBeUndefined();
  expect(pending?.sideExitProvenance, detail).toBeDefined();
}

describe('a pending exit is planned with its submitted default score', () => {
  it.each(DRAWS)('%s with %s participants', { timeout: PER_DRAW_TIMEOUT }, (drawType, participantsCount) => {
    let planned = 0;
    let scored = 0;
    let turned = 0;
    for (const seed of SEEDS) {
      setClock('2026-10-25T00:00:00.000Z');
      setSubscriptions({ subscriptions: {} });
      const drawSize = drawType === FEED_IN ? 12 : 16;
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType, drawSize, participantsCount, drawId }],
        nonRandom: seed,
        setState: true,
      });
      const initial = structuredClone(storedRecord());
      const results: Submission[] = [];
      let state = seed;
      const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let taken = 0; taken < STEPS && step(next, results); taken++) {
        let standing: ReturnType<typeof storedRecord> | undefined;
        const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
        let index = 0;
        for (const matchUp of all().filter(lone))
          for (const call of pendingExitCalls(matchUp)) {
            const detail = JSON.stringify({ seed, taken, call });
            const label = `${drawType} ${participantsCount} s${seed} t${taken} c${index++}`;
            // the reference run, played only when the expectations are saved: the planner withheld, so a call that
            // succeeds is read off the old writer's run on a copy of the record
            const expected = saved.expectation(label, () => {
              const read = play(prepared, call.params, true);
              if (read.result.success) expect(read.recordings, detail).toEqual(1);
              const { outcome } = call.params;
              if (read.result.success && outcome.matchUpStatus === DEFAULTED && outcome.score && !call.scored) {
                // No points were submitted. Use the same call without the two empty strings.
                expect(outcome.score, detail).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
                const unscored = structuredClone(call.params);
                delete unscored.outcome.score;
                const without = play(prepared, unscored, true);
                expect(without.recordings, detail).toBe(1);
                expect(without.result.success, detail).toBe(true);
                return { observed: observed(without), facts: {} };
              }
              if (read.result.success && call.scored && !call.params.propagateExitStatus) {
                // The old local path discards the sets. Use the scored reference for the same seat and
                // check the graph with the local success in place of the direction result.
                const directed = play(prepared, { ...call.params, propagateExitStatus: true }, true);
                expect(directed.recordings, detail).toEqual(1);
                expect(directed.result.success, detail).toBe(true);
                const result = { success: true };
                return {
                  observed: observed({ ...directed, arrayStack: read.arrayStack, graph: storedGraph(result), result }),
                  facts: {},
                };
              }
              return { observed: observed(read), facts: {} };
            });
            expect(expected, detail).toBeDefined();
            const own = play(prepared, call.params, false);
            const differences = saved.differing(expected!, observed(own));
            if (own.result.success && differences.length) {
              standing ??= replay(initial, results);
              compareAward({ expected: expected!, own, params: call.params, prepared, matchUp, standing, detail });
              turned++;
            } else expect(differences, detail).toEqual([]);
            expect(own.recordings, detail).toEqual(0);
            if (!own.result.success) {
              expect(storedRecord(), detail).toStrictEqual(prepared);
              continue;
            }
            planned += 1;
            if (call.scored) {
              const stored = tournamentEngine.findMatchUp({ matchUpId: matchUp.matchUpId, drawId }).matchUp;
              expect(stored.matchUpStatus, detail).toBe(DEFAULTED);
              expect(stored.winningSide, detail).toBeUndefined();
              expect(stored.score, detail).toStrictEqual(call.params.outcome.score);
              scored += 1;
            }
          }
        expect(tournamentEngine.setState(prepared).success).toEqual(true);
      }
    }
    expect(scored).toBeGreaterThan(0);
    expect(planned).toBeGreaterThan(scored);
    counts.fed += turned;
    counts.planned += planned;
    counts.scored += scored;
  });

  // The winner resolver holds this award even when the pending-exit planner is withheld.
  it.each([
    [WALKOVER, true],
    [WALKOVER, false],
    [DEFAULTED, true],
    [DEFAULTED, undefined],
  ])('a %s awarded to a seat held for a qualifier (propagateExitStatus: %s) is planned', (matchUpStatus, flag) => {
    setClock('2026-10-25T00:00:00.000Z');
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          qualifyingProfiles: [
            { structureProfiles: [{ stageSequence: 1, drawSize: 8, qualifyingPositions: 2 }], roundTarget: 1 },
          ],
          participantsCount: 14,
          drawSize: 16,
          drawId,
        },
      ],
      nonRandom: 400101,
      setState: true,
    });
    const target = all().find((matchUp: any) => lone(matchUp) && matchUp.sides.some((side: any) => side.qualifier));
    expect(target).toBeDefined();
    const winningSide = target.sides.find((side: any) => side.qualifier).sideNumber;
    const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    const params = {
      outcome: { matchUpStatus, winningSide },
      matchUpId: target.matchUpId,
      propagateExitStatus: flag,
      drawId,
    };
    const read = play(prepared, params, true);
    const own = play(prepared, params, false);
    expect(own.result).toEqual({ success: true, ...(own.result.context ? { context: own.result.context } : {}) });
    expect(own.result).toEqual(read.result);
    expect(own.record === read.record).toEqual(true);
    expect(own.notices).toStrictEqual(read.notices);
    expect(own.graph).toStrictEqual(read.graph);
    expect([read.recordings, own.recordings]).toEqual([0, 0]);
    const stored = tournamentEngine.findMatchUp({ matchUpId: target.matchUpId, drawId }).matchUp;
    expect(stored.winningSide).toEqual(winningSide);
    expect(stored.matchUpStatus).toBe(matchUpStatus);
    expect(stored).not.toHaveProperty('score');
    const next = all().find((m: any) => m.matchUpId === target.winnerMatchUpId);
    expect(next.sides.some((side: any) => !!side.participantId)).toBe(false);
  });

  afterAll(() => saved.close());

  it('reaches pending exits in every draw', () => {
    expect(counts.planned).toBeGreaterThan(1000);
    expect(counts.scored).toBeGreaterThan(100);
    if (STEPS === 7 && SEEDS.length === 1 && SEEDS[0] === 11) {
      // Each of 76 newly reached seats takes both exits in all 21 forms,
      // including a scored default under each propagation setting.
      expect(counts.fed).toEqual(76 * 21);
      expect(counts.scored).toEqual(411 + 76 * 3);
    }
  });
});
