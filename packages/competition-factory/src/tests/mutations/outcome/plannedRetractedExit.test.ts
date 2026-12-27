import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as unwind from '@Mutate/matchUps/outcome/plan/unwindPath';
import { setSubscriptions } from '@Global/state/globalState';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import {
  expectStackParity,
  playCall,
  playedObserved,
  prepareCall,
} from '@Tests/testHarness/outcome/recordedCallHarness';

// constants and types
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
  DEFAULTED,
  BYE,
} from '@Constants/matchUpStatusConstants';
import {
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  SINGLE_ELIMINATION,
  DOUBLE_ELIMINATION,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

const drawId = 'retract-double-exit';
const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } };
const walkover = { matchUpStatus: DOUBLE_WALKOVER };
const doubleDefault = { matchUpStatus: DOUBLE_DEFAULT };
const won = { winningSide: 1 };

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function setup(
  drawType: string,
  drawSize = 8,
  doubleExitPropagateBye = true,
  participantsCount = drawSize,
  seed = 400101,
) {
  const policy = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye } };
  expect(prepareDraw({ drawType, drawSize, participantsCount, seed, propagateExitStatus: true }, drawId, policy)).toBe(
    true,
  );
}

function at(roundNumber: number, roundPosition: number, structureName = 'Main') {
  const all = engine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  return all.find(
    (m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition && m.structureName === structureName,
  )!;
}

function step(roundNumber: number, roundPosition: number, outcome: object, structureName?: string) {
  const matchUpId = at(roundNumber, roundPosition, structureName).matchUpId;
  return { drawId, matchUpId, propagateExitStatus: true, outcome };
}

function enter(...args: Parameters<typeof step>) {
  const before = structuredClone(storedRecord());
  expect(engine.setMatchUpStatus(step(...args)).success).toBe(true);
  expect(drawInvariants(storedRecord(), before)).toEqual([]);
}

// Each planned call is compared with a saved expectation (`saved/plannedRetractedExit.json`), taken from the same call read off the old
// writer's run with the planner withheld. That reference run is played only when the expectations are saved
// (`OUTCOME_SAVE_EXPECTATIONS=1`). Beside the digests: whether the reference's stack was an array.
const expectations = savedExpectations<{ arrayStack?: boolean }>('plannedRetractedExit');
afterAll(() => expectations.close());
/** the label a call's saved expectation is kept under: the test it is played in */
const scenarioLabel = () => expect.getState().currentTestName ?? '';

// Compare every payload and its multiplicity. Keyed notices may arrive in a different order.
// A matchUp's announcing writer and the first structure on a draw notice depend on that order.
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

function check(build: Parameters<typeof prepareCall>[0]) {
  const call = prepareCall(build);
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  // the reference run, played only when the expectations are saved: the unwound path withheld, so the call is read
  // off the old writer's run on a copy of the record
  const expected = expectations.expectation(scenarioLabel(), () => {
    const held = vi.spyOn(unwind, 'unwoundPath').mockReturnValue(undefined);
    const old = playCall(call);
    expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
    held.mockRestore();
    expect(old.result.success).toBe(true);
    expect(writer).toHaveBeenCalled();
    expect(whole).toHaveReturnedWith(expect.anything());
    return { observed: playedObserved(ordered(old)), facts: old.arrayStack ? { arrayStack: true } : {} };
  });
  expect(expected).toBeDefined();
  vi.clearAllMocks();
  const actual = playCall(call);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(writer).not.toHaveBeenCalled();
  expect(whole).not.toHaveBeenCalled();
  expectStackParity(actual, expected!.facts);
  expect(expectations.differing(expected!, playedObserved(ordered(actual)))).toEqual([]);
}

it.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP_TO_SF, COMPASS])(
  'keeps the other exit and advances only the released position in %s',
  (drawType) => {
    const structure = drawType === COMPASS ? 'East' : 'Main';
    check(() => {
      setup(drawType);
      for (const n of [1, 2, 3, 4]) enter(1, n, doubleDefault, structure);
      return step(1, 3, clear, structure);
    });
    const standing = at(2, 2, structure);
    expect(standing.matchUpStatus).toBe(DEFAULTED);
    expect(Object.values(standing.sideExitProvenance ?? {})).toMatchObject([
      { sourceMatchUpId: at(1, 4, structure).matchUpId },
    ]);
  },
);

