import {
  at,
  clear,
  drawId,
  enter,
  generate,
  generateTeams,
  lines,
  loserGoesTo,
  matches,
  played,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { draw, snapshot, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  CANNOT_CHANGE_WINNING_SIDE,
  INVALID_MATCHUP_STATUS,
  INVALID_VALUES,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MAIN,
} from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

function expectModified(notices: string[], matchUpId: string) {
  const modified = notices
    .filter((notice) => notice.startsWith(MODIFY_MATCHUP + ' '))
    .map((notice) => JSON.parse(notice.slice(MODIFY_MATCHUP.length + 1)).matchUp.matchUpId);
  expect(modified).toContain(matchUpId);
}

function reading() {
  const keys = ['drawPositions', 'matchUpStatus', 'winningSide', 'score', 'sideExitProvenance'];
  const matches = defined(matchUpsOf(draw().structures?.[0]));
  const raw = matches.map((m) => Object.fromEntries(Object.entries(m).filter(([key]) => keys.includes(key))));
  return structuredClone({ raw, standing: standing() });
}

describe.each([SINGLES, DOUBLES, TEAM])('%s advances a numbered place before assignment', (eventType) => {
  const manual = eventType === TEAM;
  const options = manual ? { disableAutoCalc: true } : {};
  function result(status: string, winningSide: number): MatchUpOutcome {
    if (status === RETIRED)
      return { matchUpStatus: RETIRED, winningSide, score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }] } };
    if (status === WALKOVER || status === DEFAULTED) return { matchUpStatus: status, winningSide };
    if (!manual) return played(winningSide);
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

  function open(round: number, assignments: number[], allowUnnamed = true) {
    setSubscriptions({ subscriptions: {} });
    setClock('2026-10-25T00:01:00.000Z');
    generate(
      { drawSize: 8, eventType, automated: false, ...(manual && { tieFormat: threeSingles }) },
      allowUnnamed ? { scoring: { requireParticipantsForScoring: false } } : undefined,
    );
    const source = () => at('Main', round);
    const { structureId } = source();
    const entries = defined(engine.getEvent({ drawId }).event?.entries);
    function assign(drawPosition: number) {
      const participantId = defined(entries[drawPosition - 1]).participantId;
      const answer = engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId });
      expect(answer.success, JSON.stringify(answer.error)).toBe(true);
    }
    assignments.forEach(assign);
    if (round === 2) for (const slot of [1, 2]) enter(at('Main', 1, slot), result(COMPLETED, 1), options);
    const { matchUpId } = source();
    const receiver = winnerGoesTo(source).matchUpId;
    function submit(outcome: MatchUpOutcome | typeof clear) {
      const prepared = structuredClone(storedRecord());
      const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...options } });
      expect(call.arrayStack).toBe(true);
      expect(call.result.success, JSON.stringify(call.result)).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      return call.result;
    }
    return { assign, submit, receiver };
  }
  if (manual) {
    it('publishes both side numbers on the receiver when an assigned team win is repeated', () => {
      const { receiver, submit } = open(1, [1, 2, 3, 4, 5, 6, 7, 8]);
      const outcome = result(COMPLETED, 1);
      submit(outcome);
      const fresh = reading();
      expect(stored(receiver)).not.toHaveProperty('sides');
      const prepared = structuredClone(storedRecord());
      const params = { drawId, matchUpId: at('Main', 1).matchUpId, outcome, ...options };
      const call = playCall({ prepared, params });
      expect(call.result.success).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      expectModified(call.notices, receiver);
      expect(stored(receiver).sides).toStrictEqual([{ sideNumber: 1 }, { sideNumber: 2 }]);
      expect(reading()).toStrictEqual(fresh);
    });

    it('keeps the receiver without team sides on a repeated unnamed win', () => {
      const { receiver, submit } = open(1, []);
      const outcome = result(WALKOVER, 1);
      submit(outcome);
      expect(stored(receiver).drawPositions).toStrictEqual([1]);
      expect(stored(receiver)).not.toHaveProperty('sides');
      submit(outcome);
      expect(stored(receiver).drawPositions).toStrictEqual([1]);
      expect(stored(receiver)).not.toHaveProperty('sides');
    });

    it('requires the second team before it can win a walkover under the default policy', () => {
      const { receiver } = open(1, [1, 3, 5, 7], false);
      const matchUpId = at('Main', 1).matchUpId;
      const outcome = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
      const prepared = structuredClone(storedRecord());
      const refused = playCall({ prepared, params: { drawId, matchUpId, outcome, ...options } });
      expect(refused.result.error).toStrictEqual(INVALID_VALUES);
      expect(refused.notices).toStrictEqual([]);
      expect(storedRecord()).toStrictEqual(prepared);
      expect(stored(matchUpId)).not.toHaveProperty('winningSide');
      expect(stored(receiver).drawPositions).toStrictEqual([]);
    });
  }

  it.each([WALKOVER, DEFAULTED, RETIRED, DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
    'protects an entered %s on the two advanced positions',
    (matchUpStatus) => {
      function check(assignments: number[]) {
        const { receiver, submit } = open(1, assignments);
        submit(result(WALKOVER, 1));
        enter(at('Main', 1, 2), result(COMPLETED, 2), options);
        expect(stored(receiver).drawPositions).toStrictEqual([1, 4]);
        const later =
          matchUpStatus === DOUBLE_WALKOVER || matchUpStatus === DOUBLE_DEFAULT
            ? { matchUpStatus }
            : result(matchUpStatus, 1);
        enter(at('Main', 2), later, options);
        const prepared = structuredClone(storedRecord());
        const matchUpId = at('Main', 1).matchUpId;
        for (const outcome of [clear, result(COMPLETED, 2)]) {
          const call = playCall({
            prepared: structuredClone(prepared),
            params: { drawId, matchUpId, outcome, ...options },
          });
          expect(call.result.error).toStrictEqual(outcome === clear ? RESULTS_DOWNSTREAM : CANNOT_CHANGE_WINNING_SIDE);
          if (outcome === clear) expect(call.result.context?.blockingMatchUpId).toBe(receiver);
          expect(call.notices).toStrictEqual([]);
          expect(storedRecord()).toStrictEqual(prepared);
        }
      }
      check([1, 2, 3, 4, 5, 6, 7, 8]);
      check([]);
    },
  );

  it.each([DEFAULTED, WALKOVER] as const)(
    '%s keeps the default scoring requirement when only the loser is assigned',
    (matchUpStatus) => {
      const { assign, receiver, submit } = open(1, [2], false);
      const matchUpId = at('Main', 1).matchUpId;
      const outcome = { matchUpStatus, winningSide: 1 } as const;
      const prepared = structuredClone(storedRecord());
      const refused = playCall({ prepared, params: { drawId, matchUpId, outcome, ...options } });
      expect(refused.result.error?.code).toBe(manual ? INVALID_VALUES.code : INVALID_MATCHUP_STATUS.code);
      expect(refused.notices).toStrictEqual([]);
      expect(storedRecord()).toStrictEqual(prepared);
      expect(stored(matchUpId)).not.toHaveProperty('winningSide');
      expect(stored(receiver).drawPositions).toStrictEqual([]);
      setSubscriptions({ subscriptions: {} });
      assign(1);
      submit(outcome);
      expect(stored(matchUpId).winningSide).toBe(1);
      expect(stored(receiver).drawPositions).toStrictEqual([1]);
    },
  );

  for (const round of [1, 2]) {
    const second = round === 1 ? 2 : 3;
    for (const assigned of [[], [1], [second], [1, second]]) {
      it.each([WALKOVER, DEFAULTED, RETIRED, COMPLETED])(
        'round ' + round + ', assigned ' + JSON.stringify(assigned) + ', %s, repeat, reverse, clear',
        (status) => {
          function fresh(winningSide?: number) {
            const { submit } = open(round, assigned);
            const reply = winningSide ? submit(result(status, winningSide)) : undefined;
            return { reply, state: reading() };
          }
          const first = fresh(1),
            other = fresh(2),
            empty = fresh();
          const { submit, receiver } = open(round, assigned);
          for (const side of [1, 1, 2]) {
            const answer = submit(result(status, side));
            expect(stored(receiver).drawPositions).toStrictEqual([side === 1 ? 1 : second]);
            const expected = side === 1 ? first : other;
            expect(answer).toStrictEqual(expected.reply);
            expect(reading()).toStrictEqual(expected.state);
          }
          submit(clear);
          expect(stored(receiver).drawPositions).toStrictEqual([]);
          expect(reading()).toStrictEqual(empty.state);
        },
      );
    }
  }

  it('takes back only the changed position beside another winner', () => {
    const first = result(WALKOVER, 1);
    const other = result(COMPLETED, 2);
    function withNeighbour() {
      const opened = open(1, []);
      enter(at('Main', 1, 2), other, options);
      return opened;
    }
    const fresh = () => {
      withNeighbour().submit(other);
      return reading();
    };
    const corrected = fresh();
    withNeighbour();
    const empty = reading();
    const { submit, receiver } = withNeighbour();
    submit(first);
    expect(stored(receiver).drawPositions).toStrictEqual([1, 4]);
    submit(other);
    expect(stored(receiver).drawPositions).toStrictEqual([2, 4]);
    expect(reading()).toStrictEqual(corrected);
    submit(clear);
    expect(stored(receiver).drawPositions).toStrictEqual([4]);
    expect(reading()).toStrictEqual(empty);
  });
  it('takes the old winner back when the other side has no position to send', () => {
    function start() {
      setSubscriptions({ subscriptions: {} });
      setClock('2026-10-25T00:01:00.000Z');
      generate(
        {
          drawType: FIRST_ROUND_LOSER_CONSOLATION,
          eventType,
          automated: false,
          ...(manual && { tieFormat: threeSingles }),
        },
        { scoring: { requireParticipantsForScoring: false } },
      );
      enter(at('Main', 1), result(DEFAULTED, 1), options);
      enter(at('Main', 1, 2), result(COMPLETED, 1), options);
      const source = at('Main', 2);
      const receiver = winnerGoesTo(source).matchUpId;
      function score(winningSide: number) {
        const prepared = structuredClone(storedRecord());
        const params = { drawId, matchUpId: source.matchUpId, outcome: result(COMPLETED, winningSide), ...options };
        const call = playCall({ prepared, params });
        expect(call.result.success).toBe(true);
        assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      }
      return { score, receiver };
    }

    start().score(1);
    const fresh = reading();
    const { score, receiver } = start();
    score(2);
    expect(stored(receiver).drawPositions).toStrictEqual([3]);
    score(1);
    expect(stored(receiver).drawPositions).not.toContain(3);
    expect(reading()).toStrictEqual(fresh);
  });

  if (!manual) {
    it.each([
      { assigned: [], first: COMPLETED, side: 1 },
      { assigned: [1, 3, 5, 7], first: WALKOVER, side: 2 },
    ])('accepts a walkover for the same winner after the next walkover ($first)', ({ assigned, first, side }) => {
      function start(status: string) {
        const { submit, receiver } = open(1, assigned);
        submit(result(status, side));
        enter(at('Main', 1, 2), played(2));
        enter(at('Main', 2), result(WALKOVER, 1));
        expect(stored(receiver).drawPositions).toStrictEqual([side, 4]);
        return submit;
      }
      start(WALKOVER);
      const fresh = reading();
      const submit = start(first);
      submit(result(WALKOVER, side));
      expect(stored(at('Main', 1).matchUpId)).not.toHaveProperty('score');
      expect(reading()).toStrictEqual(fresh);
    });
  }

  describe.each([WALKOVER, DEFAULTED])('a score replaces a propagated %s', (status) => {
    it.each([{ assigned: [] }, { assigned: [1, 3, 5, 7] }])(
      'carries the earlier winner through the new reservation with $assigned assigned',
      ({ assigned }) => {
        function start() {
          setSubscriptions({ subscriptions: {} });
          setClock('2026-10-25T00:01:00.000Z');
          generate(
            {
              drawType: FIRST_MATCH_LOSER_CONSOLATION,
              eventType,
              automated: false,
              ...(manual && { tieFormat: threeSingles }),
            },
            { scoring: { requireParticipantsForScoring: false } },
          );
          const { structureId } = at('Main', 1);
          const entries = defined(draw().entries);
          for (const drawPosition of assigned) {
            const participantId = defined(entries[drawPosition - 1]).participantId;
            expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
          }
          const source = at('Main', 1);
          const loser = loserGoesTo(source);
          const bye = winnerGoesTo(loser);
          const final = winnerGoesTo(bye);
          function send(matchUpId: string, outcome: MatchUpOutcome, propagate = false) {
            const prepared = structuredClone(storedRecord());
            const params = { drawId, matchUpId, outcome, ...options, ...(propagate && { propagateExitStatus: true }) };
            const call = playCall({ prepared, params });
            expect(call.arrayStack).toBe(true);
            expect(call.result.success, JSON.stringify(call.result)).toBe(true);
            assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
            return call.notices;
          }
          function linked() {
            const record = snapshot().record;
            return defined(
              record.events?.[0].drawDefinitions?.[0].structures?.find((s) => s.structureId === loser.structureId),
            );
          }
          return { source, loser, bye, final, send, linked };
        }

        const score: MatchUpOutcome = manual
          ? {
              matchUpStatus: COMPLETED,
              winningSide: 1,
              score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1, winningSide: 1 }] },
            }
          : played(1, '7-5 7-5');
        function play(correct: boolean) {
          const { source, loser, bye, final, send, linked } = start();
          send(source.matchUpId, correct ? result(status, 1) : score, correct);
          send(at('Main', 1, 2).matchUpId, result(COMPLETED, 1));
          send(loser.matchUpId, result(WALKOVER, 1));
          expect(stored(bye.matchUpId).drawPositions).toStrictEqual([1, 3]);
          if (correct) {
            expect(stored(final.matchUpId).drawPositions).toStrictEqual([]);
            const notices = send(source.matchUpId, score);
            expectModified(notices, final.matchUpId);
          }
          expect(stored(bye.matchUpId).matchUpStatus).toBe(BYE);
          expect(stored(final.matchUpId).drawPositions).toStrictEqual([3]);
          return { linked: linked(), main: reading() };
        }
        const fresh = play(false);
        const corrected = play(true);
        expect(corrected.linked).toStrictEqual(fresh.linked);
        // With nobody assigned, the winner beside the loser link still waits in the main draw.
        if (assigned.length) expect(corrected.main).toStrictEqual(fresh.main);
      },
    );
  });

  it('will not take a position away from an entered result', () => {
    const { submit, receiver } = open(1, []);
    const outcome = result(DEFAULTED, 1);
    submit(outcome);
    enter(at('Main', 1, 2), result(COMPLETED, 2), options);
    expect(stored(receiver).drawPositions).toStrictEqual([1, 4]);
    enter(at('Main', 2), result(COMPLETED, 1), options);
    const prepared = structuredClone(storedRecord());
    const matchUpId = at('Main', 1).matchUpId;
    const call = playCall({ prepared, params: { drawId, matchUpId, outcome: clear, ...options } });
    expect(call.result.error).toStrictEqual(RESULTS_DOWNSTREAM);
    expect(call.result.context?.blockingMatchUpId).toBe(receiver);
    expect(call.notices).toStrictEqual([]);
    expect(storedRecord()).toStrictEqual(prepared);
  });
  it.each([WALKOVER, DEFAULTED, RETIRED, COMPLETED])('names the winner after a %s', (status) => {
    const outcome = result(status, 1);
    const round = status === COMPLETED ? 1 : 2;
    const positions = round === 1 ? [1, 2] : [1, 3];
    const expected = [[], [1], positions].map((assignments) => {
      open(round, assignments).submit(outcome);
      return reading();
    });
    const { assign, submit, receiver } = open(round, []);
    submit(outcome);
    for (const [index, state] of expected.entries()) {
      if (index) assign(positions[index - 1]);
      expect(stored(receiver).drawPositions).toStrictEqual([1]);
      expect(reading()).toStrictEqual(state);
    }
  });
});

