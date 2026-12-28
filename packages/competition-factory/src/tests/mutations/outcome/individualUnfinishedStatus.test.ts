import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { draw, drawId, expectRestored, frozenInstant, snapshot, stored } from './clearRecord';

// constants and types
import {
  TO_BE_PLAYED,
  ABANDONED,
  CANCELLED,
  INCOMPLETE,
  DEFAULTED,
  RETIRED,
  WALKOVER,
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
} from '@Constants/matchUpStatusConstants';
import {
  CANNOT_CHANGE_WINNING_SIDE,
  INCOMPATIBLE_MATCHUP_STATUS,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_ROUND_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const results: MatchUpOutcome[] = [
  { matchUpStatus: WALKOVER, winningSide: 1 },
  { matchUpStatus: RETIRED, winningSide: 2 },
  { matchUpStatus: DEFAULTED, winningSide: 1 },
  { matchUpStatus: DOUBLE_DEFAULT },
  { matchUpStatus: DOUBLE_WALKOVER },
];

for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const { status, final, played } of [
    { status: INCOMPLETE, final: false, played: false },
    { status: CANCELLED, final: false, played: false },
    { status: ABANDONED, final: false, played: false },
    { status: INCOMPLETE, final: true, played: false },
    { status: CANCELLED, final: true, played: false },
    { status: INCOMPLETE, final: false, played: true },
  ] as const) {
    it.each(results)(
      `${eventType} places a $matchUpStatus after ${status}, final ${final}, points played ${played}`,
      (outcome) => {
        setClock(frozenInstant);
        const reserved = !final && status === CANCELLED;
        const drawProfiles = [
          {
            drawId,
            eventType,
            drawType: final ? SINGLE_ELIMINATION : FIRST_ROUND_LOSER_CONSOLATION,
            drawSize: final ? 4 : 16,
            ...(reserved && { participantsCount: 12 }),
          },
        ];
        expect(
          mocks.generateTournamentRecord({ drawProfiles, nonRandom: reserved ? 79000196 : 316, setState: true })
            .success,
        ).toBe(true);
        if (final)
          for (const { matchUpId, roundNumber } of matchUpsOf(draw().structures![0])!) {
            if (roundNumber === 1)
              expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
          }
        const original = structuredClone(storedRecord());
        const match = matchUpsOf(draw().structures![0])!.find((m) =>
          final ? m.roundNumber === 2 : m.roundNumber === 1 && m.roundPosition === (reserved ? 2 : 8),
        )!;
        const { matchUpId } = match;
        const enter = (result: MatchUpOutcome, opening = false) => {
          const { stack, ...response } = engine.setMatchUpStatus({
            drawId,
            matchUpId,
            outcome: structuredClone(result),
            policyDefinitions: { progression: { doubleExitPropagateBye: status === INCOMPLETE || reserved } },
            ...((!reserved || opening) && { propagateExitStatus: reserved }),
          });
          expect(response.success, JSON.stringify(response.error)).toBe(true);
          return response;
        };
        const score = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
        const resets = outcome.matchUpStatus === WALKOVER || !outcome.winningSide;
        const expected = enter(played && !resets ? { ...outcome, score } : outcome);
        const standing = snapshot().record;
        expect(engine.setState(structuredClone(original)).success).toBe(true);
        const pending: MatchUpOutcome = {
          matchUpStatus: status,
          ...(!reserved && { matchUpStatusCode: 'OA' }),
          ...(played && { score }),
        };
        enter(pending, true);
        if (played) expect(stored(matchUpId).score?.scoreStringSide1).toBe('3-1');
        expect(stored(matchUpId).matchUpStatus).toBe(status);
        if (!reserved) expect(stored(matchUpId).matchUpStatusCode).toBe('OA');
        expect(stored(matchUpId)).not.toHaveProperty('winningSide');
        const changes = new Set<string>();
        let announced = false;
        deleteNotices();
        setSubscriptions({
          subscriptions: {
            [MODIFY_DRAW_DEFINITION]: () => {
              announced = true;
            },
            [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
              batch.forEach(({ matchUp }) => changes.add(matchUp.matchUpId)),
          },
        });
        const old = vi.spyOn(writer, 'setMatchUpState');
        const copied = vi.spyOn(recording, 'recordWholeCall');
        expect(enter(outcome)).toStrictEqual(expected);
        expect(stored(matchUpId)).not.toHaveProperty('matchUpStatusCode');
        expect(announced).toBe(true);
        expect(changes.has(matchUpId)).toBe(true);
        expect(snapshot().record).toStrictEqual(standing);
        expect(copied).not.toHaveBeenCalled();
        expect(old).not.toHaveBeenCalled();
      },
    );
  }
}

