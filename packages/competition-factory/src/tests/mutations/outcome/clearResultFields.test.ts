import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { TOPICS, won } from '@Tests/testHarness/outcome/directionFixtures';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import {
  attemptClear,
  clear,
  draw,
  drawId,
  expectRestored,
  frozenInstant,
  retainEnteredLineUps,
  snapshot,
  stored,
} from './clearRecord';

// constants and types
import type { MatchUp, SideExitProvenance } from '@Types/tournamentTypes';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { LINEUPS } from '@Constants/extensionConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  ABANDONED,
  AWAITING_RESULT,
  BYE,
  CANCELLED,
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  INCOMPLETE,
  NOT_PLAYED,
  RETIRED,
  SUSPENDED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const games = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
const completed: MatchUpOutcome = {
  matchUpStatus: COMPLETED,
  winningSide: 1,
  score: { sets: [1, 2].map((setNumber) => ({ setNumber, side1Score: 6, side2Score: 3, winningSide: 1 })) },
};
const outcomes: MatchUpOutcome[] = [
  completed,
  { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } },
  { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' }, score: games },
  { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } },
  { matchUpStatus: DEFAULTED, winningSide: 1, score: games },
  { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } },
  { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } },
  { matchUpStatus: ABANDONED, matchUpStatusCode: 'X1' },
  { matchUpStatus: AWAITING_RESULT },
  { matchUpStatus: IN_PROGRESS, score: games },
  { matchUpStatus: INCOMPLETE, score: games },
  { matchUpStatus: SUSPENDED, score: games },
  { matchUpStatus: CANCELLED },
  { matchUpStatus: NOT_PLAYED },
];

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome) });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  const written = stored(matchUpId);
  expect(written.matchUpStatus).toBe(outcome.matchUpStatus);
  if (outcome.matchUpStatusCode) expect(written.matchUpStatusCode).toBe(outcome.matchUpStatusCode);
  if (outcome.sideStatusCodes) expect(written.sideStatusCodes).toStrictEqual(outcome.sideStatusCodes);
  return written;
}

function remove(matchUpId: string, outcome: object = clear) {
  const result = attemptClear(matchUpId, false, outcome);
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  const match = stored(matchUpId);
  for (const key of ['score', 'winningSide', 'matchUpStatusCode', 'sideStatusCodes']) {
    expect(Object.hasOwn(match, key), key).toBe(false);
  }
}

function reserveCourt(matchUpId: string, scheduledDate?: string) {
  const court = defined(engine.getVenuesAndCourts().courts[0]);
  const schedule = { ...(scheduledDate && { scheduledDate }), scheduledTime: '10:00', courtId: court.courtId };
  const result = engine.addMatchUpScheduleItems({ drawId, matchUpId, schedule });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  expect(stored(matchUpId).schedule).toMatchObject(schedule);
}