// Once both teams can play, the deciding line must move the same position as a manual result.
it('advances and takes back a team position when the deciding line changes', () => {
  function start() {
    setSubscriptions({ subscriptions: {} });
    setClock('2026-10-25T00:01:00.000Z');
    generateTeams();
    const first = at('Main', 1);
    const next = winnerGoesTo(first).matchUpId;
    const [one, two, three] = lines(first).map((line) => line.matchUpId);
    function submit(id: string, outcome: MatchUpOutcome | typeof clear) {
      const prepared = structuredClone(storedRecord());
      const call = playCall({ prepared, params: { drawId, matchUpId: id, outcome } });
      expect(call.result.success, JSON.stringify(call.result)).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    }
    submit(one, played(1));
    return { next, two, three, submit };
  }
  function fresh(second?: number, third?: number) {
    const { two, three, submit } = start();
    if (second) submit(two, played(second));
    if (third) submit(three, played(third));
    return reading();
  }
  const undecided = fresh(),
    sideOne = fresh(1),
    level = fresh(2),
    sideTwo = fresh(2, 2);
  const { next, two, three, submit } = start();
  expect(reading()).toStrictEqual(undecided);
  for (const [id, outcome, positions, expected] of [
    [two, played(1), [1], sideOne],
    [two, played(1), [1], sideOne],
    [two, played(2), [], level],
    [three, played(2), [2], sideTwo],
    [three, clear, [], level],
    [two, clear, [], undecided],
  ] as const) {
    submit(id, outcome);
    expect(stored(next).drawPositions).toStrictEqual(positions);
    expect(reading()).toStrictEqual(expected);
  }
});

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, DOUBLE_ELIMINATION, COMPASS])(
  'both later matches hold results in a fully assigned %s',
  (drawType) => {
    it.each([WALKOVER, DEFAULTED])("names the match receiving the loser before the winner's %s", (matchUpStatus) => {
      generate({ drawType }, { scoring: { requireParticipantsForScoring: false } });
      const first = (position: number) =>
        defined(
          matches().find(
            (m) => m.stage === MAIN && m.stageSequence === 1 && m.roundNumber === 1 && m.roundPosition === position,
          ),
        );
      const source = first(1);
      const winner = winnerGoesTo(source);
      const loser = loserGoesTo(source);
      enter(source, played(1));
      enter(first(2), played(1));
      enter(winner, { matchUpStatus, winningSide: 1 });
      enter(loser, played(1));
      const prepared = structuredClone(storedRecord());
      for (const outcome of [clear, played(2)]) {
        const call = playCall({ prepared, params: { drawId, matchUpId: source.matchUpId, outcome } });
        expect(call.result.error).toStrictEqual(outcome === clear ? RESULTS_DOWNSTREAM : CANNOT_CHANGE_WINNING_SIDE);
        expect(call.result.context?.blockingMatchUpId).toBe(loser.matchUpId);
        expect(call.notices).toStrictEqual([]);
        expect(storedRecord()).toStrictEqual(prepared);
      }
    });
  },
);

it('keeps the pending walkover at its source when the loser feeds another match', () => {
  generate(
    { drawType: FIRST_MATCH_LOSER_CONSOLATION, automated: false },
    { scoring: { requireParticipantsForScoring: false } },
  );
  const { matchUpId, structureId } = at('Main', 1);
  const participantId = defined(engine.getEvent({ drawId }).event?.entries?.[1]).participantId;
  expect(engine.assignDrawPosition({ drawId, structureId, participantId, drawPosition: 2 }).success).toBe(true);
  const source = at('Main', 1);
  const receiver = winnerGoesTo(source).matchUpId;
  const loser = loserGoesTo(source).matchUpId;
  const before = structuredClone(stored(loser));
  const outcome = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  expect(call.result.success).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(stored(matchUpId)).toMatchObject(outcome);
  expect(stored(receiver).drawPositions).toStrictEqual([]);
  expect(stored(loser)).toStrictEqual(before);
});
