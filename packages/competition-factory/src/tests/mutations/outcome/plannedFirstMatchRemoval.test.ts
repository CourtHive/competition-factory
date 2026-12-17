import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { sortedJson } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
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
 * had each won before, the BYE reserved in that seat stands (`firstMatchRemoval`). Each call is played twice from one
 * prepared record: planned, and with the rule withheld, so the call is read off the old writer's run on a copy of the
 * record. Both leave the same stored record, the same return and the same notices on each topic. The planned call makes
 * no recording.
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

afterEach(() => {
  planner.withheld = false;
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'first-match-removal';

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

function compare(prepared: any, params: any, label: string) {
  const read = play(prepared, params, true);
  const own = play(prepared, params, false);
  expect(own.result, label).toEqual(read.result);
  expect(own.result.success, label).toEqual(true);
  expect(own.arrayStack, label).toEqual(read.arrayStack);
  expect(own.record === read.record, label).toEqual(true);
  expect(byTopicAndValue(own.notices), label).toEqual(byTopicAndValue(read.notices));
  expect(read.recordings, label).toEqual(1);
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
    for (const decided of [WON_BY_FIRST, { matchUpStatus: WALKOVER, winningSide: 1 }])
      for (const outcome of [CLEARED, ...(policy ? DOUBLE_EXITS : [])]) {
        const label = JSON.stringify({ policy, decided, outcome });
        const prepared = prepare(FIRST_MATCH_LOSER_CONSOLATION, drawSize, policy, [
          [[0, 1, 1], WON],
          // carries nothing on, so the consolation seat opposite stays open
          [[0, 1, 2], WALKED_OVER, false],
          [SECOND_ROUND, decided],
        ]);
        const loserId = matchUpAt(...SECOND_ROUND).sides[1].participantId;
        expect(seats().participantIds, label).toContain(loserId);
        const own = compare(prepared, calls(SECOND_ROUND, outcome), label);
        expect(own.recordings, label).toEqual(0);
        expect(seats().participantIds, label).not.toContain(loserId);
      }
});

// neither side can fill the seat, whoever won
it.each([8, 16])('%s: the BYE reserved for two earlier winners stands', (drawSize) => {
  for (const policy of [true, false])
    for (const outcome of [CLEARED, WON, ...(policy ? DOUBLE_EXITS : [])]) {
      const label = JSON.stringify({ policy, outcome });
      const prepared = prepare(FIRST_MATCH_LOSER_CONSOLATION, drawSize, policy, [
        [[0, 1, 1], WON],
        [[0, 1, 2], WON],
        [SECOND_ROUND, WON_BY_FIRST],
      ]);
      expect(seats().byes.length, label).toEqual(1);
      const own = compare(prepared, calls(SECOND_ROUND, outcome), label);
      expect(own.recordings, label).toEqual(0);
      expect(seats().byes.length, label).toEqual(1);
    }
});

// CONTROLS: what the old writer clears the seat for itself
it.each([
  ['a winner who arrived by a walkover', WALKED_OVER, CLEARED],
  ['a result changed to a walkover', WON, { matchUpStatus: WALKOVER, winningSide: 2 }],
])('%s is not planned', (label, firstRound, outcome) => {
  const prepared = prepare(FIRST_MATCH_LOSER_CONSOLATION, 8, true, [
    [[0, 1, 1], firstRound],
    [[0, 1, 2], WON],
    [SECOND_ROUND, WON_BY_FIRST],
  ]);
  const own = compare(prepared, calls(SECOND_ROUND, outcome), label);
  expect(own.recordings).toEqual(1);
});
