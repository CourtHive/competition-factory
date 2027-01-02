import {
  clear,
  generate,
  matches,
  played,
  drawId,
  generateTeams,
  loserGoesTo,
  standing,
  win,
} from './ruleExamples/standingDraw';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { expectNoScore } from './emptyResultChecks';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { draw, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  RETIRED,
  COMPLETED,
  DOUBLE_DEFAULT,
  DEFAULTED,
  BYE,
  TO_BE_PLAYED,
  DOUBLE_WALKOVER,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  PAGE_PLAYOFF,
  ADAPTIVE,
  FIRST_MATCH_LOSER_CONSOLATION,
  DOUBLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { SINGLES, DOUBLES, TEAM } from '@Constants/eventConstants';
import {
  CANNOT_CHANGE_OUTCOME,
  CANNOT_CHANGE_WINNING_SIDE,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

function submit(matchUpId: string, outcome: MatchUpOutcome | typeof clear, options = {}) {
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...options } });
  expect(call.arrayStack).toBe(true);
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  return call.notices
    .filter((notice) => notice.startsWith(MODIFY_MATCHUP + ' '))
    .map((notice) => JSON.parse(notice.slice(MODIFY_MATCHUP.length + 1)).matchUp.matchUpId);
}

const main = (round: number, position: number) =>
  defined(
    matches().find(
      (m) =>
        m.structureId === draw().structures?.[0].structureId && m.roundNumber === round && m.roundPosition === position,
    ),
  );