it('withdraws an award beyond a convergence without losing the player who won the other half', () => {
  check(() => {
    setup(SINGLE_ELIMINATION);
    enter(1, 1, walkover);
    enter(1, 2, doubleDefault);
    enter(1, 3, won);
    enter(1, 4, won);
    enter(2, 2, won);
    return step(1, 1, clear);
  });
  expect(at(2, 1).matchUpStatus).toBe(DEFAULTED);
  expect(at(3, 1).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(at(3, 1).drawPositions).toEqual([5]);
});

it('brings a pending carry back when the other seat loses its BYE', () => {
  check(() => {
    setup(FEED_IN_CHAMPIONSHIP, 16);
    enter(1, 5, { matchUpStatus: WALKOVER, winningSide: 1 });
    enter(1, 6, walkover);
    return step(1, 6, clear);
  });
  expect(at(1, 3, 'Consolation').matchUpStatus).toBe(WALKOVER);
});

it('keeps the independent exit pending when an awardee leaves the final', () => {
  check(() => {
    setup(FIRST_ROUND_LOSER_CONSOLATION, 16);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) enter(1, n, won);
    for (const n of [1, 3, 4]) enter(2, n, won);
    enter(3, 2, walkover);
    enter(2, 2, walkover);
    expect(at(4, 1).winningSide).toBeTruthy();
    return step(2, 2, clear);
  });
  expect(at(4, 1).matchUpStatus).toBe(WALKOVER);
  expect(at(4, 1).winningSide).toBeUndefined();
});

it('clears a final whose winner and loser links meet at a BYE', () => {
  check(() => {
    setup(DOUBLE_ELIMINATION);
    for (const n of [1, 2, 3, 4]) enter(1, n, won);
    for (const n of [1, 2]) enter(2, n, won);
    enter(3, 1, walkover);
    return step(3, 1, clear);
  });
});

