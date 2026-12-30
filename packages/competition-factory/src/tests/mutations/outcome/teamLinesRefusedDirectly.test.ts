import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { expectRestored, frozenInstant, snapshot, stored } from './clearRecord';
import { setClock } from '@Tools/clock';
import { isDeepStrictEqual } from 'node:util';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// constants
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import {
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  CANNOT_CHANGE_OUTCOME,
  DRAW_POSITION_OCCUPIED,
  INVALID_VALUES,
  MISSING_ASSIGNMENTS,
  RESULTS_DOWNSTREAM,
  type ErrorType,
} from '@Constants/errorConditionConstants';

const drawId = 'draw';
const policyDefinitions = { progression: { doubleExitPropagateBye: false } };
const at = (structureName: string, roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ inContext: true, drawId })
    .matchUps?.find(
      (matchUp: any) =>
        matchUp.structureName === structureName &&
        matchUp.roundPosition === roundPosition &&
        matchUp.roundNumber === roundNumber &&
        !matchUp.matchUpTieId,
    );
const send = (matchUpId: string, outcome: any, params = {}) =>
  tournamentEngine.setMatchUpStatus({ policyDefinitions, matchUpId, outcome, drawId, ...params });
const enter = (matchUpId: string, outcome: any, params = {}) =>
  expect(playFixtureResult({ policyDefinitions, matchUpId, outcome, drawId, ...params }).error).toBeUndefined();

function generate(drawType: string, profile: any = {}, nonRandom = 1) {
  const singles = { collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 };
  const tieFormat = { collectionDefinitions: [{ ...singles, collectionId: 'singles' }], winCriteria: { valueGoal: 2 } };
  const drawProfiles: any[] = [{ eventType: TEAM, drawSize: 8, tieFormat, drawType, drawId, ...profile }];
  mocksEngine.generateTournamentRecord({ setState: true, drawProfiles, nonRandom });
  const scoring = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
  tournamentEngine.attachPolicies({ policyDefinitions: scoring });
}

let recorded: ReturnType<typeof vi.spyOn>;
let old: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  old = vi.spyOn(writer, 'setMatchUpState');
  recorded = vi.spyOn(recording, 'recordWholeCall');
});
afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

/** the call is refused, by the planner itself, and leaves the record as it was */
function expectRefused(error: ErrorType, call: () => any) {
  const before = structuredClone(storedRecord());
  const changed = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: changed, [MODIFY_DRAW_DEFINITION]: changed } });
  old.mockClear();
  expect(call().error).toMatchObject({ code: error.code });
  expect(storedRecord()).toStrictEqual(before);
  expect(changed).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  expect(recorded).not.toHaveBeenCalled();
}

