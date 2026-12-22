import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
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
 * Every such call met along a seeded walk is played planned from a prepared record and compared with a saved
 * expectation (`saved/plannedPendingExit.json`): the same stored record, the same return with its stored-object graph
 * and the same ordered notices. The expectation was taken from the same call with the planner withheld, so read off
 * the old writer's run on a copy of the record; that reference run is played only when the expectations are saved
 * (`OUTCOME_SAVE_EXPECTATIONS=1`). The planned call makes no recording.
 *
 * An exit entered with a score stays read off the old writer, which keeps or drops the score by the path the call takes.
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

/** one step of the walk: a result, a scored result, a clear, a double exit or a pending exit, by the seeded roll */
function step(next: () => number) {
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
  tournamentEngine.setMatchUpStatus({ ...params, drawId });
  return true;
}

/** the pending exits a director can enter on `matchUp`: each status, each propagation flag, each extra the call can carry */
function pendingExitCalls(matchUp: any) {
  const winningSide = 3 - presentSide(matchUp);
  const calls: { params: any; planned: boolean }[] = [];
  for (const matchUpStatus of [WALKOVER, DEFAULTED])
    for (const propagateExitStatus of [true, false, undefined]) {
      const base = { matchUpId: matchUp.matchUpId, propagateExitStatus, drawId };
      const outcome = { matchUpStatus, winningSide };
      calls.push(
        { params: { ...base, outcome }, planned: true },
        { params: { ...base, outcome, matchUpFormat: 'SET1-S:4/TB7' }, planned: true },
        {
          params: { ...base, outcome: { ...outcome, score: { scoreStringSide1: '', scoreStringSide2: '' } } },
          planned: true,
        },
      );
      if (matchUpStatus === DEFAULTED) {
        const scored = mocksEngine.generateOutcomeFromScoreString({
          scoreString: '6-1 2-0',
          matchUpStatus,
          winningSide,
        });
        calls.push({ params: { ...base, outcome: scored.outcome }, planned: false });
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

const counts = { planned: 0, recorded: 0 };
const saved = savedExpectations('plannedPendingExit');

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the ordered notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

describe('a pending exit is planned as the old writer writes it', () => {
  it.each(DRAWS)('%s with %s participants', { timeout: PER_DRAW_TIMEOUT }, (drawType, participantsCount) => {
    let planned = 0;
    let recorded = 0;
    for (const seed of SEEDS) {
      setClock('2026-10-25T00:00:00.000Z');
      setSubscriptions({ subscriptions: {} });
      const drawSize = drawType === FEED_IN ? 12 : 16;
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType, drawSize, participantsCount, drawId }],
        nonRandom: seed,
        setState: true,
      });
      let state = seed;
      const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let taken = 0; taken < STEPS && step(next); taken++) {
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
              return { observed: observed(read), facts: {} };
            });
            expect(expected, detail).toBeDefined();
            const own = play(prepared, call.params, false);
            expect(saved.differing(expected!, observed(own)), detail).toEqual([]);
            // a seat that is claimed and vacant refuses the exit, planned or not
            if (!own.result.success) continue;
            expect(own.recordings, detail).toEqual(call.planned ? 0 : 1);
            if (call.planned) planned += 1;
            else recorded += 1;
          }
        expect(tournamentEngine.setState(prepared).success).toEqual(true);
      }
    }
    // the walk reaches pending exits, and most of what it reaches is planned; the scored DEFAULTED is not
    expect(planned).toBeGreaterThan(recorded);
    counts.planned += planned;
    counts.recorded += recorded;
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
    expect(counts.recorded).toBeGreaterThan(100);
  });
});