it('replaces the pending double exit while the other produced exit still waits', () => {
  check(() => {
    setup(FEED_IN_CHAMPIONSHIP_TO_SF, 8, false, 7, 9000168);
    enter(1, 2, won);
    enter(2, 1, doubleDefault);
    enter(1, 3, walkover);
    return step(1, 3, doubleDefault);
  });
  expect(at(1, 2, 'Consolation').matchUpStatus).toBe(DEFAULTED);
  expect(at(2, 2).matchUpStatus).toBe(DEFAULTED);
});
it('preserves a second BYE after a relayed exit meets another exit', () => {
  const call = prepareCall(() => {
    setup(FEED_IN_CHAMPIONSHIP, 8, false);
    enter(1, 1, { winningSide: 2 });
    enter(1, 2, won);
    enter(2, 1, doubleDefault);
    enter(1, 4, doubleDefault);
    enter(1, 1, walkover, 'Consolation');
    enter(1, 3, walkover);
    expect(at(2, 1, 'Consolation').matchUpStatus).toBe(BYE);
    expect(at(3, 1, 'Consolation').matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(at(4, 1, 'Consolation').matchUpStatus).toBe(BYE);
    return step(1, 1, clear, 'Consolation');
  });
  const whole = vi.spyOn(recording, 'recordWholeCall');
  expect(playCall(call).result.success).toBe(true);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(at(4, 1, 'Consolation').matchUpStatus).toBe(BYE);
  expect(whole).not.toHaveBeenCalled();
});

it('withdraws the finalist when a semifinal with no stored winner link reopens', () => {
  setup(FIRST_ROUND_LOSER_CONSOLATION, 8, true, 8, 111);
  enter(1, 2, { matchUpStatus: WALKOVER, winningSide: 2 });
  enter(1, 1, walkover);

  const saved = structuredClone(storedRecord());
  const main = saved.events![0].drawDefinitions![0].structures![0];
  const semifinalId = at(2, 1).matchUpId;
  const finalId = at(3, 1).matchUpId;
  const semifinal = matchUpsOf(main)!.find((match) => match.matchUpId === semifinalId)!;
  expect(semifinal.winnerMatchUpId).toBe(finalId);
  delete semifinal.winnerMatchUpId;
  expect(engine.setState(saved, false).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(at(3, 1).drawPositions).toEqual([4]);

  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  enter(1, 1, { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } });
  const matches = matchUpsOf(storedRecord().events![0].drawDefinitions![0].structures![0])!;
  const reopened = matches.find((match) => match.matchUpId === semifinalId)!;
  expect(reopened.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(reopened).not.toHaveProperty('winningSide');
  expect(matches.find((match) => match.matchUpId === finalId)!.drawPositions).toEqual([]);
  expect(reopened).not.toHaveProperty('winnerMatchUpId');
  expect(writer).not.toHaveBeenCalled();
  expect(whole).not.toHaveBeenCalled();
});

function savedLoserFeed() {
  setup(FEED_IN_CHAMPIONSHIP_TO_SF, 16, false, 15, 20470455);
  enter(1, 8, walkover);
  enter(1, 2, won);
  enter(1, 7, { winningSide: 2 });
  enter(2, 1, { matchUpStatus: WALKOVER, winningSide: 1 });

  const saved = structuredClone(storedRecord());
  const feedId = at(2, 4).matchUpId;
  const feed = matchUpsOf(saved.events![0].drawDefinitions![0].structures![0])!.find((m) => m.matchUpId === feedId)!;
  expect(feed.loserMatchUpId).toBe(at(2, 1, 'Consolation').matchUpId);
  delete feed.loserMatchUpId;
  return { saved, feedId };
}

it('withdraws the propagated loser BYE and the advance it gave when the source reopens', () => {
  const { saved, feedId } = savedLoserFeed();
  expect(engine.setState(saved, false).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(at(2, 1, 'Consolation').matchUpStatus).toBe(BYE);
  expect(at(3, 1, 'Consolation').drawPositions).toEqual([8]);
  const award = at(2, 4, 'Consolation');
  expect(award.winningSide).toBe(2);
  expect(at(3, 2, 'Consolation').drawPositions).toEqual([13]);

  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  enter(1, 8, { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } });
  const [main, consolation] = storedRecord().events![0].drawDefinitions![0].structures!;
  expect(at(2, 1, 'Consolation').matchUpStatus).toBe(TO_BE_PLAYED);
  expect(positionAssignmentsOf(consolation)!.find((p) => p.drawPosition === 3)).toEqual({ drawPosition: 3 });
  expect(at(3, 1, 'Consolation').drawPositions ?? []).toEqual([]);
  const held = matchUpsOf(consolation)!.find((m) => m.matchUpId === award.matchUpId)!;
  expect(held.matchUpStatus).toBe(WALKOVER);
  expect(held).not.toHaveProperty('winningSide');
  expect(held.drawPositions).toEqual([6]);
  expect(at(3, 2, 'Consolation').drawPositions ?? []).toEqual([]);
  expect(matchUpsOf(main)!.find((m) => m.matchUpId === feedId)).not.toHaveProperty('loserMatchUpId');
  expect(writer).not.toHaveBeenCalled();
  expect(whole).not.toHaveBeenCalled();
});

function prepareStandingDefault() {
  const policy = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
  const drawType = MODIFIED_FEED_IN_CHAMPIONSHIP;
  expect(
    prepareDraw(
      { drawType, drawSize: 32, participantsCount: 29, seed: 20655968, propagateExitStatus: false },
      drawId,
      policy,
    ),
  ).toBe(true);
  const play = (round: number, position: number, outcome: object) => {
    const before = structuredClone(storedRecord());
    expect(engine.setMatchUpStatus({ ...step(round, position, outcome), propagateExitStatus: false }).success).toBe(
      true,
    );
    expect(drawInvariants(storedRecord(), before)).toEqual([]);
  };
  setClock('2026-10-24T00:00:00.000Z');
  play(1, 2, { matchUpStatus: WALKOVER, winningSide: 2 });
  play(1, 4, { matchUpStatus: WALKOVER, winningSide: 1 });
  play(2, 1, doubleDefault);
  play(1, 3, walkover);
  return play;
}

// R21885. The feeder changes from a double exit to one loser carrying an exit.
// The other participant has already been awarded the consolation match.
it.each([WALKOVER, DEFAULTED])('keeps the original award time when Main 1/3 becomes a %s', (matchUpStatus) => {
  const call = prepareCall(() => {
    prepareStandingDefault();
    return step(1, 3, { matchUpStatus, winningSide: 1 });
  });
  const saved = call.prepared.events![0].drawDefinitions![0].structures![1];
  const prior = matchUpsOf(saved)!.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!;
  const { matchUpId } = prior;
  expect(prior.matchUpStatus).toBe(WALKOVER);
  expect(prior.winningSide).toBe(2);
  expect(prior.schedule?.scoredTime).toBeTruthy();
  const [key] = Object.keys(prior.sideExitProvenance!);
  expect(prior.sideExitProvenance![key].previousMatchUpStatus).toBe(DOUBLE_WALKOVER);
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const played = playCall(call);
  expect(played.result.success).toBe(true);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  const updated = storedRecord().events![0].drawDefinitions![0].structures![1];
  const kept = matchUpsOf(updated)!.find((m) => m.matchUpId === matchUpId)!;
  expect(kept.winningSide).toBe(2);
  expect(kept.drawPositions).toEqual(prior.drawPositions);
  expect(kept.matchUpStatus).toBe(matchUpStatus);
  expect(kept.sideExitProvenance).toEqual({
    [key]: { sourceMatchUpId: call.params.matchUpId, previousMatchUpStatus: matchUpStatus, matchUpStatus },
  });
  expect(kept.schedule?.scoredTime).toBe(prior.schedule?.scoredTime);
  const announced = played.notices.filter((notice) => {
    const payload = JSON.parse(notice.slice(notice.indexOf(' ') + 1));
    return (payload.matchUp ?? payload.inContextMatchUp)?.matchUpId === matchUpId;
  });
  expect(announced.length).toBeGreaterThan(0);
  expect(whole).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
});

it('clears the feed and releases the player from a standing main-draw default without restarting its clock', () => {
  const play = prepareStandingDefault();
  const saved = structuredClone(storedRecord());
  const main = saved.events![0].drawDefinitions![0].structures![0];
  const matches = matchUpsOf(main)!;
  const fromId = at(2, 2).matchUpId;
  const awardId = at(3, 1).matchUpId;
  const feed = matches.find((m) => m.matchUpId === fromId)!;
  const award = matches.find((m) => m.matchUpId === awardId)!;
  expect(award.winningSide).toBe(2);
  expect(award.schedule?.scoredTime).toBeTruthy();
  expect(feed.loserMatchUpId).toBe(at(2, 7, 'Consolation').matchUpId);
  delete feed.loserMatchUpId;
  expect(engine.setState(saved, false).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(at(4, 1).drawPositions).toEqual([7]);
  expect(at(2, 7, 'Consolation').matchUpStatus).toBe(BYE);

  setClock('2026-10-27T12:00:00.000Z');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  play(1, 3, { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } });
  const [updated, consolation] = storedRecord().events![0].drawDefinitions![0].structures!;
  const held = matchUpsOf(updated)!.find((m) => m.matchUpId === awardId)!;
  expect(held.matchUpStatus).toBe(DEFAULTED);
  expect(held.sideExitProvenance).toEqual(award.sideExitProvenance);
  expect(held.schedule?.scoredTime).toBe(award.schedule?.scoredTime);
  expect(held).not.toHaveProperty('winningSide');
  expect(held.drawPositions).toEqual([]);
  expect(at(4, 1).drawPositions ?? []).toEqual([]);
  expect(at(2, 7, 'Consolation').matchUpStatus).toBe(TO_BE_PLAYED);
  expect(positionAssignmentsOf(consolation)!.find((p) => p.drawPosition === 7)).toEqual({ drawPosition: 7 });
  expect(writer).not.toHaveBeenCalled();
  expect(whole).not.toHaveBeenCalled();
});

it('does not infer a second missing edge after finding a lost loser feed', () => {
  const { saved } = savedLoserFeed();
  const main = saved.events![0].drawDefinitions![0].structures![0];
  const semifinal = matchUpsOf(main)!.find((m) => m.roundNumber === 3 && m.roundPosition === 2)!;
  expect(semifinal.winnerMatchUpId).toBeTruthy();
  delete semifinal.winnerMatchUpId;
  expect(engine.setState(saved, false).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);

  const whole = vi.spyOn(recording, 'recordWholeCall');
  enter(1, 8, { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } });
  expect(whole).not.toHaveBeenCalled();
  expect(at(3, 2, 'Main')).not.toHaveProperty('winnerMatchUpId');
  expect(at(2, 1, 'Consolation').matchUpStatus).toBe(TO_BE_PLAYED);
  expect(at(3, 1, 'Consolation').drawPositions ?? []).toEqual([]);
});