it('accepts a clinching line under a double walkover even when the losing feed is closed', () => {
  generate(FIRST_MATCH_LOSER_CONSOLATION);
  const { matchUpId, tieMatchUps } = at('Main', 1, 4);
  enter(matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, { propagateExitStatus: true });
  // one place of the consolation match is closed by hand, and the loser of the other match takes the last
  const { structureId } = at('Consolation', 1, 2);
  expect(tournamentEngine.assignDrawPositionBye({ drawPosition: 6, structureId, drawId }).success).toEqual(true);
  enter(tieMatchUps[0].matchUpId, { winningSide: 1 });
  enter(at('Main', 1, 3).matchUpId, { winningSide: 2 }, { propagateExitStatus: false });
  recorded.mockClear();
  const before = structuredClone(at('Consolation', 1, 2));
  enter(tieMatchUps[1].matchUpId, { winningSide: 1 });
  expect(at('Main', 1, 4).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(at('Main', 1, 4).tieMatchUps[1].winningSide).toBe(1);
  expect(at('Consolation', 1, 2)).toStrictEqual(before);
  expect(recorded).not.toHaveBeenCalled();
});

it('refuses to carry a walkover over a line two teams have played', () => {
  generate(FEED_IN_CHAMPIONSHIP_TO_SF);
  const walkover = { matchUpStatus: WALKOVER, winningSide: 2 };
  enter(at('Main', 1, 3).matchUpId, { winningSide: 1 });
  enter(at('Main', 1, 4).matchUpId, walkover, { propagateExitStatus: false });
  const met = at('Consolation', 1, 2);
  enter(met.tieMatchUps[0].matchUpId, { winningSide: 1 });
  expect(at('Consolation', 1, 2).matchUpStatus).toEqual(IN_PROGRESS);
  expectRefused(CANNOT_CHANGE_OUTCOME, () => send(at('Main', 1, 4).matchUpId, walkover, { propagateExitStatus: true }));
});

it('refuses to carry a default of a team into a place closed by hand', () => {
  generate(DOUBLE_ELIMINATION, { participantsCount: 6 }, 91000857);
  const carried = { propagateExitStatus: true };
  enter(at('Main', 1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, carried);
  const { structureId } = at('Backdraw', 1, 1);
  expect(tournamentEngine.assignDrawPositionBye({ drawPosition: 2, structureId, drawId }).success).toEqual(true);
  recorded.mockClear();
  const defaulted = { matchUpStatus: DEFAULTED, winningSide: 2 };
  let refused: any;
  expectRefused(INVALID_VALUES, () => (refused = send(at('Main', 2, 1).matchUpId, defaulted, carried)));
  expect(refused.info).toMatch(/hand-placed BYE at draw position 2 blocks the losing team/);
});

const carried = { propagateExitStatus: true };
const withBye = { ...carried, policyDefinitions: { progression: { doubleExitPropagateBye: true } } };
const main = (round: number, position: number) => at('Main', round, position);
const back = (round: number, position: number) => at('Consolation', round, position);

function placeBye(drawPosition: number) {
  const { structureId } = back(1, 1);
  expect(tournamentEngine.assignDrawPositionBye({ drawId, structureId, drawPosition }).success).toBe(true);
}

it('keeps the reserved bye when a default replaces a double default after a line was played', () => {
  setClock(frozenInstant);
  generate(FIRST_MATCH_LOSER_CONSOLATION);
  const start = structuredClone(storedRecord());
  const source = main(1, 2);
  const open = () => {
    enter(
      main(1, 1).matchUpId,
      { matchUpStatus: RETIRED, winningSide: 2 },
      { policyDefinitions: withBye.policyDefinitions },
    );
    enter(source.tieMatchUps[2].matchUpId, { winningSide: 2 }, withBye);
  };
  const finish = () => {
    const { stack, ...answer } = send(source.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, withBye);
    return answer;
  };
  open();
  const expected = finish();
  expect(expected.success).toBe(true);
  const standing = snapshot();
  expect(back(2, 1).matchUpStatus).toBe(BYE);
  expect(back(3, 1).drawPositions).toEqual([3]);

  expect(tournamentEngine.setState(start).success).toBe(true);
  open();
  enter(source.matchUpId, { matchUpStatus: DOUBLE_DEFAULT }, withBye);
  checkChange(standing, expected, finish);
});

function checkChange(standing: ReturnType<typeof snapshot>, expected: unknown, finish: () => unknown) {
  const prior = snapshot();
  const changed = new Set<string>();
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_DRAW_DEFINITION]: () => changed.add('draw'),
      [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
        batch.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
    },
  });
  recorded.mockClear();
  old.mockClear();
  expect(finish()).toStrictEqual(expected);
  expectRestored(standing);
  expect(changed.has('draw')).toBe(true);
  for (const [key, { content }] of snapshot().entities) {
    if (key.startsWith('match ') && !isDeepStrictEqual(content, prior.entities.get(key)?.content))
      expect(changed.has(key.slice(6)), key).toBe(true);
  }
  expect(recorded).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
}

it('keeps the award that put a team into a later line when its opponent withdraws a walkover', () => {
  generate(FIRST_MATCH_LOSER_CONSOLATION);
  enter(main(1, 1).matchUpId, { matchUpStatus: RETIRED, winningSide: 1 });
  const source = main(1, 2).matchUpId;
  enter(source, { matchUpStatus: WALKOVER, winningSide: 1 }, carried);
  enter(main(2, 1).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, carried);
  const award = back(2, 1);
  enter(award.tieMatchUps[2].matchUpId, { winningSide: 2 }, carried);
  const correction = { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } };
  expectRefused(CANNOT_CHANGE_OUTCOME, () => {
    const answer = send(source, correction, { propagateExitStatus: false });
    expect(answer.context).toStrictEqual({
      currentMatchUpStatus: WALKOVER,
      blockingMatchUpId: award.matchUpId,
      matchUpStatus: DEFAULTED,
    });
    return answer;
  });
});

