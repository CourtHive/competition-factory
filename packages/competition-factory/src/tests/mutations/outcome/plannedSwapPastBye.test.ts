import { sortedJson, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { BYE, COMPLETED, DEFAULTED, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import {
  FIRST_ROUND_LOSER_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  OLYMPIC,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A swap (`allowChangePropagation` with the other side winning) under `propagateExitStatus` is planned where the old
 * loser passed a BYE beside their seat into a clean matchUp. The new loser takes their place there; an exit the swap
 * enters is carried past the BYE and lands where a fresh carry does, and a played result or a retirement that is not
 * propagated carries nothing (`planSwap`, `relabelledExit`).
 *
 * Every swap on the shape met along a seeded walk is played planned from a prepared record and compared with a saved
 * expectation (`saved/plannedSwapPastBye.json`): the same stored record, the same return and the same notices on every
 * topic, whatever order an object's keys were written in or a topic's batch was announced in. The expectation was
 * taken from the same call with the planner withheld on that shape, so read off the old writer's run on a copy of the
 * record; that reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`), with the
 * default seeds and steps. The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0, pastBye: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/directionReasons', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    relabelledExit: (args: any) => {
      const planned = actual.relabelledExit(args);
      const { targets } = args.view;
      if (planned !== true || args.route !== 'swap' || !args.request.flags.propagateExitStatus) return planned;
      if (targets.loserMatchUpStatus !== BYE || !targets.loserTargetSeat?.opponentBye) return planned;
      planner.pastBye += 1;
      return planner.withheld ? false : planned;
    },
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

const drawId = 'swap-past-bye';
const SEEDS = (process.env.SWAP_PAST_BYE_SEEDS ?? '11,12').split(',').map(Number);
const STEPS = Number(process.env.SWAP_PAST_BYE_STEPS ?? 9);

const all = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const occupants = (matchUp: any) => matchUp.sides?.filter((side: any) => side.participantId).length;
const ready = (matchUp: any) =>
  matchUp.matchUpStatus === 'TO_BE_PLAYED' && !matchUp.winningSide && occupants(matchUp) === 2;
const decided = (matchUp: any) =>
  matchUp.winningSide &&
  occupants(matchUp) === 2 &&
  [COMPLETED, RETIRED, WALKOVER, DEFAULTED].includes(matchUp.matchUpStatus);

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, string[]][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => notices.push([topic, payloads.map((payload) => sortedJson(payload)).sort()]),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  planner.pastBye = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    record: sortedJson(tournamentEngine.getTournament().tournamentRecord),
    graph: storedGraph(result),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    pastBye: planner.pastBye,
    notices,
    result,
  };
}

/** one step of the walk: a result, an exit or a double exit, by the seeded roll */
function step(next: () => number) {
  const playable = all().filter(ready);
  if (!playable.length) return false;
  const matchUpId = playable[Math.floor(next() * playable.length)].matchUpId;
  const winningSide = 1 + Math.floor(next() * 2);
  const roll = next();
  let params: any;
  if (roll < 0.1) params = { outcome: { matchUpStatus: DOUBLE_WALKOVER } };
  else if (roll < 0.45) {
    const matchUpStatus = next() < 0.5 ? WALKOVER : DEFAULTED;
    params = { outcome: { matchUpStatus, winningSide }, propagateExitStatus: next() < 0.5 };
  } else params = { outcome: { winningSide } };
  tournamentEngine.setMatchUpStatus({ ...params, matchUpId, drawId });
  return true;
}

/** the swaps a director can enter on a decided `matchUp`: the other side winning, bare and with each directed status */
function swapCalls(matchUp: any) {
  const winningSide = 3 - matchUp.winningSide;
  const base = { matchUpId: matchUp.matchUpId, allowChangePropagation: true, propagateExitStatus: true, drawId };
  const retired = mocksEngine.generateOutcomeFromScoreString({
    matchUpStatus: RETIRED,
    scoreString: '6-1 2-0',
    winningSide,
  });
  return [
    { ...base, outcome: { winningSide } },
    { ...base, outcome: { matchUpStatus: WALKOVER, winningSide } },
    { ...base, outcome: { matchUpStatus: DEFAULTED, winningSide } },
    { ...base, outcome: retired.outcome },
  ];
}

// fewer participants than places: the consolation structures hold the BYEs a loser passes
const DRAWS: [string, number][] = [
  [FIRST_MATCH_LOSER_CONSOLATION, 12],
  [FIRST_ROUND_LOSER_CONSOLATION, 12],
  [FEED_IN_CHAMPIONSHIP_TO_SF, 12],
  [FEED_IN_CHAMPIONSHIP, 12],
  [CURTIS_CONSOLATION, 12],
  [DOUBLE_ELIMINATION, 12],
  [OLYMPIC, 12],
  [COMPASS, 12],
];

const PER_DRAW_TIMEOUT = 180_000;

const counts = { planned: 0, recorded: 0 };
const saved = savedExpectations('plannedSwapPastBye');

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

describe('a swap whose loser passed a BYE is planned as the old writer writes it', () => {
  it.each(DRAWS)('%s with %s participants', { timeout: PER_DRAW_TIMEOUT }, (drawType, participantsCount) => {
    for (const seed of SEEDS) {
      setClock('2026-10-25T00:00:00.000Z');
      setSubscriptions({ subscriptions: {} });
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType, drawSize: 16, participantsCount, drawId }],
        nonRandom: seed,
        setState: true,
      });
      let state = seed;
      const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let taken = 0; taken < STEPS && step(next); taken++) {
        const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
        const swapped = all().filter(decided);
        for (const [at, matchUp] of swapped.entries())
          for (const [call, params] of swapCalls(matchUp).entries()) {
            const context = `${drawType} ${participantsCount} seed ${seed} step ${taken}: ${JSON.stringify(params.outcome)}`;
            // the reference run is played only when the expectations are saved: the planner withheld on the shape, so
            // the call is read off the old writer. Only a swap on the shape has an expectation: the withheld run is
            // the one that reaches it
            const label = `${drawType} ${participantsCount} s${seed} t${taken} m${at} c${call}`;
            const expected = saved.expectation(label, () => {
              const read = play(prepared, params, true);
              if (!read.pastBye) return undefined;
              expect(read.recordings, context).toEqual(1);
              return { observed: observed(read), facts: {} };
            });
            if (!expected) continue;
            const own = play(prepared, params, false);
            expect(saved.differing(expected, observed(own)), context).toEqual([]);
            if (own.recordings) counts.recorded += 1;
            else counts.planned += 1;
          }
        // a swap played leaves the clock a minute on, and the walk's next step is written under it: the clock is put
        // there whether or not a swap here was on the shape, so the walk does not turn on which runs were played
        if (swapped.length) setClock('2026-10-25T00:01:00.000Z');
        expect(tournamentEngine.setState(prepared).success).toEqual(true);
      }
    }
  });

  afterAll(() => {
    saved.close();
    // CONTROL: the walk meets such swaps, and they are planned
    if (!process.env.SWAP_PAST_BYE_SEEDS) expect(counts.planned).toBeGreaterThan(200);
  });
});
