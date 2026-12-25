import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { sortedJson } from '@Tests/testHarness/outcome/objectGraph';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A second-round result of a first-match-loser consolation is taken back: cleared, or turned into a double exit.
 *
 * Its loser holds a consolation seat only where it was their first match. Then they leave it. Where they and the winner
 * had each won before, the BYE reserved in that seat stands (`firstMatchRemoval`). Each call is played planned from a
 * prepared record and compared with a saved expectation (`saved/plannedFirstMatchRemoval.json`): the same stored
 * record, the same return and the same notices on each topic. The expectation was taken from the same call with the
 * rule withheld, so read off the old writer's run on a copy of the record; that reference run is played only when the
 * expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`). The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/firstMatchRemoval', async (importOriginal) => {
  const actual: any = await importOriginal();
  const firstMatchRemoval = (...args: any[]) => (planner.withheld ? undefined : actual.firstMatchRemoval(...args));
  return { ...actual, firstMatchRemoval };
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

vi.mock('@Mutate/matchUps/outcome/plan/firstMatchBye', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@Mutate/matchUps/outcome/plan/firstMatchBye')>();
  const firstMatchBye: typeof actual.firstMatchBye = (view) => !planner.withheld && actual.firstMatchBye(view);
  return { ...actual, firstMatchBye };
});

afterEach(() => {
  planner.withheld = false;
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'first-match-removal';
const saved = savedExpectations('plannedFirstMatchRemoval');

afterAll(() => saved.close());

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, string][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => notices.push([topic, JSON.stringify(payloads)]),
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
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    notices,
    result,
  };
}

const CLEARED = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: { sets: [] } };
const WALKED_OVER = { matchUpStatus: WALKOVER, winningSide: 2 };
const WON = { winningSide: 2 };

const matchUpAt = (structureIndex: number, roundNumber: number, roundPosition: number) => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId } = drawDefinition.structures[structureIndex];
  return tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps?.find(
      (matchUp: any) =>
        matchUp.structureId === structureId &&
        matchUp.roundNumber === roundNumber &&
        matchUp.roundPosition === roundPosition,
    ) as any;
};

// notices are compared by value within each topic. Not compared: the order the two writers deliver them in,
// the write that announces them (`context`), and which changed structure a draw's notice names first
const byTopicAndValue = (notices: [string, string][]) =>
  notices
    .flatMap(([topic, json]) =>
      (JSON.parse(json) as any[]).map(({ context, structureId, ...item }) => {
        const named = topic === topicConstants.MODIFY_DRAW_DEFINITION ? {} : { structureId };
        return `${topic} ${sortedJson({ ...item, ...named })}`;
      }),
    )
    .sort();

type Place = [structureIndex: number, roundNumber: number, roundPosition: number];

function prepare(
  drawType: string,
  drawSize: number,
  policy: boolean,
  steps: [place: Place, outcome: any, carries?: boolean][],
) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: policy } },
    drawProfiles: [{ drawType, drawSize, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  for (const [place, outcome, propagateExitStatus = true] of steps) {
    const { matchUpId } = matchUpAt(...place);
    const result = tournamentEngine.setMatchUpStatus({ propagateExitStatus, matchUpId, outcome, drawId });
    expect(result.success).toEqual(true);
  }
  return structuredClone(tournamentEngine.getTournament().tournamentRecord);
}

/** a run as it is compared: the return with its stack shape, the stored record, the notices by topic and value */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack },
  record: run.record,
  notices: byTopicAndValue(run.notices),
});

/** the call planned, compared with the saved expectation `scenario`: the same record, return and notices */
function compare(prepared: any, params: any, label: string, scenario: string) {
  // the reference run, played only when the expectations are saved: the rule withheld, so the call is read off the old
  // writer's run on a copy of the record
  const expected = saved.expectation(scenario, () => {
    const read = play(prepared, params, true);
    expect(read.recordings, label).toEqual(1);
    return { observed: observed(read), facts: {} };
  });
  expect(expected, label).toBeDefined();
  const own = play(prepared, params, false);
  expect(saved.differing(expected!, observed(own)), label).toEqual([]);
  expect(own.result.success, label).toEqual(true);
  return own;
}

const calls = (place: Place, outcome: any) => ({
  matchUpId: matchUpAt(...place).matchUpId,
  propagateExitStatus: true,
  outcome,
  drawId,
});

const SECOND_ROUND: Place = [0, 2, 1];
const CONSOLATION: Place = [1, 2, 1];
const DOUBLE_EXITS = [DOUBLE_WALKOVER, DOUBLE_DEFAULT].map((matchUpStatus) => ({ matchUpStatus }));
const WON_BY_FIRST = { winningSide: 1 };

const seats = () => {
  const { sides } = matchUpAt(...CONSOLATION);
  return { participantIds: sides.map((side: any) => side.participantId), byes: sides.filter((side: any) => side.bye) };
};

it.each([8, 16])('%s: the loser, whose first match it was, leaves the consolation seat', (drawSize) => {
  for (const policy of [true, false])
    for (const [held, decided] of [WON_BY_FIRST, { matchUpStatus: WALKOVER, winningSide: 1 }].entries())
      for (const [at, outcome] of [CLEARED, ...(policy ? DOUBLE_EXITS : [])].entries()) {
        const label = JSON.stringify({ policy, decided, outcome });
        const prepared = prepare(FIRST_MATCH_LOSER_CONSOLATION, drawSize, policy, [
          [[0, 1, 1], WON],
          // carries nothing on, so the consolation seat opposite stays open
          [[0, 1, 2], WALKED_OVER, false],
          [SECOND_ROUND, decided],
        ]);
        const loserId = matchUpAt(...SECOND_ROUND).sides[1].participantId;
        expect(seats().participantIds, label).toContain(loserId);
        const scenario = `leaves ${drawSize} policy ${policy} held ${held} outcome ${at}`;
        const own = compare(prepared, calls(SECOND_ROUND, outcome), label, scenario);
        expect(own.recordings, label).toEqual(0);
        expect(seats().participantIds, label).not.toContain(loserId);
      }
});

// neither side can fill the seat, whoever won
it.each([8, 16])('%s: the BYE reserved for two earlier winners stands', (drawSize) => {
  for (const policy of [true, false])
    for (const [at, outcome] of [CLEARED, WON, ...(policy ? DOUBLE_EXITS : [])].entries()) {
      const label = JSON.stringify({ policy, outcome });
      const prepared = prepare(FIRST_MATCH_LOSER_CONSOLATION, drawSize, policy, [
        [[0, 1, 1], WON],
        [[0, 1, 2], WON],
        [SECOND_ROUND, WON_BY_FIRST],
      ]);
      expect(seats().byes.length, label).toEqual(1);
      const scenario = `stands ${drawSize} policy ${policy} outcome ${at}`;
      const own = compare(prepared, calls(SECOND_ROUND, outcome), label, scenario);
      expect(own.recordings, label).toEqual(0);
      expect(seats().byes.length, label).toEqual(1);
    }
});

// Clearing after a free pass and changing a played result to a free pass are different operations.
it.each([
  ['a winner who arrived by a walkover', WALKED_OVER, CLEARED, 0],
  ['a result changed to a walkover', WON, { matchUpStatus: WALKOVER, winningSide: 2 }, 1],
] as const)('%s', (label, firstRound, outcome, recordings) => {
  const prepared = prepare(FIRST_MATCH_LOSER_CONSOLATION, 8, true, [
    [[0, 1, 1], firstRound],
    [[0, 1, 2], WON],
    [SECOND_ROUND, WON_BY_FIRST],
  ]);
  const own = compare(prepared, calls(SECOND_ROUND, outcome), label, label);
  expect(own.recordings).toEqual(recordings);
});