// A cancellation belongs to these players. It stays only while both places stay the same.
for (const eventType of [SINGLES, DOUBLES] as const) {
  for (const status of [CANCELLED, ABANDONED, INCOMPLETE] as const) {
    it.each<{ change: string; outcome: MatchUpOutcome }>([
      { change: 'clear', outcome: { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true } },
      { change: 'same winner', outcome: { matchUpStatus: RETIRED, winningSide: 1 } },
      { change: 'other winner', outcome: { winningSide: 2 } },
      { change: 'double default', outcome: { matchUpStatus: DOUBLE_DEFAULT } },
      ...(status === INCOMPLETE
        ? []
        : ([CANCELLED, ABANDONED] as const).map((matchUpStatus): { change: string; outcome: MatchUpOutcome } => ({
            change: matchUpStatus,
            outcome: { matchUpStatus },
          }))),
    ])(`${eventType} $change before a ${status} final`, ({ outcome, change }) => {
      setClock(frozenInstant);
      const drawProfiles = [{ drawId, drawType: SINGLE_ELIMINATION, drawSize: 4, eventType }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 1, setState: true }).success).toBe(true);
      const start = structuredClone(storedRecord());
      const matches = matchUpsOf(draw().structures![0])!;
      const source = matches.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!.matchUpId;
      const final = matches.find((m) => m.roundNumber === 2)!.matchUpId;
      const enter = (matchUpId: string, result: MatchUpOutcome) => {
        const { stack, ...answer } = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(result) });
        expect(answer.success, JSON.stringify(answer.error)).toBe(true);
        return answer;
      };
      const other = matches.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!.matchUpId;
      if (status === INCOMPLETE) enter(other, { winningSide: 1 });
      const pending: MatchUpOutcome = { matchUpStatus: status, matchUpStatusCode: 'OA' };
      const initial: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
      const held = status === INCOMPLETE && change !== 'same winner';
      const answer = held || change === 'clear' ? undefined : enter(source, outcome);
      if (change === 'same winner') enter(final, pending);
      const standing = snapshot();
      expect(engine.setState(structuredClone(start)).success).toBe(true);
      if (status === INCOMPLETE) enter(other, { winningSide: 1 });
      enter(source, initial);
      enter(final, pending);
      expect(stored(final)).toMatchObject({ ...pending, drawPositions: status === INCOMPLETE ? [1, 3] : [1] });
      const changes = new Set<string>();
      deleteNotices();
      setSubscriptions({
        subscriptions: {
          [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
            batch.forEach(({ matchUp }) => changes.add(matchUp.matchUpId)),
        },
      });
      const old = vi.spyOn(writer, 'setMatchUpState');
      const copied = vi.spyOn(recording, 'recordWholeCall');
      if (held) {
        const before = structuredClone(storedRecord());
        const actual = engine.setMatchUpStatus({ drawId, matchUpId: source, outcome });
        const errors: Record<string, { message: string; code: string }> = {
          clear: RESULTS_DOWNSTREAM,
          'other winner': CANNOT_CHANGE_WINNING_SIDE,
          'double default': INCOMPATIBLE_MATCHUP_STATUS,
        };
        expect(actual.error).toStrictEqual(errors[change]);
        if (change === 'clear') expect(actual.context).toStrictEqual({ blockingMatchUpId: final });
        if (change === 'other winner')
          expect(actual.context).toMatchObject({ winningSide: 2, matchUp: { matchUpId: source } });
        expect(storedRecord()).toStrictEqual(before);
        expect(changes.size).toBe(0);
        expect(copied).not.toHaveBeenCalled();
        expect(old).not.toHaveBeenCalled();
        return;
      }
      const actual = enter(source, outcome);
      if (status === INCOMPLETE) expect(actual).toStrictEqual({ success: true });
      else if (answer) expect(actual).toStrictEqual(answer);
      expect(changes.has(source)).toBe(true);
      if (change !== 'same winner') expect(changes.has(final)).toBe(true);
      // Calling off a fresh match writes blank strings. Removing an existing winner
      // leaves the score absent when the exit being removed had no points.
      if (change === CANCELLED) {
        const fresh = standing.entities.get('match ' + source)!.content as MatchUp;
        expect(fresh.score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
        expect(stored(source)).not.toHaveProperty('score');
        delete fresh.score;
      }
      expectRestored(standing);
      expect(copied).not.toHaveBeenCalled();
      expect(old).not.toHaveBeenCalled();
    });
  }
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it.each([false, true])(`${eventType} clears the loser past a BYE, winner also called off %s`, (both) => {
    setClock(frozenInstant);
    const drawProfiles = [{ drawId, drawType: COMPASS, drawSize: 8, participantsCount: 6, eventType }];
    expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 83000939, setState: true }).success).toBe(true);
    const original = snapshot();
    const get = (name: string, round: number, pos: number) =>
      matchUpsOf(draw().structures!.find((s) => s.structureName === name)!)!.find(
        (m) => m.roundNumber === round && m.roundPosition === pos,
      )!.matchUpId;
    const source = get('East', 1, 3);
    const receiver = get('West', 2, 1);
    const winner = get('East', 2, 2);
    const enter = (matchUpId: string, outcome: MatchUpOutcome) => {
      const { stack, ...answer } = engine.setMatchUpStatus({
        drawId,
        matchUpId,
        outcome,
        propagateExitStatus: false,
        policyDefinitions: { progression: { doubleExitPropagateBye: true } },
      });
      expect(answer.success, JSON.stringify(answer.error)).toBe(true);
      return answer;
    };
    enter(source, { winningSide: 1 });
    if (both) enter(winner, { matchUpStatus: ABANDONED });
    enter(receiver, { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' });
    expect(stored(receiver)).toMatchObject({ matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' });
    const changes = new Set<string>();
    deleteNotices();
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
          batch.forEach(({ matchUp }) => changes.add(matchUp.matchUpId)),
      },
    });
    const old = vi.spyOn(writer, 'setMatchUpState');
    const copied = vi.spyOn(recording, 'recordWholeCall');
    const answer = enter(source, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true });
    expect(answer.success).toBe(true);
    expectRestored(original);
    for (const [name, id] of Object.entries({ source, receiver, winner })) expect(changes.has(id), name).toBe(true);
    expect(copied).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
  });
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it(`${eventType} keeps the cancellation when only the loser's path changes`, () => {
    setClock(frozenInstant);
    const drawProfiles = [
      { drawId, drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 16, participantsCount: 13, eventType },
    ];
    expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 83000129, setState: true }).success).toBe(true);
    const start = structuredClone(storedRecord());
    const main = matchUpsOf(draw().structures![0])!;
    const source = main.find((m) => m.roundNumber === 1 && m.roundPosition === 7)!.matchUpId;
    const receiver = main.find((m) => m.roundNumber === 2 && m.roundPosition === 4)!.matchUpId;
    const enter = (matchUpId: string, outcome: MatchUpOutcome) => {
      const { stack, ...answer } = engine.setMatchUpStatus({
        drawId,
        matchUpId,
        outcome: structuredClone(outcome),
        propagateExitStatus: true,
        policyDefinitions: { progression: { doubleExitPropagateBye: true } },
      });
      expect(answer.success, JSON.stringify(answer.error)).toBe(true);
      return answer;
    };
    const win: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } };
    const pending: MatchUpOutcome = { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' };
    const answer = enter(source, win);
    enter(receiver, pending);
    const standing = snapshot();
    expect(engine.setState(start).success).toBe(true);
    enter(source, { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
    enter(receiver, pending);
    const held = structuredClone(stored(receiver));
    const changed = new Set<string>();
    deleteNotices();
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
          batch.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
      },
    });
    const old = vi.spyOn(writer, 'setMatchUpState');
    const copied = vi.spyOn(recording, 'recordWholeCall');
    expect(enter(source, win)).toStrictEqual(answer);
    expect(changed.has(source)).toBe(true);
    expect(stored(receiver)).toStrictEqual(held);
    expectRestored(standing);
    expect(copied).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
  });
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it.each([false, true])(
    `${eventType} replaces a cancelled match and creates the onward BYE, opposite double default %s`,
    (opposite) => {
      setClock(frozenInstant);
      const drawProfiles = [{ drawId, drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, eventType }];
      expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom: 83000816, setState: true }).success).toBe(true);
      const start = structuredClone(storedRecord());
      const [main, consolation] = draw().structures!;
      const source = matchUpsOf(main)!.find((m) => m.roundNumber === 1 && m.roundPosition === 4)!.matchUpId;
      const receiver = matchUpsOf(consolation)!.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!.matchUpId;
      const enter = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) => {
        const { stack, ...answer } = engine.setMatchUpStatus({
          drawId,
          matchUpId,
          outcome,
          ...(propagateExitStatus !== undefined && { propagateExitStatus }),
          policyDefinitions: { progression: { doubleExitPropagateBye: false } },
        });
        expect(answer.success, JSON.stringify(answer.error)).toBe(true);
        return answer;
      };
      const match = (round: number, pos: number) =>
        matchUpsOf(main)!.find((m) => m.roundNumber === round && m.roundPosition === pos)!.matchUpId;
      const otherPlayers = () => {
        if (!opposite) return;
        enter(match(1, 1), { matchUpStatus: WALKOVER, winningSide: 1 });
        enter(match(1, 2), { winningSide: 2 }, false);
        enter(match(1, 3), { winningSide: 1 }, false);
      };
      otherPlayers();
      if (opposite) enter(match(2, 1), { matchUpStatus: DOUBLE_DEFAULT });
      const answer = enter(source, { matchUpStatus: DOUBLE_WALKOVER });
      const standing = snapshot();
      const seat = positionAssignmentsOf(draw().structures![1])!.find((p) => p.drawPosition === 1)!;
      expect(seat.bye).toBe(true);
      expect(Object.hasOwn(seat, 'participantId')).toBe(true);
      expect(engine.setState(start).success).toBe(true);
      enter(source, { winningSide: 2 }, false);
      otherPlayers();
      enter(receiver, { matchUpStatus: CANCELLED, matchUpStatusCode: 'OA' }, true);
      if (opposite) enter(match(2, 1), { matchUpStatus: DOUBLE_DEFAULT });
      expect(stored(receiver).matchUpStatusCode).toBe('OA');
      const changed = new Set<string>();
      deleteNotices();
      setSubscriptions({
        subscriptions: {
          [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
            batch.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
        },
      });
      const old = vi.spyOn(writer, 'setMatchUpState');
      const copied = vi.spyOn(recording, 'recordWholeCall');
      expect(enter(source, { matchUpStatus: DOUBLE_WALKOVER })).toStrictEqual(answer);
      expect(changed.has(source)).toBe(true);
      expect(changed.has(receiver)).toBe(true);
      expectRestored(standing);
      expect(copied).not.toHaveBeenCalled();
      expect(old).not.toHaveBeenCalled();
    },
  );
}