describe.each([true, false])('assigned teams with requireParticipantsForScoring %s', (required) => {
  it.each([9, 10, 11])('updates the losing line-up on a walkover reversal with %i teams', (drawSize) => {
    const round = drawSize === 11 ? 2 : 1;
    function start() {
      setSubscriptions({ subscriptions: {} });
      setClock('2026-10-25T00:01:00.000Z');
      generateTeams(
        { drawType: ADAPTIVE, drawSize, participantsCount: drawSize, automated: true, tieFormat: threeSingles },
        required ? undefined : { scoring: { requireParticipantsForScoring: false } },
      );
      if (round === 2) {
        for (let position = 1; position <= 6; position++) {
          const first = main(1, position);
          if (first.matchUpStatus !== BYE) win(first, 1);
        }
      }
      if (drawSize !== 9) submit(main(round, 2).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    }
    function walkover(winningSide: number) {
      const source = main(round, drawSize === 9 ? 2 : 1);
      const receiver = loserGoesTo(source).matchUpId;
      const changed = submit(source.matchUpId, { matchUpStatus: WALKOVER, winningSide });
      const loser = defined(stored(source.matchUpId).sides?.find((side) => side.sideNumber !== winningSide));
      expect(loser.lineUp?.length).toBeGreaterThan(0);
      const sides = stored(receiver).sides;
      expect(sides?.some((side) => side.lineUp?.length)).toBe(true);
      expect(sides?.find((side) => side.lineUp?.length)?.lineUp).toStrictEqual(loser.lineUp);
      expect(changed).toContain(receiver);
      return structuredClone({ sides, draw: standing() });
    }
    start();
    const before = walkover(1);
    const after = walkover(2);
    start();
    expect(walkover(1)).toStrictEqual(before);
    start();
    expect(walkover(2)).toStrictEqual(after);
  });
});
it.each([true, false])(
  'retains the assigned team reservation notices with requireParticipantsForScoring %s',
  (required) => {
    setClock('2026-10-25T00:01:00.000Z');
    generateTeams(
      {
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        drawSize: 8,
        participantsCount: 8,
        automated: true,
        tieFormat: threeSingles,
      },
      required ? undefined : { scoring: { requireParticipantsForScoring: false } },
    );
    win(main(1, 1), 1);
    win(main(1, 2), 1);
    const source = main(2, 1);
    const receiver = loserGoesTo(source);
    submit(source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    const changed = submit(source.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    expect(stored(receiver.matchUpId).matchUpStatus).toBe(BYE);
    expect(changed).toContain(receiver.matchUpId);
  },
);

function open(drawType: string, eventType: string, named: readonly number[]) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  generate(
    { drawType, drawSize: 8, automated: false, eventType, ...(eventType === TEAM && { tieFormat: threeSingles }) },
    { scoring: { requireParticipantsForScoring: false } },
  );
  const structureId = defined(draw().structures?.[0].structureId);
  const entries = defined(draw().entries);
  for (const drawPosition of named) {
    const participantId = defined(entries[drawPosition - 1]).participantId;
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
  }
  return structureId;
}

function returningFinal(eventType: string, named: readonly number[]) {
  const main = open(DOUBLE_ELIMINATION, eventType, named);
  const other = defined(draw().structures?.[1].structureId);
  const rounds = (id: string) =>
    matches()
      .filter((m) => m.structureId === id)
      .sort((a, b) => (a.roundNumber ?? 0) - (b.roundNumber ?? 0) || (a.roundPosition ?? 0) - (b.roundPosition ?? 0));
  const defaults = (id: string) => {
    const bracket = rounds(id);
    const last = defined(bracket.pop());
    for (const match of bracket) submit(match.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 });
    return last.matchUpId;
  };
  const receiver = defaults(main);
  const source = defaults(other);
  expect(stored(receiver).drawPositions).toStrictEqual([8]);
  return { receiver, source };
}

describe.each([SINGLES, DOUBLES])('a linked winner beside an unnamed winner, %s', (eventType) => {
  function start(named: readonly number[]) {
    const { receiver, source } = returningFinal(eventType, named);
    const changed = submit(source, played(2));
    expect(stored(receiver).drawPositions).toStrictEqual([3, 8]);
    expect(changed).toContain(receiver);
    const joined = reading();
    submit(receiver, { matchUpStatus: DEFAULTED, winningSide: 1 });
    return { source, receiver, joined, decided: reading() };
  }

  it.each([{ named: [1, 3, 5, 7] }, { named: [1, 2, 3, 4, 5, 6, 7, 8] }])(
    'joins the returning position and protects the entered final, $named',
    ({ named }) => {
      const { source, receiver, joined, decided } = start(named);
      const prepared = structuredClone(storedRecord());
      for (const outcome of [clear, played(1)]) {
        const call = playCall({ prepared: structuredClone(prepared), params: { drawId, matchUpId: source, outcome } });
        expect(call.result.error).toStrictEqual(outcome === clear ? RESULTS_DOWNSTREAM : CANNOT_CHANGE_WINNING_SIDE);
        if (outcome === clear) expect(call.result.context?.blockingMatchUpId).toBe(receiver);
        expect(call.notices).toStrictEqual([]);
        expect(storedRecord()).toStrictEqual(prepared);
      }
      const fresh = start(named);
      expect(fresh.joined).toStrictEqual(joined);
      expect(fresh.decided).toStrictEqual(decided);
    },
  );
});

function reading() {
  const keys = ['drawPositions', 'matchUpStatus', 'winningSide', 'score', 'sideExitProvenance', 'matchUpStatusCodes'];
  const raw = matches().map(({ matchUpId }) =>
    Object.fromEntries(Object.entries(stored(matchUpId)).filter(([key]) => keys.includes(key))),
  );
  return structuredClone({ raw, draw: standing() });
}

describe.each([SINGLES, DOUBLES, TEAM])('results beside a linked loser, %s', (eventType) => {
  const options = eventType === TEAM ? { disableAutoCalc: true } : {};
  function score(winningSide: number): MatchUpOutcome {
    if (eventType !== TEAM) return played(winningSide);
    return {
      matchUpStatus: COMPLETED,
      winningSide,
      score: {
        sets: [
          { setNumber: 1, side1Score: winningSide === 1 ? 2 : 0, side2Score: winningSide === 2 ? 2 : 0, winningSide },
        ],
      },
    };
  }
  function setup(named: readonly number[], drawType: string = FIRST_MATCH_LOSER_CONSOLATION) {
    const main = open(drawType, eventType, named);
    const match = (round: number, position = 1) =>
      defined(matches().find((m) => m.structureId === main && m.roundNumber === round && m.roundPosition === position));
    const first = (position: number, outcome: MatchUpOutcome, propagate = false) =>
      submit(match(1, position).matchUpId, outcome, { ...options, ...(propagate && { propagateExitStatus: true }) });
    return { match, first };
  }
  it.each([
    { reverse: false, status: WALKOVER },
    { reverse: true, status: WALKOVER },
    { reverse: false, status: DEFAULTED },
    { reverse: true, status: DEFAULTED },
  ] as const)(
    'keeps an entered $status when the same winner changes to a walkover, reverse $reverse',
    ({ reverse, status }) => {
      function play(named: number[], correct: boolean) {
        const { first, match } = setup(named);
        if (reverse) first(2, score(2));
        first(1, correct ? score(1) : walk(1));
        if (!reverse) first(2, score(2));
        const receiver = loserGoesTo(match(1)).matchUpId;
        submit(receiver, { winningSide: 2, matchUpStatus: status }, options);
        const entered = structuredClone(stored(receiver));
        expect(entered).toMatchObject({ winningSide: 2, matchUpStatus: status });
        expect(entered.sideExitProvenance).toBeUndefined();
        const onward = defined(entered.winnerMatchUpId);
        if (correct) {
          expect(stored(onward).matchUpStatus).toBe(BYE);
          const changed = first(1, walk(1));
          expect(changed).toContain(match(1).matchUpId);
          expect(stored(receiver)).toStrictEqual(entered);
        }
        expect(stored(onward).matchUpStatus ?? TO_BE_PLAYED).toBe(TO_BE_PLAYED);
        expect(stored(match(1).matchUpId).sideExitProvenance).toBeUndefined();
        expectNoScore(match(1).matchUpId);
        return standing();
      }

      for (const named of [
        [1, 2, 3, 4, 5, 6, 7, 8],
        [2, 4, 6, 8],
      ]) {
        const fresh = play(named, false);
        expect(play(named, true)).toStrictEqual(fresh);
      }
    },
  );

  it.each([
    { named: [1, 3, 5, 7], side: 1 },
    { named: [2, 4, 6, 8], side: 2 },
  ])('holds the source of an entered consolation exit with side $side named', ({ named, side }) => {
    function play(positions: number[], challenge: boolean) {
      const { first, match } = setup(positions);
      first(1, score(side));
      first(2, score(3 - side));
      const receiver = loserGoesTo(match(1)).matchUpId;
      submit(receiver, walk(1), options);
      expect(stored(receiver).winningSide).toBe(1);
      expect(stored(receiver).sideExitProvenance).toBeUndefined();
      if (challenge) {
        const prepared = structuredClone(storedRecord());
        for (const outcome of [clear, walk(3 - side)]) {
          const call = playCall({
            prepared: structuredClone(prepared),
            params: {
              drawId,
              matchUpId: match(1).matchUpId,
              outcome,
              ...options,
              ...(outcome !== clear && { propagateExitStatus: true }),
            },
          });
          expect(call.result.error).toStrictEqual(outcome === clear ? RESULTS_DOWNSTREAM : CANNOT_CHANGE_OUTCOME);
          expect(call.result.context?.blockingMatchUpId).toBe(receiver);
          expect(storedRecord()).toStrictEqual(prepared);
          expect(call.notices).toStrictEqual([]);
        }
      }
      return reading();
    }
    for (const positions of [[1, 2, 3, 4, 5, 6, 7, 8], named])
      expect(play(positions, true)).toStrictEqual(play(positions, false));
  });

  it('waits for the actual feeder of the unnamed winning side in a consolation round', () => {
    const { first, match } = setup([1, 2, 3, 4, 5, 6, 7, 8]);
    first(1, walk(1), true);
    first(2, score(1));
    const target = defined(loserGoesTo(match(1)).winnerMatchUpId);
    const final = defined(defined(matches().find((m) => m.matchUpId === target)).winnerMatchUpId);
    submit(target, walk(1), options);
    expect(stored(final).drawPositions ?? []).toHaveLength(0);
  });

  const changes = [
    { source: 1, status: WALKOVER, winner: 2 },
    { source: 1, status: DEFAULTED, winner: 2 },
    { source: 2, status: WALKOVER, winner: 1 },
    { source: 2, status: WALKOVER, winner: 2 },
    { source: 2, status: DEFAULTED, winner: 2 },
  ] as const;
  it.each(changes.flatMap((entry) => [true, false].map((reverse) => ({ ...entry, reverse }))))(
    'protects an entered $status to $winner before the first named loser arrives from side $source, reverse $reverse',
    ({ source, status, winner, reverse }) => {
      const named = source === 1 ? [1, 3, 5, 7] : [2, 4, 6, 8];
      const original = source === 1 ? walk(1) : score(2);
      const correction = source === 1 ? score(2) : walk(1);
      const result = { matchUpStatus: status, winningSide: winner };
      function play(path: 'fresh' | 'unplayed' | 'entered') {
        const { first, match } = setup(named);
        if (reverse) first(2, score(3 - source));
        first(1, path === 'fresh' ? correction : original);
        if (!reverse) first(2, score(3 - source));
        const matchUpId = match(1).matchUpId;
        const receiver = loserGoesTo(match(1)).matchUpId;
        const next = () => defined(matches().find((m) => m.matchUpId === receiver));
        const player = () => next().sides?.find((side) => side.drawPosition === 3)?.participantId;
        const entrant = defined(defined(draw().entries)[source - 1]).participantId;
        if (path !== 'fresh') expect(player()).toBeUndefined();
        if (path === 'entered') {
          submit(receiver, result, options);
          expect(stored(receiver)).toMatchObject(result);
          expect(stored(receiver).sideExitProvenance).toBeUndefined();
          const prepared = structuredClone(storedRecord());
          const call = playCall({
            prepared: structuredClone(prepared),
            params: { drawId, matchUpId, outcome: correction, ...options },
          });
          expect(call.result.error).toStrictEqual(CANNOT_CHANGE_WINNING_SIDE);
          expect(call.result.context?.blockingMatchUpId).toBe(receiver);
          expect(call.notices).toStrictEqual([]);
          expect(storedRecord()).toStrictEqual(prepared);
          expect(submit(receiver, clear, options)).toContain(receiver);
          expect(stored(receiver).winningSide).toBeUndefined();
        }
        if (path !== 'fresh') expect(first(1, correction)).toContain(matchUpId);
        expect(player()).toBe(entrant);
        const joined = standing();
        expect(submit(receiver, result, options)).toContain(receiver);
        expect(stored(receiver)).toMatchObject(result);
        expect(stored(receiver).sideExitProvenance).toBeUndefined();
        return { joined, decided: standing() };
      }

      const fresh = play('fresh');
      expect(play('unplayed')).toStrictEqual(fresh);
      expect(play('entered')).toStrictEqual(fresh);
    },
  );

  const double: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
  const bothDefaulted: MatchUpOutcome = { matchUpStatus: DOUBLE_DEFAULT };
  const walk = (winningSide: number): MatchUpOutcome => ({ matchUpStatus: WALKOVER, winningSide });

  it.each([[], [1, 3, 5, 7]].map((named) => ({ named })))(
    'keeps the first-loss reservation when neither winner is eligible, $named',
    ({ named }) => {
      function play(replace: boolean) {
        const { match, first } = setup(named);
        first(1, score(1));
        first(2, score(2));
        const source = match(2);
        const receiver = loserGoesTo(source);
        expect(stored(receiver.matchUpId).matchUpStatus).toBe(BYE);
        if (replace) {
          submit(source.matchUpId, double, options);
          expect(stored(receiver.matchUpId).matchUpStatus).toBe(BYE);
        }
        submit(source.matchUpId, walk(1), options);
        expect(stored(receiver.matchUpId).matchUpStatus).toBe(BYE);
        const seats = positionAssignmentsOf(
          defined(draw().structures?.find((s) => s.structureId === receiver.structureId)),
        );
        expect(seats?.find((a) => a.drawPosition === 1)?.bye).toBe(true);
        return structuredClone({ seats, draw: standing(), receipt: stored(receiver.matchUpId).sideExitProvenance });
      }
      expect(play(true)).toStrictEqual(play(false));
    },
  );

  it('awards the winning position in either order with an exit carried over the loser link', () => {
    function play(reverse: boolean) {
      const { match, first } = setup([2, 4, 6, 8]);
      if (reverse) first(2, double);
      first(1, walk(1), true);
      if (!reverse) first(2, double);
      expect(stored(match(2).matchUpId)).toMatchObject({ drawPositions: [1], matchUpStatus: WALKOVER, winningSide: 1 });
      return reading();
    }
    expect(play(false)).toStrictEqual(play(true));
  });

  it('keeps the standing receipts when a played winner meets another award', () => {
    function play(replace: boolean) {
      const { first, match } = setup([2, 4, 6, 8]);
      first(1, double);
      first(2, double);
      if (replace) first(3, double);
      if (!replace) first(3, score(2));
      first(4, bothDefaulted);
      if (replace) first(3, score(2));
      if (eventType !== TEAM) {
        const receipts = Object.values(defined(stored(match(3).matchUpId).sideExitProvenance));
        expect(receipts).toHaveLength(2);
        expect(receipts).toEqual(
          expect.arrayContaining([
            { sourceMatchUpId: match(2).matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER, matchUpStatus: WALKOVER },
            { sourceMatchUpId: match(2, 2).matchUpId, previousMatchUpStatus: DEFAULTED },
          ]),
        );
      }
      return reading();
    }
    expect(play(true)).toStrictEqual(play(false));
  });

  it('withdraws the prior winning position after the opposite double exit changes', () => {
    const { first } = setup([]);
    first(2, score(2));
    first(1, double);
    first(1, bothDefaulted);
    first(2, double);
    const after = reading();
    const final = setup([]);
    final.first(1, bothDefaulted);
    final.first(2, double);
    expect(after).toStrictEqual(reading());
  });

  it('withdraws a carried walkover when the winner plays instead', () => {
    const { first } = setup([]);
    first(1, walk(1), true);
    first(1, score(1));
    const actual = reading();
    setup([]).first(1, score(1));
    expect(actual).toStrictEqual(reading());
  });

  const withdraw = { ...clear, matchUpStatus: TO_BE_PLAYED } as const;
  it.each([
    { label: 'open', named: [2, 4, 6, 8], carry: true },
    { label: 'fully assigned', named: [1, 2, 3, 4, 5, 6, 7, 8], carry: false },
  ])('names the entered walkover that blocks the clear, $label', ({ named, carry }) => {
    const { first, match } = setup(named);
    first(1, walk(1));
    first(2, walk(2), carry);
    const source = match(1);
    const receiver = loserGoesTo(source).matchUpId;
    expect(stored(receiver).winningSide).toBeUndefined();
    submit(receiver, walk(1), options);
    expect(stored(receiver).sideExitProvenance).toBeUndefined();
    const prepared = structuredClone(storedRecord());
    const params = { drawId, matchUpId: source.matchUpId, outcome: withdraw, ...options };
    const call = playCall({ prepared, params });
    expect(call.notices).toStrictEqual([]);
    expect(storedRecord()).toStrictEqual(prepared);
    expect.soft(call.result.error).toStrictEqual(RESULTS_DOWNSTREAM);
    expect(call.result.context?.blockingMatchUpId).toBe(receiver);
  });

  it('allows the clear when nobody entered a walkover in the open match', () => {
    const { first } = setup([2, 4, 6, 8]);
    first(1, walk(1));
    first(2, walk(2), true);
    first(1, withdraw);
    const after = reading();
    setup([2, 4, 6, 8]).first(2, walk(2), true);
    expect(after).toStrictEqual(reading());
  });

  it('allows the clear when the repeated walkover still belongs to the other feeder', () => {
    const named = [1, 2, 3, 4, 5, 6, 7, 8];
    const { first, match } = setup(named);
    first(1, walk(1));
    first(2, walk(2), true);
    const receiver = loserGoesTo(match(1)).matchUpId;
    const receipt = structuredClone(defined(stored(receiver).sideExitProvenance));
    submit(receiver, walk(1), options);
    expect(stored(receiver).sideExitProvenance).toStrictEqual(receipt);
    first(1, withdraw);
    const after = reading();
    setup(named).first(2, walk(2), true);
    expect(after).toStrictEqual(reading());
  });

  it('clears beside a carried loss when its own loser has no name', () => {
    const { first } = setup([1, 3, 5, 7]);
    first(1, walk(2), true);
    const before = reading();
    first(2, score(1));
    first(2, { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } });
    expect(reading()).toStrictEqual(before);
    setup([1, 3, 5, 7]).first(1, walk(2), true);
    expect(reading()).toStrictEqual(before);
  });

  it('keeps the entered result blocking a clear beside a carried loss', () => {
    const { first, match } = setup([1, 3, 5, 7]);
    first(1, walk(2), true);
    first(2, score(1));
    const receiver = match(2).matchUpId;
    submit(receiver, score(1), options);
    const prepared = structuredClone(storedRecord());
    const params = { drawId, matchUpId: match(1, 2).matchUpId, outcome: clear, ...options };
    const call = playCall({ prepared: structuredClone(prepared), params });
    expect(call.result.error).toStrictEqual(RESULTS_DOWNSTREAM);
    expect(call.result.context?.blockingMatchUpId).toBe(receiver);
    expect(call.notices).toStrictEqual([]);
    expect(storedRecord()).toStrictEqual(prepared);
  });

  it.each([
    { named: [1, 3, 5, 7], side: 2, loss: DEFAULTED, carry: true },
    { named: [2, 4, 6, 8], side: 1, loss: WALKOVER, carry: false },
  ] as const)('meets a carried $loss when a double exit is replaced', ({ named, side, loss, carry }) => {
    function play(replace: boolean) {
      const { first } = setup(named);
      if (replace) first(1, double);
      else first(1, walk(side), carry);
      first(2, { matchUpStatus: loss, winningSide: side }, true);
      if (replace) first(1, walk(side), carry);
      return reading();
    }
    expect(play(true)).toStrictEqual(play(false));
  });

  it('restores the award when a walkover changes back to a double exit', () => {
    const { first } = setup([]);
    first(1, double);
    first(2, score(2));
    const before = reading();
    first(1, walk(1));
    first(1, double);
    expect(reading()).toStrictEqual(before);
  });

  it('awards the played winner when the other double exit changes', () => {
    const { first } = setup([]);
    first(1, double);
    first(2, bothDefaulted);
    first(1, score(1));
    first(2, double);
    const actual = reading();
    const replay = setup([]);
    replay.first(1, score(1));
    replay.first(2, double);
    expect(actual).toStrictEqual(reading());
  });
});

