import { expectPlayedParity, playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as replacement from '@Mutate/matchUps/outcome/plan/awardedWinner';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import {
  findTarget,
  play,
  AWARDED_PRODUCED_RELAY,
  CARRIER_SENT_ON,
  UNWOUND_CONVERGENCE,
  FMLC_STANDING_RESERVATIONS,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import { RETIRED, WALKOVER, DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { Scenario, Step } from '@Tests/testHarness/outcome/directionFixtures';
import { topicConstants } from '@Constants/topicConstants';
import {
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

// Keep every subscriber payload, ignoring only diagnostic context and insertion order.
function ordered(play: ReturnType<typeof playCall>) {
  const notices = play.notices
    .map((item) => {
      const at = item.indexOf(' ');
      const topic = item.slice(0, at);
      const value = JSON.parse(item.slice(at + 1));
      if (topic === topicConstants.MODIFY_MATCHUP) delete value.context;
      if (topic === topicConstants.MODIFY_DRAW_DEFINITION) delete value.structureId;
      return topic + ' ' + JSON.stringify(value);
    })
    .sort();
  return { ...play, notices };
}

function prepare(scenario: Scenario, correction: Step) {
  play({ ...scenario, setup: [], steps: [] });
  expect(drawInvariants(storedRecord())).toEqual([]);
  for (const { target, outcome, params } of scenario.setup ?? []) {
    const before = structuredClone(storedRecord());
    expect(engine.setMatchUpStatus({ drawId: 'd', matchUpId: findTarget(target), outcome, ...params }).success).toBe(
      true,
    );
    expect(drawInvariants(storedRecord(), before)).toEqual([]);
  }
  return { drawId: 'd', matchUpId: findTarget(correction.target), outcome: correction.outcome, ...correction.params };
}

// The control's reset of the old award and Decider creates exactly two
// empty scores. Describe the expected record without them, including
// those same matchUps in subscriber payloads. Keep strict alias parity.
function reopenedFinal(control: ReturnType<typeof playCall>, round: number) {
  const expected = storedRecord();
  const structures = expected.events![0].drawDefinitions![0].structures!;
  const ids = new Set<string>();
  for (const [name, level] of [
    ['Main', round + 1],
    ['Decider', 1],
  ] as const) {
    const structure = structures.find((s) => s.structureName === name);
    if (!structure || !('matchUps' in structure)) throw Error('Expected ' + name);
    const match = structure.matchUps!.find((m) => m.roundNumber === level && m.roundPosition === 1)!;
    expect(match.score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
    ids.add(match.matchUpId);
    delete match.score;
  }
  const notices = control.notices.map((item) => {
    const at = item.indexOf(' ');
    const topic = item.slice(0, at);
    const payload = JSON.parse(item.slice(at + 1), function (key, value) {
      if (key === 'score' && ids.has(this.matchUpId)) {
        expect(value).toStrictEqual(
          topic === topicConstants.UPDATE_INCONTEXT_MATCHUP ? {} : { scoreStringSide1: '', scoreStringSide2: '' },
        );
        return undefined;
      }
      return value;
    });
    return item.slice(0, at + 1) + canonicalJson(payload);
  });
  return { ...control, record: canonicalJson(expected), graph: storedGraph(control.result), notices };
}

function check(scenario: Scenario, correction: Step = scenario.steps[0], reopenedRound?: number) {
  const call = prepareCall(() => prepare(scenario, correction));
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const held = vi.spyOn(replacement, 'liveWinnerAward').mockReturnValue(undefined);
  const old = playCall(call);
  held.mockRestore();
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(old.result.success).toBe(true);
  expect(writer).toHaveBeenCalled();
  expect(whole).toHaveReturnedWith(expect.anything());
  const expected = reopenedRound ? reopenedFinal(old, reopenedRound) : old;
  vi.clearAllMocks();
  const actual = playCall(call);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(writer).not.toHaveBeenCalled();
  expect(whole).not.toHaveBeenCalled();
  expectPlayedParity(ordered(actual), ordered(expected));
}

it.each(UNWOUND_CONVERGENCE)('the two exits now meet at home in %s', (_, scenario) => check(scenario));

it.each(
  CARRIER_SENT_ON.filter(
    ([, scenario]) =>
      scenario.drawProfile.drawSize === 16 &&
      !scenario.drawProfile.participantsCount &&
      scenario.steps[0].outcome.winningSide,
  ),
)('the new loser advances through the emptied relay in %s', (_, scenario) => check(scenario));

const main = (roundNumber: number, roundPosition: number) => ({ roundNumber, roundPosition, structureName: 'Main' });
const double = { matchUpStatus: DOUBLE_WALKOVER };
const win = { winningSide: 1 };

it('takes both finalists back by identity when the Backdraw finalist changed position numbers', () => {
  check({
    drawProfile: { drawType: DOUBLE_ELIMINATION, drawSize: 4 },
    nonRandom: 327,
    setup: [
      { target: main(1, 2), outcome: win },
      { target: main(1, 1), outcome: double },
    ],
    steps: [{ target: main(1, 1), outcome: win }],
  });
});

it('brings the independent exit back one round when both propagated BYEs leave the same passage', () => {
  const [, scenario] = FMLC_STANDING_RESERVATIONS[0];
  check(
    { ...scenario, setup: [...scenario.setup!, scenario.steps[0]] },
    {
      target: main(1, 4),
      outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
      params: { propagateExitStatus: true },
    },
  );
});

function decider(): Scenario {
  return {
    drawProfile: { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 5 },
    nonRandom: 33,
    setup: [
      { target: main(1, 2), outcome: double },
      { target: main(2, 2), outcome: double },
    ],
    steps: [],
  };
}

it.each([1, 2])('reopens the Main final and the unused Decider when round %i gets a winner', (round) => {
  check(decider(), { target: main(round, 2), outcome: win }, round);
  const structure = storedRecord().events![0].drawDefinitions![0].structures!.find(
    (s) => s.structureName === 'Decider',
  );
  if (!structure || !('matchUps' in structure)) throw Error('expected the Decider');
  expect(structure.matchUps![0].matchUpStatus).toBe(TO_BE_PLAYED);
  expect(structure.positionAssignments?.some((p) => p.participantId)).toBe(false);
});

it('leaves the new carried exit on the recording path when the Decider would reopen', () => {
  const call = prepareCall(() =>
    prepare(decider(), {
      target: main(2, 2),
      outcome: { winningSide: 1, matchUpStatus: WALKOVER },
      params: { propagateExitStatus: true },
    }),
  );
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const actual = playCall(call);
  expect(actual.result.success).toBe(true);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(whole).toHaveReturnedWith(expect.anything());
});

it('leaves a second award at the carrier landing to the recording path', () => {
  const params = { propagateExitStatus: true, allowChangePropagation: false };
  const scenario: Scenario = {
    drawProfile: { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8 },
    setup: [
      { target: main(1, 1), outcome: { matchUpStatus: RETIRED, winningSide: 1 }, params },
      { target: main(1, 2), outcome: double, params },
      { target: main(1, 3), outcome: double, params },
      { target: main(1, 4), outcome: { matchUpStatus: DEFAULTED, winningSide: 1 }, params },
    ],
    steps: [],
  };
  const call = prepareCall(() => prepare(scenario, { target: main(1, 3), outcome: { winningSide: 2 }, params }));
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const actual = playCall(call);
  expect(actual.result.success).toBe(true);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(whole).toHaveReturnedWith(expect.anything());
});

const reopenedRelays = AWARDED_PRODUCED_RELAY.filter(
  ([, scenario]) => scenario.drawProfile.drawType === FEED_IN_CHAMPIONSHIP && scenario.steps[0].outcome.winningSide,
);

it.each(reopenedRelays)('stops the new loser at the unplayed semifinal in %s', (_, scenario) => {
  const correction = prepare(scenario, scenario.steps[0]);
  const before = structuredClone(storedRecord());
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  expect(engine.setMatchUpStatus(correction).success).toBe(true);
  const draw = storedRecord().events![0].drawDefinitions![0];
  const consolation = draw.structures!.find((s) => s.structureName === 'Consolation');
  if (!consolation || !('matchUps' in consolation)) throw Error('expected a consolation draw');
  const matches = consolation.matchUps!;
  const semifinal = matches.find((m) => m.roundNumber === 3)!;
  const final = matches.find((m) => m.matchUpId === semifinal.winnerMatchUpId)!;
  expect(semifinal.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(semifinal.drawPositions).toEqual([2, 3]);
  expect(final.drawPositions).toEqual([1]);
  for (const feeder of matches) {
    if (feeder.winningSide || feeder.matchUpStatus !== TO_BE_PLAYED) continue;
    const next = matches.find((m) => m.matchUpId === feeder.winnerMatchUpId);
    expect(feeder.drawPositions?.filter((position) => next?.drawPositions?.includes(position))).toEqual([]);
  }
  expect(drawInvariants(storedRecord(), before)).toEqual([]);
  expect(writer).not.toHaveBeenCalled();
  expect(whole).not.toHaveBeenCalled();
});