it('identifies both feeders when the other team place is closed after a double walkover', () => {
  generate(FIRST_MATCH_LOSER_CONSOLATION);
  const first = main(1, 1).matchUpId;
  const second = main(1, 2).matchUpId;
  enter(second, { matchUpStatus: DOUBLE_WALKOVER }, withBye);
  placeBye(3);
  const receiver = back(1, 1).matchUpId;
  const feeders = [first, second].sort().join(', ');
  expectRefused(INVALID_VALUES, () => {
    const answer = send(first, { matchUpStatus: WALKOVER, winningSide: 2 }, withBye);
    expect(answer.info).toBe(
      `The receiving feeder for matchUp ${receiver} cannot be verified. Incoming feeders: ${feeders}.`,
    );
    return answer;
  });
});

it('keeps a hand-placed bye on the losing team feed from the semifinal', () => {
  generate(FEED_IN_CHAMPIONSHIP_TO_SF, { participantsCount: 7 }, 135040192);
  enter(main(1, 4).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, carried);
  placeBye(1);
  enter(main(1, 3).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, carried);
  const receiver = back(2, 1).matchUpId;
  expectRefused(INVALID_VALUES, () => {
    const answer = send(main(2, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, carried);
    expect(answer.info).toBe(
      `A hand-placed BYE at draw position 1 blocks the losing team's exit into matchUp ${receiver}.`,
    );
    return answer;
  });
});

it('identifies both feeders when a double walkover becomes a walkover at the closed place', () => {
  generate(FIRST_MATCH_LOSER_CONSOLATION);
  const first = main(1, 1).matchUpId;
  const second = main(1, 2).matchUpId;
  enter(second, { matchUpStatus: DOUBLE_WALKOVER }, withBye);
  placeBye(3);
  enter(first, { matchUpStatus: DOUBLE_WALKOVER }, withBye);
  expectRefused(INVALID_VALUES, () => send(first, { matchUpStatus: WALKOVER, winningSide: 2 }, withBye));
});

it('keeps a scored line when a hand bye blocks the walkover', () => {
  generate(FEED_IN_CHAMPIONSHIP);
  const source = main(1, 1);
  enter(source.tieMatchUps[2].matchUpId, { winningSide: 1 }, withBye);
  enter(main(1, 2).matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, withBye);
  placeBye(4);
  expectRefused(INVALID_VALUES, () => send(source.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, withBye));
});

function teamThroughBye() {
  setClock(frozenInstant);
  generate(FIRST_ROUND_LOSER_CONSOLATION, { drawSize: 16, participantsCount: 12 }, 148230291);
  const start = structuredClone(storedRecord());
  const source = main(1, 5).matchUpId;
  const target = back(2, 2);
  const line = () => enter(target.tieMatchUps[2].matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
  const finish = () => {
    const { stack, ...answer } = send(
      source,
      { matchUpStatus: DEFAULTED, winningSide: 2 },
      { propagateExitStatus: false },
    );
    return answer;
  };
  return { start, source, line, finish };
}

it('retallies the played line when the loss passes a bye in place of a double walkover', () => {
  const { start, source, line, finish } = teamThroughBye();
  const expected = finish();
  expect(expected.success).toBe(true);
  line();
  const standing = snapshot();
  expect(back(2, 2)).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '0-1' } });
  expect(tournamentEngine.setState(start).success).toBe(true);
  enter(source, { matchUpStatus: DOUBLE_WALKOVER }, carried);
  // No team is there yet, so the line takes no walkover. A record an older version wrote can hold one.
  const lineId = back(2, 2).tieMatchUps[2].matchUpId;
  const walkover = { matchUpStatus: WALKOVER, winningSide: 2 };
  expect(send(lineId, walkover).error).toEqual(MISSING_ASSIGNMENTS);
  const record: any = structuredClone(storedRecord());
  const lines = record.events[0].drawDefinitions[0].structures.flatMap((structure: any) =>
    (structure.matchUps ?? []).flatMap((matchUp: any) => matchUp.tieMatchUps ?? []),
  );
  Object.assign(
    lines.find((each: any) => each.matchUpId === lineId),
    walkover,
  );
  expect(tournamentEngine.setState(record).success).toBe(true);
  expect(back(2, 2).matchUpStatus).toBe(WALKOVER);
  recorded.mockClear();
  old.mockClear();
  expect(finish()).toStrictEqual(expected);
  expect(recorded).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  const settled = back(2, 2);
  expect(settled).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '0-1' } });
  const before = standing.entities.get(`match ${settled.matchUpId}`)?.content as any;
  expect(settled.drawPositions).toStrictEqual(before?.drawPositions);
});