describe.each([SINGLES, DOUBLES])('results meeting a return, %s', (eventType) => {
  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
    'puts the corrected winner back beside the returning winner after %s',
    (exit) => {
      function play(again: boolean) {
        open(DOUBLE_ELIMINATION, eventType, []);
        const back = defined(draw().structures?.[1].structureId);
        for (const position of [1, 2, 3, 4]) submit(main(1, position).matchUpId, played(1));
        for (const position of [1, 2]) submit(main(2, position).matchUpId, played(1));
        for (const [round, position] of [
          [1, 1],
          [2, 1],
          [1, 2],
          [2, 2],
          [3, 1],
        ]) {
          const at = defined(
            matches().find((m) => m.structureId === back && m.roundNumber === round && m.roundPosition === position),
          );
          submit(at.matchUpId, played(1));
        }
        const source = main(3, 1).matchUpId;
        const destination = main(4, 1).matchUpId;
        if (again) {
          submit(source, { matchUpStatus: exit });
          expect(stored(destination).sideExitProvenance).toBeDefined();
          expect(stored(destination)).not.toHaveProperty('winningSide');
        }
        const changed = submit(source, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
        expect(changed).toContain(destination);
        expect(stored(destination).drawPositions).toStrictEqual([1]);
        expect(stored(destination)).not.toHaveProperty('sideExitProvenance');
        return reading();
      }
      expect(play(true)).toStrictEqual(play(false));
    },
  );

  it('reserves a BYE when the unnamed loser won a match but the winner had a walkover', () => {
    function play(again: boolean) {
      open(FIRST_MATCH_LOSER_CONSOLATION, eventType, []);
      const source = main(1, 1).matchUpId;
      const retirement: MatchUpOutcome = { ...played(1, '6-1 2-0'), matchUpStatus: RETIRED };
      const walk: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
      submit(source, again ? retirement : walk, { propagateExitStatus: true });
      submit(main(1, 2).matchUpId, played(1));
      submit(main(2, 1).matchUpId, retirement);
      if (again) submit(source, walk, { propagateExitStatus: true });
      const held = stored(loserGoesTo(main(2, 1)).matchUpId);
      expect(held.matchUpStatus).toBe(BYE);
      expectNoScore(source);
      return {
        draw: standing(),
        receiver: { positions: held.drawPositions, receipts: Object.hasOwn(held, 'sideExitProvenance') },
      };
    }
    expect(play(true)).toStrictEqual(play(false));
  });

  it('withdraws the first-loss BYE when the winner without a prior win becomes the loser', () => {
    function play(change: boolean) {
      open(FIRST_MATCH_LOSER_CONSOLATION, eventType, []);
      submit(main(1, 1).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
      submit(main(1, 2).matchUpId, played(1));
      const source = main(2, 1);
      const receiver = loserGoesTo(source).matchUpId;
      if (change) {
        submit(source.matchUpId, played(1));
        expect(stored(receiver).matchUpStatus).toBe(BYE);
      }
      const changed = submit(source.matchUpId, played(2));
      if (change) expect(changed).toContain(receiver);
      expect(stored(receiver).matchUpStatus ?? TO_BE_PLAYED).toBe(TO_BE_PLAYED);
      return reading();
    }
    expect(play(true)).toStrictEqual(play(false));
  });

  it('keeps the unnamed winner at home when a walkover leads to another structure', () => {
    setSubscriptions({ subscriptions: {} });
    setClock('2026-10-25T00:01:00.000Z');
    generate(
      { drawType: PAGE_PLAYOFF, drawSize: 4, automated: false, eventType },
      { scoring: { requireParticipantsForScoring: false } },
    );
    const structureId = defined(draw().structures?.[1].structureId);
    const participantId = defined(draw().entries?.[2].participantId);
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition: 1, participantId }).success).toBe(true);
    const source = defined(matches().find((m) => m.structureId === structureId)).matchUpId;
    const placements = () => structuredClone(draw().structures?.map((s) => positionAssignmentsOf(s)));
    const before = placements();
    const changed = submit(source, { matchUpStatus: WALKOVER, winningSide: 2 });
    expect(changed).toContain(source);
    expect(stored(source).winningSide).toBe(2);
    expect(stored(source)).not.toHaveProperty('sideExitProvenance');
    expect(placements()).toStrictEqual(before);
  });

  it('advances the unnamed winner through the first-loss BYE in either order', () => {
    function play(early: boolean) {
      open(FIRST_MATCH_LOSER_CONSOLATION, eventType, []);
      submit(main(1, 1).matchUpId, played(1));
      submit(main(1, 2).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
      const first = loserGoesTo(main(1, 1)).matchUpId;
      const meeting = main(2, 1);
      const arm = loserGoesTo(meeting);
      const onward = defined(arm.winnerMatchUpId);
      if (early) submit(first, played(1));
      const changed = submit(
        meeting.matchUpId,
        { matchUpStatus: DEFAULTED, winningSide: 2 },
        { propagateExitStatus: true },
      );
      if (!early) submit(first, played(1));
      if (early) expect(changed).toContain(onward);
      expect(stored(arm.matchUpId).matchUpStatus).toBe(BYE);
      expect(stored(onward).drawPositions).toHaveLength(1);
      return reading();
    }
    expect(play(true)).toStrictEqual(play(false));
  });

  it.each([
    { named: [1, 3, 5, 7], side: 1, place: 3 },
    { named: [2, 4, 6, 8], side: 2, place: 4 },
  ])(
    'withdraws only the returning player when the walkover changes to unnamed side $side',
    ({ named, side, place }) => {
      function play(replace: boolean) {
        const { receiver, source } = returningFinal(eventType, named);
        const walk = (winningSide: number) =>
          submit(source, { matchUpStatus: WALKOVER, winningSide }, { propagateExitStatus: false });
        if (replace) {
          if (side === 2) walk(2);
          submit(
            source,
            { matchUpStatus: WALKOVER, winningSide: 3 - side },
            side === 1 ? { propagateExitStatus: false } : {},
          );
          expect(stored(receiver).drawPositions).toStrictEqual([place, 8]);
        }
        const changed = walk(side);
        expect(stored(source).winningSide).toBe(side);
        expect(stored(source)).not.toHaveProperty('sideExitProvenance');
        if (replace) expect(changed).toContain(receiver);
        expect(stored(receiver).drawPositions).toStrictEqual([8]);
        return reading();
      }
      expect(play(true)).toStrictEqual(play(false));
    },
  );
});