function final(arrival?: 0 | 1) {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4 }],
      startDate: '2026-05-01',
      venueProfiles: [{ courtsCount: 1 }],
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  const structure = defined(draw().structures?.[0]);
  const feeders = defined(matchUpsOf(structure)).filter((m) => m.roundNumber === 1);
  const receipt = (index: number): SideExitProvenance => {
    const sourceMatchUpId = feeders[index].matchUpId;
    return {
      [feederReceiptKey('winner', structure.structureId, sourceMatchUpId)]: {
        previousMatchUpStatus: COMPLETED,
        sourceMatchUpId,
      },
    };
  };
  const matchUpId = defined(feeders[0].winnerMatchUpId);
  // An exit before the second arrival leaves a placement receipt, without an award.
  const last = arrival ?? 1;
  enter(feeders[1 - last].matchUpId, completed);
  const notes = 'Court reserved';
  const pending = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome: { matchUpStatus: arrival === undefined ? TO_BE_PLAYED : WALKOVER },
    propagateExitStatus: true,
    notes,
  });
  expect(pending.success, JSON.stringify(pending.error)).toBe(true);
  expect(stored(matchUpId).winningSide).toBeUndefined();
  enter(feeders[last].matchUpId, completed);
  expect(stored(matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  if (arrival !== undefined) expect(stored(matchUpId).sideExitProvenance).toStrictEqual(receipt(arrival));
  const matchUpFormat = 'SET3-S:6/TB7';
  expect(engine.setMatchUpFormat({ drawId, matchUpId, matchUpFormat }).success).toBe(true);
  expect(stored(matchUpId)).toMatchObject({ matchUpFormat, notes });
  reserveCourt(matchUpId, '2026-05-01');
  return { matchUpId, receipt };
}

function team() {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 2, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
      venueProfiles: [{ courtsCount: 1 }],
      startDate: '2026-05-01',
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const dual = defined(matchUpsOf(draw().structures?.[0])?.[0]);
  expect(Object.hasOwn(dual, 'score')).toBe(false);
  const ids = defined(dual.tieMatchUps).map((m) => m.matchUpId);
  expect(ids).toHaveLength(3);
  return { id: dual.matchUpId, ids };
}

describe.each(['planner', 'previous'] as const)('clear a result with the %s writer', (writer) => {
  beforeEach(() => {
    setClock(frozenInstant);
    if (writer === 'previous') vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
  });

  it.each(['format', 'omitted score', 'games'] as const)(
    'retains the applicable games without a status (%s)',
    (kind) => {
      const { matchUpId } = final();
      const before = structuredClone(defined(enter(matchUpId, completed).score));
      const params = { drawId, matchUpId };
      const outcome = { score: kind === 'games' ? structuredClone(games) : undefined, winningSide: undefined };
      const result =
        kind === 'format'
          ? engine.setMatchUpStatus({ ...params, matchUpFormat: 'SET3-S:6/TB7' })
          : engine.setMatchUpStatus({ ...params, outcome, disableScoreValidation: kind === 'games' });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
      const match = stored(matchUpId);
      expect(match.matchUpStatus).toBe(IN_PROGRESS);
      expect(Object.hasOwn(match, 'winningSide')).toBe(false);
      if (kind === 'games') expect(match.score?.sets).toStrictEqual(games.sets);
      else expect(match.score).toStrictEqual(before);
    },
  );

  describe.each([
    ['single final', 1],
    ['beside a structural BYE', 1],
    ['beside a structural BYE', 2],
  ] as const)('played match %s, side %i won', (path, winningSide) => {
    it.each([
      [DOUBLE_WALKOVER, false],
      [DOUBLE_WALKOVER, true],
      [DOUBLE_DEFAULT, false],
      [DOUBLE_DEFAULT, true],
    ] as const)('replaces the winner with %s, empty sets submitted %s', (matchUpStatus, empty) => {
      const linked = path !== 'single final';
      const profile = linked
        ? { drawId, drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 3 }
        : { drawId, drawSize: 2 };
      expect(
        mocks.generateTournamentRecord({
          drawProfiles: [profile],
          nonRandom: 1,
          setState: true,
        }).success,
      ).toBe(true);
      const policyDefinitions = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
      expect(engine.attachPolicies({ policyDefinitions }).success).toBe(true);
      const main = defined(draw().structures?.find((s) => s.structureName === 'Main'));
      const { matchUpId } = defined(
        matchUpsOf(main)?.find((m) => m.roundNumber === (linked ? 2 : 1) && m.roundPosition === 1),
      );
      const initial = structuredClone(storedRecord());
      const outcome = won(winningSide);
      expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
      const before = structuredClone(defined(stored(matchUpId).score));
      expect(before.sets).toHaveLength(2);
      const recorder = vi.spyOn(recording, 'recordWholeCall');
      const state = vi.spyOn(stateWriter, 'setMatchUpState');
      setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => undefined])) });
      const match = enter(matchUpId, { matchUpStatus, ...(empty && { score: { sets: [] } }) });
      if (writer === 'previous') expect(state).toHaveBeenCalled();
      else {
        expect(state).not.toHaveBeenCalled();
        if (linked) expect(recorder).not.toHaveBeenCalled();
      }
      expect(Object.hasOwn(match, 'winningSide')).toBe(false);
      // A default after play keeps the games unless an empty score replaces them.
      if (matchUpStatus === DOUBLE_DEFAULT && !empty) expect(match.score).toStrictEqual(before);
      else {
        expect(match.score?.sets ?? []).toStrictEqual([]);
        expect(match.score?.scoreStringSide1 || '').toBe('');
        expect(match.score?.scoreStringSide2 || '').toBe('');
      }
      if (writer === 'planner' && linked && empty) {
        expect(Object.hasOwn(match, 'score')).toBe(false);
        const actual = snapshot().record;
        expect(engine.setState(initial, false).success).toBe(true);
        enter(matchUpId, { matchUpStatus });
        const fresh = snapshot().record;
        // Direct entry can leave an own undefined key on its propagated BYE.
        // The correction must remove the former participant altogether.
        const propagated = (record: typeof fresh) =>
          record.events?.[0].drawDefinitions?.[0].structures
            ?.flatMap((s) => ('positionAssignments' in s ? (s.positionAssignments ?? []) : []))
            .filter((seat) => seat.byeFromPropagation);
        const seat = defined(propagated(fresh)?.[0]);
        expect(seat.participantId).toBeUndefined();
        delete seat.participantId;
        expect(Object.hasOwn(defined(propagated(actual)?.[0]), 'participantId')).toBe(false);
        expect(actual).toStrictEqual(fresh);
      }
    });
  });

  it('deletes only the unset line-up when clearing a played dual', () => {
    const { id, ids } = team();
    for (const line of ids.slice(0, 2)) enter(line, { matchUpStatus: WALKOVER, winningSide: 1 });
    const sides = defined(stored(id).sides);
    const assigned = structuredClone(defined(sides[1].lineUp));
    sides[0].lineUp = undefined;
    expect(Object.hasOwn(sides[0], 'lineUp')).toBe(true);
    remove(id);
    const after = defined(stored(id).sides);
    expect(Object.hasOwn(after[0], 'lineUp')).toBe(false);
    expect(after[1].lineUp).toStrictEqual(assigned);
  });

  describe.each([undefined, 0, 1] as const)('arrival receipt from feeder %s', (arrival) => {
    it.each(outcomes)('$matchUpStatus returns to the stored record ($score)', (outcome) => {
      const { matchUpId, receipt } = final(arrival);
      if (arrival !== undefined) expect(stored(matchUpId).sideExitProvenance).toStrictEqual(receipt(arrival));
      const expected = snapshot();
      const prior = defined(expected.entities.get('match ' + matchUpId)).content as MatchUp;
      const recorder = vi.spyOn(recording, 'recordWholeCall');
      const written = enter(matchUpId, outcome);
      expect(written.sideExitProvenance).toStrictEqual(prior.sideExitProvenance);
      const state = vi.spyOn(stateWriter, 'setMatchUpState');
      remove(matchUpId);
      // NOT_PLAYED still needs the separate local-status route on entry. Clearing it preserves this receipt too.
      if (writer === 'planner' && arrival !== undefined)
        expect(recorder).toHaveBeenCalledTimes(outcome.matchUpStatus === NOT_PLAYED ? 1 : 0);
      if (arrival === undefined && outcome.matchUpStatus === COMPLETED) {
        if (writer === 'previous') expect(state).toHaveBeenCalled();
        else expect(state).not.toHaveBeenCalled();
      }
      expectRestored(expected);
    });
  });

  it.each([
    [DOUBLE_WALKOVER, WALKOVER],
    [DOUBLE_DEFAULT, DEFAULTED],
  ] as const)('restores the pending %s when the other feeder is cleared', (matchUpStatus, pending) => {
    expect(
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawId, drawSize: 4 }],
        policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
        nonRandom: 1,
        setState: true,
      }).success,
    ).toBe(true);
    const structure = defined(draw().structures?.[0]);
    const [source, arrival] = defined(matchUpsOf(structure)).filter((m) => m.roundNumber === 1);
    const finalId = defined(source.winnerMatchUpId);
    const before = snapshot();
    enter(source.matchUpId, { matchUpStatus });
    const waiting = snapshot();
    const final = stored(finalId);
    const waitingScore = structuredClone(final.score);
    expect(final.matchUpStatus).toBe(pending);
    expect(Object.hasOwn(final, 'winningSide')).toBe(false);
    expect(
      final.sideExitProvenance?.[feederReceiptKey('winner', structure.structureId, source.matchUpId)],
    ).toMatchObject({
      sourceMatchUpId: source.matchUpId,
      previousMatchUpStatus: matchUpStatus,
      matchUpStatus: pending,
    });

    for (const sourceFirst of [true, false]) {
      enter(arrival.matchUpId, completed);
      if (sourceFirst) {
        expect(stored(finalId).score, 'pending score at arrival').toStrictEqual(waitingScore);
      } else enter(source.matchUpId, { matchUpStatus });
      expect(stored(finalId).winningSide).toBeDefined();
      remove(arrival.matchUpId);
      expectRestored(waiting);
      remove(source.matchUpId);
      expectRestored(before);
    }
  });

  it('keeps a BYE and the position it sent on when a result beside it is cleared', () => {
    expect(
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawId, drawSize: 4, participantsCount: 3 }],
        nonRandom: 1,
        setState: true,
      }).success,
    ).toBe(true);
    const matches = defined(matchUpsOf(draw().structures?.[0]));
    const bye = defined(matches.find((m) => m.matchUpStatus === BYE));
    const other = defined(matches.find((m) => m.roundNumber === 1 && m.matchUpId !== bye.matchUpId));
    const finalId = defined(bye.winnerMatchUpId);
    expect(stored(finalId).drawPositions?.filter(Boolean)).toHaveLength(1);
    const before = snapshot();
    enter(other.matchUpId, completed);
    expect(stored(finalId).drawPositions?.filter(Boolean)).toHaveLength(2);
    remove(other.matchUpId);
    expectRestored(before);
  });

  it.each(['line', 'dual'] as const)('clears a TEAM %s, keeping line-ups and schedules', (target) => {
    const { id, ids } = team();
    reserveCourt(ids[0], '2026-05-01');
    const before = snapshot();
    enter(ids[0], {
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { sets: [{ setNumber: 1, side1Score: 8, side2Score: 3, winningSide: 1 }] },
    });
    expect(stored(id).score).toBeDefined();
    retainEnteredLineUps(before, 1);
    if (target === 'line') remove(ids[0]);
    else {
      enter(ids[1], { matchUpStatus: WALKOVER, winningSide: 1 });
      expect(stored(id).winningSide).toBe(1);
      enter(ids[2], { matchUpStatus: DEAD_RUBBER });
      remove(id, { matchUpStatus: TO_BE_PLAYED });
    }
    for (const matchUpId of [id, ...ids]) expect(Object.hasOwn(stored(matchUpId), 'score')).toBe(false);
    expectRestored(before);
  });

  it.each(['line', 'dual'] as const)('does not choose players when clearing an empty TEAM %s', (target) => {
    const { id, ids } = team();
    const before = structuredClone(stored(id).sides);
    expect(before).toStrictEqual([{ sideNumber: 1 }, { sideNumber: 2 }]);
    const moved: string[] = [];
    const isLine = target === 'line';
    const result = attemptClear(isLine ? ids[0] : id, false, clear, moved);
    expect(result.success).toBe(true);
    const targets = [drawId, 'Main', '1/1', ...(isLine ? ['line 1'] : [])];
    const source = isLine ? 'line 1' : '1/1';
    expect(moved).toStrictEqual(targets.map((name) => `${source} ${TO_BE_PLAYED} to ${name}`));
    expect(stored(id).sides).toStrictEqual(before);
  });

  it.each(['line', 'dual'] as const)('preserves the players a director assigned when clearing a TEAM %s', (target) => {
    const { id, ids } = team();
    const reference = defined(firstClassOrExtension({ element: draw(), attribute: 'lineUps', name: LINEUPS }));
    const dual = defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps?.find((m) => m.matchUpId === id));
    const lineUps = defined(dual.sides).map((side) => structuredClone(reference[defined(side.participantId)]));
    expect(engine.applyLineUps({ drawId, matchUpId: id, lineUps }).success).toBe(true);
    const assigned = structuredClone(stored(id).sides?.map((side) => side.lineUp));
    expect(assigned).toStrictEqual(lineUps);
    enter(ids[0], { matchUpStatus: WALKOVER, winningSide: 1 });
    const entered = structuredClone(stored(id).sides);
    remove(target === 'line' ? ids[0] : id);
    expect(stored(id).sides?.map((side) => side.lineUp)).toStrictEqual(assigned);
    expect(stored(id).sides).toStrictEqual(entered);
  });

  it('retains a separate tie format on a dual after a direct clear', () => {
    const { id, ids } = team();
    enter(ids[0], { matchUpStatus: WALKOVER, winningSide: 1 });
    const ownFormat = { ...defined(stored(id).tieFormat), tieFormatName: 'Local format' };
    stored(id).tieFormat = structuredClone(ownFormat);
    remove(id);
    expect(stored(id).tieFormat).toStrictEqual(ownFormat);
  });

  it('clears a dead rubber on its own after the dual is decided', () => {
    const { ids } = team();
    for (const id of ids.slice(0, 2)) enter(id, { matchUpStatus: WALKOVER, winningSide: 1 });
    const before = snapshot();
    enter(ids[2], { matchUpStatus: DEAD_RUBBER });
    remove(ids[2]);
    expectRestored(before);
  });
});