it('keeps the walkover from the opposite feeder when the other losing team arrives through a bye', () => {
  const { start, source, line, finish } = teamThroughBye();
  const feed = main(1, 7).matchUpId;
  const award = () => enter(feed, { matchUpStatus: WALKOVER, winningSide: 1 }, carried);
  award();
  line();
  old.mockClear();
  recorded.mockClear();
  const expected = finish();
  expect(expected.success).toBe(true);
  expect(old).not.toHaveBeenCalled();
  expect(recorded).not.toHaveBeenCalled();
  const standing = snapshot();
  expect(back(2, 2)).toMatchObject({
    matchUpStatus: WALKOVER,
    winningSide: 1,
    sideExitProvenance: { 2: { sourceMatchUpId: feed } },
  });
  expect(back(3, 1).drawPositions).toStrictEqual([5]);
  expect(tournamentEngine.setState(start).success).toBe(true);
  award();
  enter(source, { matchUpStatus: DOUBLE_WALKOVER }, carried);
  line();
  checkChange(standing, expected, finish);
});

for (const [drawType, start, end, exit, drawPosition, roundPosition, opposite, side] of [
  [COMPASS, 'East', 'West', DOUBLE_WALKOVER, 3, 4, 2, 1],
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 'Main', 'Consolation', DOUBLE_DEFAULT, 3, 2, 1, 1],
  [FEED_IN_CHAMPIONSHIP, 'Main', 'Consolation', DOUBLE_DEFAULT, 6, 4, 3, 2],
] as const) {
  it(`passes a held ${exit} beyond a hand bye when another match gets a line in ${drawType}`, () => {
    generate(drawType);
    enter(at(start, 1, roundPosition).matchUpId, { matchUpStatus: exit }, { propagateExitStatus: false });
    const { structureId } = at(end, 1, side);
    expect(tournamentEngine.assignDrawPositionBye({ drawId, structureId, drawPosition }).success).toBe(true);
    const target = at(end, 2, side);
    expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
    const source = at(start, 1, opposite);
    old.mockClear();
    recorded.mockClear();
    const result = send(source.tieMatchUps[1].matchUpId, { winningSide: 1 }, carried);
    expect(result.success).toBe(true);
    expect(at(start, 1, opposite).score?.scoreStringSide1).toBe('1-0');
    expect(at(end, 2, side).matchUpStatus).toBe(exit === DOUBLE_WALKOVER ? WALKOVER : DEFAULTED);
    expect(at(end, 2, side).winningSide).toBeUndefined();
    expect(old).not.toHaveBeenCalled();
    expect(recorded).not.toHaveBeenCalled();
  });
}

