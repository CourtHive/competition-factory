import { withoutWinnerArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { objectGraph, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { assertDirectAward } from '@Tests/testHarness/outcome/compareCrossing';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A loser fed across a link onto the seat opposite a participant who carried a WALKOVER or DEFAULTED there before
 * anybody stood beside them: the exit waits with no winner until the arrival takes it and their position goes on
 * (`producedLoserArrival`'s waiting case).
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedWaitingLoserArrival.json`): the same stored record, the same return and the same notices on every
 * topic, compared as object graphs. The expectation was taken from the same call with the planner withheld, so read
 * off the old writer's run on a copy of the record; that reference run is played when the expectations are saved
 * (`OUTCOME_SAVE_EXPECTATIONS=1`), and otherwise only for a call whose stored record is not the saved one, which is
 * then checked on its own as a direct award. The planned call makes no recording.
 *
 * A COMPASS receiver also sends its own loser across a link.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    // withheld only where somebody stands opposite the arriving loser: the award this file is about
    producedLoserArrival: (...args: any[]) =>
      planner.withheld && args[0]?.targets?.loserTargetSeat?.opponentHeld
        ? undefined
        : actual.producedLoserArrival(...args),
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

const drawId = 'waiting-loser-arrival';
const counts = { planned: 0, relayed: 0 };
const saved = savedExpectations<{ recordings?: number }>('plannedWaitingLoserArrival');

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, unknown, string][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => notices.push([topic, objectGraph(payloads), JSON.stringify(payloads)]),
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

const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const retired = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 2-1', matchUpStatus: RETIRED, winningSide }).outcome;
const RESULTS: [string, (winningSide: number) => any][] = [
  ['a scored result', scored],
  ['a WALKOVER', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide })],
  ['a DEFAULTED', (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide })],
  ['a RETIRED', retired],
];

// two first-round matchUps of the main structure whose losers meet in one matchUp across the link
const feeders = () => {
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const firsts = matchUps
    .filter((matchUp: any) => matchUp.stage === 'MAIN' && matchUp.roundNumber === 1 && matchUp.loserMatchUpId)
    .sort((a: any, b: any) => a.roundPosition - b.roundPosition);
  const pair = firsts.filter((matchUp: any) => matchUp.loserMatchUpId === firsts[0].loserMatchUpId).slice(0, 2);
  return { pair, nextId: pair[0]?.loserMatchUpId };
};

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

/**
 * A planned call whose stored record is not the saved one: the reference run is played after all, and the planned call
 * is checked against it as a direct award. A record that is the reference's own leaves the saved expectation unmet.
 */
function compareDirectAward(prepared: any, params: any, context: string, differing: string[]) {
  const read = withoutWinnerArrivals(() => play(prepared, params, true));
  const previous = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const own = play(prepared, params, false);
  expect(own.record === read.record ? differing : [], context).toEqual([]);
  expect(own.result, context).toEqual(read.result);
  expect(own.arrayStack, context).toEqual(read.arrayStack);
  expect(read.recordings, context).toBe(1);
  assertDirectAward(prepared, previous, own, context);
}

function compareCall(prepared: any, params: any, context: string, label: string) {
  // the reference run, played only when the expectations are saved: the planner withheld, so the call is read off the
  // old writer's run on a copy of the record
  const expected = saved.expectation(label, () => {
    const read = withoutWinnerArrivals(() => play(prepared, params, true));
    return { observed: observed(read), facts: read.recordings ? { recordings: read.recordings } : {} };
  });
  expect(expected, context).toBeDefined();
  const own = play(prepared, params, false);
  const differing = saved.differing(expected!, observed(own));
  if (differing.includes('record')) compareDirectAward(prepared, params, context, differing);
  else expect(differing, context).toEqual([]);
  if (!expected!.facts.recordings) return;
  if (own.recordings) counts.relayed += 1;
  else counts.planned += 1;
}

function compare(drawType: string, drawSize: number) {
  for (const exit of [WALKOVER, DEFAULTED])
    for (const first of [0, 1]) {
      setClock('2026-10-25T00:00:00.000Z');
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType, drawSize, drawId }],
        nonRandom: 400102,
        setState: true,
      });
      const { pair, nextId } = feeders();
      expect(pair.length).toEqual(2);
      // the first loser carries their exit across the link, where it waits for the other feeder's loser
      const reached = tournamentEngine.setMatchUpStatus({
        matchUpId: pair[first].matchUpId,
        outcome: { matchUpStatus: exit, winningSide: 1 },
        propagateExitStatus: true,
        drawId,
      });
      expect(reached.success).toEqual(true);
      const landed = tournamentEngine
        .allDrawMatchUps({ drawId, inContext: true })
        .matchUps.find((matchUp: any) => matchUp.matchUpId === nextId);
      expect(landed.sides.filter((side: any) => side.participantId).length).toEqual(1);
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      for (const [at, [label, outcome]] of RESULTS.entries())
        for (const propagateExitStatus of [undefined, true])
          for (const winningSide of [1, 2]) {
            const params = {
              matchUpId: pair[1 - first].matchUpId,
              outcome: outcome(winningSide),
              propagateExitStatus,
              drawId,
            };
            const context = `${drawType} ${exit}, first ${first}, then ${label} won by side ${winningSide}, propagateExitStatus ${propagateExitStatus}`;
            const carried = propagateExitStatus ? ' carried' : '';
            compareCall(
              prepared,
              params,
              context,
              `${drawType} ${drawSize} ${exit} first ${first} result ${at} side ${winningSide}${carried}`,
            );
          }
    }
}

it.each([
  [FIRST_ROUND_LOSER_CONSOLATION, 8],
  [FIRST_ROUND_LOSER_CONSOLATION, 16],
  [FEED_IN_CHAMPIONSHIP, 16],
])(
  '%s of %s: the waiting exit awarded to the arriving loser is planned as the recorded call writes it',
  (drawType, drawSize) => {
    const before = counts.planned;
    compare(drawType, drawSize);
    expect(counts.planned - before).toBeGreaterThanOrEqual(32);
  },
);

afterAll(() => saved.close());

it('COMPASS plans the waiting award and the consolation loser link', () => {
  const before = { ...counts };
  compare(COMPASS, 16);
  expect(counts.planned - before.planned).toEqual(48);
  expect(counts.relayed).toEqual(before.relayed);
});
