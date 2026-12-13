import { sortedJson, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { COMPLETED, DEFAULTED, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  SINGLE_ELIMINATION,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A swap (`allowChangePropagation` with the other side winning) is planned where the path the old winner took holds an
 * exit or an exit's receipt (`swapReason`).
 *
 * Every swap met along a seeded walk is played twice from one prepared record: planned, and with the planner withheld
 * on such a path, so the call is read off the old writer's run on a copy of the record. Both leave the same stored
 * record, the same return and the same notices on every topic, whatever order an object's keys were written in or a
 * topic's batch was announced in. The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0, overExit: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/directionReasons', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    swapReason: (view: any, write: any) => {
      const reason = actual.swapReason(view, write);
      if (reason || !view.targets.swap?.pathCarriesExit) return reason;
      planner.overExit += 1;
      return planner.withheld ? 'cascade' : reason;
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

const drawId = 'swap-over-exit';
const SEEDS = (process.env.SWAP_OVER_EXIT_SEEDS ?? '11,12').split(',').map(Number);
const STEPS = Number(process.env.SWAP_OVER_EXIT_STEPS ?? 9);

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
  planner.overExit = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    record: sortedJson(tournamentEngine.getTournament().tournamentRecord),
    graph: storedGraph(result),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    overExit: planner.overExit,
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
  const base = { matchUpId: matchUp.matchUpId, allowChangePropagation: true, drawId };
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

const DRAWS: [string, number][] = [
  [SINGLE_ELIMINATION, 16],
  [SINGLE_ELIMINATION, 12],
  [FIRST_MATCH_LOSER_CONSOLATION, 16],
  [DOUBLE_ELIMINATION, 12],
  [FEED_IN_CHAMPIONSHIP, 16],
  [COMPASS, 16],
];

const PER_DRAW_TIMEOUT = 180_000;

const counts = { planned: 0, recorded: 0 };

describe('a swap over a path holding an exit is planned as the old writer writes it', () => {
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
        for (const matchUp of all().filter(decided))
          for (const params of swapCalls(matchUp)) {
            const context = `${drawType} ${participantsCount} seed ${seed} step ${taken}: ${JSON.stringify(params.outcome)}`;
            const read = play(prepared, params, true);
            // only a swap the wall used to stop is compared: the withheld run is the one that reaches it
            if (!read.overExit) continue;
            const own = play(prepared, params, false);
            expect(read.recordings, context).toEqual(1);
            expect(own.result, context).toEqual(read.result);
            expect(own.arrayStack, context).toEqual(read.arrayStack);
            expect(own.record === read.record, context).toEqual(true);
            expect(own.notices, context).toEqual(read.notices);
            expect(own.graph, context).toStrictEqual(read.graph);
            if (own.recordings) counts.recorded += 1;
            else counts.planned += 1;
          }
        expect(tournamentEngine.setState(prepared).success).toEqual(true);
      }
    }
  });

  afterAll(() => {
    // CONTROL: the walk meets such swaps, and they are planned
    if (!process.env.SWAP_OVER_EXIT_SEEDS) expect(counts.planned).toBeGreaterThan(200);
  });
});
