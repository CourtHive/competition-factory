import { objectGraph, sortedJson, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  SINGLE_ELIMINATION,
  OLYMPIC,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A position awarded a double exit's pending exit goes on into the next matchUp of the structure. Where that matchUp
 * holds another double exit's pending exit and nobody stands in it, the old writer's nested assignment awards that
 * exit too and sends the position on again (`onwardAward`). The winner's arrival and the loser's across their link both
 * chain this way.
 *
 * Each call is played twice from one prepared record: planned, and with the chained award withheld, so the call is
 * read off the old writer's run on a copy of the record. Both leave the same stored record, whatever order its keys
 * were written in, the same return and the same notices on every topic, compared as object graphs; where the call's own
 * loser carries an exit across a link the notices are compared by value within each topic's batch. The planned call
 * makes no recording.
 *
 * The control stays with the old writer: COMPASS, where the matchUp the position goes on into sends its own loser
 * across a link.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  // withheld: an award whose position goes on into a second award is not offered
  const unchained = (award: any) => (planner.withheld && award?.onward?.award ? undefined : award);
  return {
    ...actual,
    producedLoserArrival: (...args: any[]) => unchained(actual.producedLoserArrival(...args)),
    pendingProducedArrival: (...args: any[]) => unchained(actual.pendingProducedArrival(...args)),
    // the admission asks the winner's award inside the module: asked here of the same withheld award
    awardedArrival: (view: any, write: any, carries: boolean) =>
      !!unchained(actual.pendingProducedArrival(view, write, !carries)) ||
      (!carries && !!actual.waitingExitArrival(view, write)),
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

const drawId = 'chained-award';
const counts = { planned: 0, relayed: 0 };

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
    record: sortedJson(tournamentEngine.getTournament().tournamentRecord),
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

const firstRound = () => {
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const first = matchUps.find((matchUp: any) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1);
  return matchUps
    .filter((matchUp: any) => matchUp.structureId === first?.structureId && matchUp.roundNumber === 1)
    .sort((a: any, b: any) => a.roundPosition - b.roundPosition);
};

// an exit the call's own loser carries across a link announces the same notices, each topic's batch in another order
const byTopicAndValue = (notices: [string, unknown, string][]) =>
  notices.map(([topic, , json]) => [topic, (JSON.parse(json) as unknown[]).map((item) => sortedJson(item)).sort()]);

function compareCall(prepared: any, params: any, context: string, relayed: boolean) {
  const read = play(prepared, params, true);
  const own = play(prepared, params, false);
  expect(own.result, context).toEqual(read.result);
  expect(own.arrayStack, context).toEqual(read.arrayStack);
  expect(own.record === read.record, context).toEqual(true);
  const carried = !!params.propagateExitStatus && [WALKOVER, DEFAULTED].includes(params.outcome.matchUpStatus);
  if (carried) expect(byTopicAndValue(own.notices), context).toEqual(byTopicAndValue(read.notices));
  else expect(own.notices, context).toStrictEqual(read.notices);
  expect(own.graph, context).toStrictEqual(read.graph);
  // CONTROL: the call is still read off the old writer's run
  if (relayed) expect(own.recordings, context).toEqual(1);
  if (!read.recordings) return;
  if (own.recordings) counts.relayed += 1;
  else counts.planned += 1;
}

function compare(drawType: string, drawSize: number, relayed: boolean) {
  for (const doubleExit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT])
    for (const exited of [0, 1]) {
      setClock('2026-10-25T00:00:00.000Z');
      mocksEngine.generateTournamentRecord({
        policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
        drawProfiles: [{ drawType, drawSize, drawId }],
        nonRandom: 400101,
        setState: true,
      });
      const pair = firstRound();
      const entered = tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: doubleExit },
        matchUpId: pair[exited].matchUpId,
        propagateExitStatus: true,
        drawId,
      });
      expect(entered.success).toEqual(true);
      // the neighbouring pair both exit: the double exit they make a round on leaves its produced exit pending where
      // the first award's position goes on to, in the main structure and in the one its losers feed
      for (const neighbour of [2, 3]) {
        const result = tournamentEngine.setMatchUpStatus({
          outcome: { matchUpStatus: doubleExit },
          matchUpId: pair[neighbour].matchUpId,
          propagateExitStatus: true,
          drawId,
        });
        expect(result.success).toEqual(true);
      }
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      for (const [label, outcome] of RESULTS)
        for (const propagateExitStatus of [undefined, true])
          for (const winningSide of [1, 2]) {
            const params = {
              matchUpId: pair[1 - exited].matchUpId,
              outcome: outcome(winningSide),
              propagateExitStatus,
              drawId,
            };
            const context = `${doubleExit}, then ${label} won by side ${winningSide}, propagateExitStatus ${propagateExitStatus}`;
            compareCall(prepared, params, context, relayed);
          }
    }
}

it.each([
  [SINGLE_ELIMINATION, 16, 48],
  [SINGLE_ELIMINATION, 32, 48],
  [FIRST_ROUND_LOSER_CONSOLATION, 16, 48],
  [FIRST_ROUND_LOSER_CONSOLATION, 32, 48],
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 16, 48],
  [OLYMPIC, 16, 48],
])('%s of %s: the chained award is planned as the recorded call writes it', (drawType, drawSize, least) => {
  const before = counts.planned;
  compare(drawType, drawSize, false);
  expect(counts.planned - before).toBeGreaterThanOrEqual(least);
});

it('COMPASS, whose next matchUp sends its loser across a link, is not planned', () => {
  const before = { ...counts };
  compare(COMPASS, 16, true);
  expect(counts.planned).toEqual(before.planned);
  expect(counts.relayed - before.relayed).toEqual(64);
});
