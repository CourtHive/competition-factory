import { MATRIX_CELLS, MATRIX_EXTENSION_CELLS, playMatrixCell } from '@Tests/testHarness/exitPropagation/matrixCells';
import { objectGraph, sortedJson, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { withoutDoubleExitArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  CURTIS_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  FEED_IN_CHAMPIONSHIP_TO_SF,
} from '@Constants/drawDefinitionConstants';

/**
 * A double exit places a BYE on the consolation seat its loser can never fill. Where an earlier double exit's produced
 * exit stood pending beside that seat, the BYE sends the exit's position on, and the old writer's settle pass sends the
 * exit on with it: the participant standing alone in the next matchUp is awarded it and goes on (`heldExitSentOps`).
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedHeldExitSent.json`): the same stored record, the same return and the same notices on every topic,
 * compared as object graphs. The order a matchUp's keys were written in is not compared. The expectation was taken
 * from the same call with the planner withheld, so read off the old writer's run on a copy of the record; that
 * reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`). The planned call
 * makes no recording.
 *
 * A DOUBLE_DEFAULT is planned the same way: its own produced exit takes its scored time after its origin, as the old
 * writer's last pass gives it.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/heldExitSentOn', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    heldExitSentOps: (...args: any[]) => (planner.withheld ? { ops: [] } : actual.heldExitSentOps(...args)),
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

const drawId = 'held-exit-sent';
const saved = savedExpectations('plannedHeldExitSent');

afterAll(() => saved.close());

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, unknown, string][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => notices.push([topic, objectGraph(payloads), sortedJson(payloads)]),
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

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

const POLICY_OFF = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
const CARRIED = { propagateExitStatus: true };

function target(structureName: string, roundNumber: number, roundPosition: number) {
  const matchUp = (tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find(
    (candidate: any) =>
      candidate.structureName === structureName &&
      candidate.roundNumber === roundNumber &&
      candidate.roundPosition === roundPosition,
  );
  return matchUp?.matchUpId;
}

/**
 * Eleven of sixteen: Main 1/7's double exit leaves a produced exit pending in Consolation 2/4, and a participant
 * stands alone in Consolation 3/2. Main 2/1's double exit then places the BYE beside that pending exit.
 */
function compare(doubleExit: string) {
  const counts = { planned: 0, relayed: 0 };
  for (const producer of [DOUBLE_WALKOVER, DOUBLE_DEFAULT])
    for (const paired of [WALKOVER, DEFAULTED])
      for (const upstream of [WALKOVER, DEFAULTED]) {
        setClock('2026-10-25T00:00:00.000Z');
        mocksEngine.generateTournamentRecord({
          drawProfiles: [{ drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 16, participantsCount: 11, drawId }],
          policyDefinitions: POLICY_OFF,
          nonRandom: 20473821,
          setState: true,
        });
        const setup: [string, number, number, Record<string, unknown>][] = [
          ['Main', 1, 5, { winningSide: 2 }],
          ['Main', 1, 7, { matchUpStatus: producer }],
          ['Main', 2, 2, { matchUpStatus: paired, winningSide: 2 }],
          ['Main', 1, 2, { matchUpStatus: upstream, winningSide: 1 }],
        ];
        for (const [structureName, roundNumber, roundPosition, outcome] of setup) {
          const matchUpId = target(structureName, roundNumber, roundPosition);
          expect(tournamentEngine.setMatchUpStatus({ ...CARRIED, matchUpId, outcome, drawId }).success).toEqual(true);
        }
        const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
        const params = { ...CARRIED, matchUpId: target('Main', 2, 1), outcome: { matchUpStatus: doubleExit }, drawId };
        const context = `${doubleExit} after ${producer}, ${paired}, ${upstream}`;
        // the reference run, played only when the expectations are saved: the planner withheld, so the call is read
        // off the old writer's run on a copy of the record
        const expected = saved.expectation(context, () => {
          const read = withoutDoubleExitArrivals(() => play(prepared, params, true));
          expect(read.recordings, context).toEqual(1);
          return { observed: observed(read), facts: {} };
        });
        expect(expected, context).toBeDefined();
        const own = play(prepared, params, false);
        expect(own.result.success, context).toEqual(true);
        expect(saved.differing(expected!, observed(own)), context).toEqual([]);
        if (own.recordings) counts.relayed += 1;
        else counts.planned += 1;
      }
  return counts;
}

it('a produced exit sent on beside the BYE a DOUBLE_WALKOVER places is planned', () => {
  expect(compare(DOUBLE_WALKOVER)).toEqual({ planned: 8, relayed: 0 });
});

it('a produced exit sent on beside the BYE a DOUBLE_DEFAULT places is planned', () => {
  expect(compare(DOUBLE_DEFAULT)).toEqual({ planned: 8, relayed: 0 });
});

/**
 * Control: in these matrix cells the participant standing alone is read on side 2 and is on side 1 once the exit's
 * position arrives beside them. The award is the old writer's there, and the whole walk ends in the same draw: the
 * structures it leaves are compared, as text, with those saved from the walk played with the planner withheld.
 */
it.each([CURTIS_CONSOLATION, FEED_IN_CHAMPIONSHIP_TO_QF])(
  '%s: a side that changes on arrival is not planned',
  (drawType) => {
    const cell = [...MATRIX_CELLS, ...MATRIX_EXTENSION_CELLS].find(
      (candidate) =>
        candidate.exitStatus === DOUBLE_WALKOVER &&
        candidate.participantsCount === 13 &&
        candidate.propagateExitStatus &&
        candidate.drawType === drawType &&
        candidate.drawSize === 16,
    );
    expect(cell).toBeDefined();
    const walked = (withheld: boolean) => {
      setSubscriptions({ subscriptions: {} });
      setClock('2026-10-25T00:00:00.000Z');
      planner.withheld = withheld;
      expect(playMatrixCell(cell!, drawId, 'exits', POLICY_OFF)).toEqual(true);
      planner.withheld = false;
      const { drawDefinition } = tournamentEngine.getEvent({ drawId });
      // the structures as text, so the order their keys were written in is compared with them
      return { results: { structures: JSON.stringify(drawDefinition.structures) }, record: '{}', notices: [] };
    };
    // the reference walk, played only when the expectations are saved: the planner withheld
    const expected = saved.expectation(`${drawType}: the walk`, () => ({ observed: walked(true), facts: {} }));
    expect(expected).toBeDefined();
    expect(saved.differing(expected!, walked(false))).toEqual([]);
  },
);
