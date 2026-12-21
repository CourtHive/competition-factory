import { objectGraph, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import { COMPASS, OLYMPIC } from '@Constants/drawDefinitionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A loser fed across a link to a matchUp where a carried WALKOVER or DEFAULTED waits is awarded it, and the exit's own
 * loser then crosses the next link, carrying the exit on (`forwardCrossingOps`). The old writer reserves that seat with
 * a BYE as the award is made, which advances the position opposite and reaches the seat the landing's own loser link
 * feeds, and its forward settle takes each back out before placing the loser.
 *
 * Each call is played twice from one prepared record: planned, and with the planner withheld, so the call is read off
 * the old writer's run on a copy of the record. Both leave the same stored record, the same return and the same
 * notices on every topic, compared as object graphs. The planned call makes no recording.
 *
 * Control: a draw of 32, where the further seat's matchUp links on again, stays with the old writer.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0, folds: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/carriedExit', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    forwardCrossingOps: (...args: any[]) => (planner.withheld ? undefined : actual.forwardCrossingOps(...args)),
  };
});

// A native arrival checks for outstanding settlement before returning its program.
// Finishing order must leave that fold reusable when there are no line updates.
vi.mock('@Mutate/matchUps/outcome/overlay', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/overlay')>();
  const createWorkingView: typeof actual.createWorkingView = (args) => {
    planner.folds += 1;
    return actual.createWorkingView(args);
  };
  return { ...actual, createWorkingView };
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

const drawId = 'forward-loser';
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
  planner.folds = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    record: JSON.stringify(tournamentEngine.getTournament().tournamentRecord),
    graph: storedGraph(result),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    folds: planner.folds,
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

const firstRound = () =>
  (tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [])
    .filter((matchUp: any) => matchUp.stageSequence === 1 && matchUp.roundNumber === 1)
    .sort((a: any, b: any) => a.roundPosition - b.roundPosition)
    .slice(0, 2);

function compare(drawType: string, drawSize: number) {
  const counts = { planned: 0, relayed: 0 };
  for (const exit of [WALKOVER, DEFAULTED])
    for (const first of [0, 1]) {
      setClock('2026-10-25T00:00:00.000Z');
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType, drawSize, drawId }],
        nonRandom: 400102,
        setState: true,
      });
      const pair = firstRound();
      // the exit's loser carries it across the link, where it waits for the other feeder's loser
      const entered = tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: exit, winningSide: 2 },
        matchUpId: pair[first].matchUpId,
        propagateExitStatus: true,
        drawId,
      });
      expect(entered.success).toEqual(true);
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      for (const [label, outcome] of RESULTS)
        for (const propagateExitStatus of [undefined, true])
          for (const winningSide of [1, 2]) {
            const params = {
              matchUpId: pair[1 - first].matchUpId,
              outcome: outcome(winningSide),
              propagateExitStatus,
              drawId,
            };
            const context = `${exit}, then ${label} won by side ${winningSide}, propagateExitStatus ${propagateExitStatus}`;
            const read = play(prepared, params, true);
            const own = play(prepared, params, false);
            expect(own.result, context).toEqual(read.result);
            expect(own.arrayStack, context).toEqual(read.arrayStack);
            expect(own.record === read.record, context).toEqual(true);
            expect(own.notices, context).toStrictEqual(read.notices);
            expect(own.graph, context).toStrictEqual(read.graph);
            if (!read.recordings) continue;
            if (own.recordings) counts.relayed += 1;
            else {
              expect(own.folds, context).toEqual(1);
              counts.planned += 1;
            }
          }
    }
  return counts;
}

it.each([
  [COMPASS, 16],
  [OLYMPIC, 16],
])("%s of %s: the awarded exit's loser sent across the next link is planned", (drawType, drawSize) => {
  const counts = compare(drawType, drawSize);
  expect(counts.planned).toBeGreaterThanOrEqual(16);
});

it('COMPASS of 32, where the further seat links on again, is not planned', () => {
  const counts = compare(COMPASS, 32);
  expect(counts.planned).toEqual(0);
  expect(counts.relayed).toBeGreaterThan(40);
});
