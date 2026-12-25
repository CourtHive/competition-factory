import { playCall, prepareCall, type RecordedCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as advancement from '@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { objectGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { expectReturnParity } from '@Tests/testHarness/outcome/returnParity';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { setSubscriptions } from '@Global/state/globalState';
import * as planner from '@Mutate/matchUps/outcome/plan';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, DEFAULTED } from '@Constants/matchUpStatusConstants';
import { AD_HOC, COMPASS, LUCKY_DRAW } from '@Constants/drawDefinitionConstants';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { MODIFY_DRAW_DEFINITION } from '@Constants/topicConstants';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'd';
const clear: Step[2] = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: { sets: [] } };
const won = { winningSide: 1 };
const doubleDefault: Step[2] = { matchUpStatus: DOUBLE_DEFAULT };
const doubleWalkover: Step[2] = { matchUpStatus: DOUBLE_WALKOVER };
type Step = [
  roundNumber: number,
  roundPosition: number,
  outcome: { winningSide?: number; matchUpStatus?: MatchUpStatusUnion; score?: Score },
  lineIndex?: number,
];

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function prepare(drawType: string, participantsCount: number, steps: Step[], last: Step, team = false) {
  return prepareCall(() => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
      drawProfiles: [
        {
          drawId,
          drawType,
          drawSize: 8,
          participantsCount,
          ...(team ? { eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') } : {}),
          ...(drawType === AD_HOC ? { roundsCount: 1, automated: true } : {}),
        },
      ],
      nonRandom: 400101,
      setState: true,
    });
    if (team) expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const name = drawType === COMPASS ? 'East' : 'Main';
    const structure = storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
    const params = ([roundNumber, roundPosition, outcome, lineIndex]: Step) => {
      const match = matchUpsOf(structure)!.find(
        (m) => m.roundNumber === roundNumber && (drawType === AD_HOC || m.roundPosition === roundPosition),
      )!;
      const matchUpId = lineIndex === undefined ? match.matchUpId : match.tieMatchUps![lineIndex].matchUpId;
      return { drawId, matchUpId, propagateExitStatus: true, outcome };
    };
    for (const step of steps) expect(engine.setMatchUpStatus(params(step)).success).toBe(true);
    return params(last);
  });
}

// Preserve each notice and its multiplicity. Either changed structure may announce the draw first.
function noticesOf(play: ReturnType<typeof playCall>) {
  return play.notices
    .map((notice) => {
      const split = notice.indexOf(' ');
      const topic = notice.slice(0, split);
      const { context, structureId, ...payload } = JSON.parse(notice.slice(split + 1));
      return topic + ' ' + canonicalJson({ ...payload, ...(topic === MODIFY_DRAW_DEFINITION ? {} : { structureId }) });
    })
    .sort();
}

function compare(call: RecordedCall, native = true) {
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const cascade = vi.spyOn(advancement, 'doubleExitAdvancement');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const withheld = vi.spyOn(planner, 'planOutcome').mockReturnValue({ abstain: 'exit' });
  const reference = playCall(call);
  withheld.mockRestore();
  expect(reference.result.success).toBe(true);
  expect(writer).toHaveBeenCalled();
  vi.clearAllMocks();

  const actual = playCall(call);
  if (native) {
    expect(whole).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
    expect(cascade).not.toHaveBeenCalled();
  } else {
    expect(writer).toHaveBeenCalled();
  }
  expectReturnParity(actual, reference);
  expect(actual.arrayStack).toBe(reference.arrayStack);
  expect(actual.record).toEqual(reference.record);
  expect(actual.graph).toStrictEqual(reference.graph);
  expect(noticesOf(actual)).toStrictEqual(noticesOf(reference));
}

it('keeps a returning loser in the same seat opposite a BYE', () => {
  compare(prepare(COMPASS, 6, [[1, 2, won]], [1, 2, won]));
});

it('clears a line in a standalone group', () => {
  compare(
    prepare(
      AD_HOC,
      8,
      [
        [1, 1, won, 0],
        [1, 1, { winningSide: 2 }, 1],
      ],
      [1, 1, clear, 1],
      true,
    ),
  );
});

it('turns a played lucky draw result into a double default', () => {
  compare(prepare(LUCKY_DRAW, 8, [[1, 1, won]], [1, 1, doubleDefault]));
});

it('switches between double exits when no lucky draw winner advances', () => {
  compare(prepare(LUCKY_DRAW, 8, [[1, 1, doubleDefault]], [1, 1, doubleWalkover]));
});

it('leaves a lucky draw winner after a double default to the recorded writer', () => {
  compare(prepare(LUCKY_DRAW, 8, [[1, 1, doubleDefault]], [1, 1, { matchUpStatus: DEFAULTED, winningSide: 1 }]), false);
});

it.each(['winnerMatchUpId', 'loserMatchUpId'] as const)(
  're-enters a winner on a saved draw without storing %s',
  (link) => {
    const call = prepare(COMPASS, 6, [[1, 2, won]], [1, 2, won]);
    const draw = call.prepared.events![0].drawDefinitions![0];
    const matches = draw.structures!.flatMap((structure) => matchUpsOf(structure) ?? []);
    expect(matches.some((match) => match[link])).toBe(true);
    const reference = playCall(call);
    expect(reference.result.success).toBe(true);
    const [score, expected, result] = structuredClone([toBePlayed.score, storedRecord(), reference.result] as const);
    for (const structure of expected.events![0].drawDefinitions![0].structures!) {
      for (const match of matchUpsOf(structure) ?? []) delete match[link];
    }

    for (const match of matches) delete match[link];
    const whole = vi.spyOn(recording, 'recordWholeCall');
    const writer = vi.spyOn(stateWriter, 'setMatchUpState');
    const actual = playCall(call);
    expect(whole).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
    expectReturnParity(actual, reference);
    expect(actual.arrayStack).toBe(reference.arrayStack);
    expect(actual.graph).toStrictEqual(objectGraph([score, expected, result]));
    expect(actual.record).toEqual(canonicalJson(expected));
    const notices = noticesOf(reference).map((notice) => {
      const space = notice.indexOf(' ');
      const payload = JSON.parse(notice.slice(space + 1), (key, value) => (key === link ? undefined : value));
      return notice.slice(0, space + 1) + canonicalJson(payload);
    });
    expect(noticesOf(actual)).toStrictEqual(notices.sort());
  },
);