for (const viaLine of [true, false]) {
  it(`protects the final entered beyond a hand bye when the ${viaLine ? 'line' : 'match'} decides the loser`, () => {
    generate(FIRST_MATCH_LOSER_CONSOLATION, { participantsCount: 6 }, 154760108);
    const rules = { policyDefinitions: withBye.policyDefinitions };
    const noCarry = { ...rules, propagateExitStatus: false };
    enter(main(1, 3).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, withBye);
    enter(main(2, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, noCarry);
    placeBye(1);
    enter(main(1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, rules);
    const final = back(3, 1);
    enter(final.matchUpId, { matchUpStatus: RETIRED, winningSide: 2 }, noCarry);
    const source = main(2, 1);
    if (viaLine) enter(source.tieMatchUps[1].matchUpId, { winningSide: 2 }, rules);
    const id = viaLine ? source.tieMatchUps[0].matchUpId : source.matchUpId;
    expectRefused(RESULTS_DOWNSTREAM, () => {
      const answer = send(id, { winningSide: 2 }, { ...noCarry, ...(!viaLine && { disableAutoCalc: true }) });
      expect(answer.context).toStrictEqual({ blockingMatchUpId: final.matchUpId });
      return answer;
    });
  });
}

it('refuses a team correction into two closed places just as on a fresh draw', () => {
  generate(FEED_IN_CHAMPIONSHIP_TO_SF, { participantsCount: 5 }, 164820390);
  placeBye(4);
  const source = main(1, 2);
  const award = () =>
    send(source.matchUpId, { winningSide: 2 }, { disableAutoCalc: true, policyDefinitions: withBye.policyDefinitions });
  const { stack, ...fresh } = award();
  expect(fresh.error).toStrictEqual(DRAW_POSITION_OCCUPIED);
  enter(source.tieMatchUps[2].matchUpId, { winningSide: 1 }, withBye);
  enter(source.tieMatchUps[0].matchUpId, { winningSide: 1 }, { policyDefinitions: withBye.policyDefinitions });
  expect(main(1, 2).winningSide).toBe(1);
  recorded.mockClear();
  expectRefused(DRAW_POSITION_OCCUPIED, () => {
    const { stack, ...answer } = award();
    expect(answer).toStrictEqual(fresh);
    return answer;
  });
});

it('refuses a carried result for the same winner when both places are closed', () => {
  generate(FIRST_ROUND_LOSER_CONSOLATION, { participantsCount: 7 }, 172030218);
  placeBye(2);
  const source = main(1, 2);
  const award = () => send(source.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, withBye);
  const { stack, ...fresh } = award();
  expect(fresh.error).toStrictEqual(DRAW_POSITION_OCCUPIED);
  enter(source.tieMatchUps[0].matchUpId, { winningSide: 2 }, withBye);
  enter(source.tieMatchUps[1].matchUpId, { winningSide: 2 }, { ...withBye, propagateExitStatus: false });
  expect(main(1, 2).winningSide).toBe(2);
  recorded.mockClear();
  expectRefused(DRAW_POSITION_OCCUPIED, () => {
    const { stack, ...answer } = award();
    expect(answer).toStrictEqual(fresh);
    return answer;
  });
});

it('advances the default winner through a reservation into a final already holding a bye', () => {
  setClock(frozenInstant);
  generate(FIRST_MATCH_LOSER_CONSOLATION, { participantsCount: 7 }, 172030099);
  const start = structuredClone(storedRecord());
  const other = main(1, 4);
  const source = main(1, 3);
  const lines = () => {
    enter(other.tieMatchUps[0].matchUpId, { winningSide: 1 }, { policyDefinitions: withBye.policyDefinitions });
    enter(other.tieMatchUps[2].matchUpId, { winningSide: 1 }, withBye);
  };
  const close = () => enter(main(1, 2).matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, withBye);
  const play = () => enter(source.tieMatchUps[2].matchUpId, { winningSide: 1 }, withBye);
  const finish = () => {
    const { stack, ...answer } = send(source.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 }, withBye);
    return answer;
  };
  lines();
  play();
  const expected = finish();
  expect(expected.success).toBe(true);
  close();
  const standing = snapshot();
  expect(back(3, 1).drawPositions).toStrictEqual([1, 6]);
  expect(tournamentEngine.setState(start).success).toBe(true);
  lines();
  close();
  play();
  checkChange(standing, expected, finish);
});

for (const lineUps of [false, true]) {
  it(`keeps the reservation and sends its opponent on when a default reverses a result decided by lines ${lineUps ? 'with' : 'without'} line-ups`, () => {
    setClock(frozenInstant);
    generate(FIRST_MATCH_LOSER_CONSOLATION);
    if (lineUps) generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true });
    const start = structuredClone(storedRecord());
    const other = main(1, 4);
    const source = main(1, 3);
    const open = () =>
      enter(other.tieMatchUps[1].matchUpId, { winningSide: 1 }, { ...withBye, propagateExitStatus: false });
    const startSource = () => enter(source.tieMatchUps[0].matchUpId, { winningSide: 2 }, withBye);
    const decide = () => enter(other.tieMatchUps[0].matchUpId, { winningSide: 1 }, withBye);
    const play = () => enter(source.tieMatchUps[2].matchUpId, { winningSide: 2 }, withBye);
    const finish = () => {
      const { stack, ...answer } = send(source.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, withBye);
      return answer;
    };
    open();
    if (lineUps) decide();
    startSource();
    play();
    const expected = finish();
    expect(expected.success).toBe(true);
    if (!lineUps) decide();
    const standing = snapshot();
    expect(back(3, 1).drawPositions).toStrictEqual([6]);
    expect(tournamentEngine.setState(start).success).toBe(true);
    open();
    startSource();
    decide();
    play();
    checkChange(standing, expected, finish);
    if (lineUps) {
      const awarded = stored(back(1, 2).matchUpId).sides?.[1].lineUp;
      expect(awarded?.length).toBeGreaterThan(0);
      for (const match of [back(2, 2), back(3, 1)])
        expect(stored(match.matchUpId).sides?.[1].lineUp).toStrictEqual(awarded);
    }
  });
}
