import * as directions from '@Mutate/matchUps/outcome/plan/directionOps';
import * as placements from '@Mutate/matchUps/outcome/plan/placementClaims';
import { pendingProducedArrival } from '@Mutate/matchUps/outcome/plan/planShared';
import { buildOutcomeView } from '@Mutate/matchUps/outcome/view';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import {
  clear,
  drawId,
  generate,
  matches,
  played,
  standing,
  loserGoesTo,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { draw, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { SINGLES, DOUBLES, TEAM } from '@Constants/eventConstants';
import {
  ABANDONED,
  IN_PROGRESS,
  BYE,
  TO_BE_PLAYED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  ADAPTIVE,
  COMPASS,
  LUCKY_DRAW,
  FIRST_MATCH_LOSER_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

const walk: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
const both: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };

function enter(matchUpId: string, request: MatchUpOutcome | typeof clear) {
  const team = stored(matchUpId).matchUpType === TEAM;
  const side = 'winningSide' in request ? request.winningSide : undefined;
  const outcome =
    team && request.matchUpStatus === COMPLETED && side
      ? {
          winningSide: side,
          matchUpStatus: COMPLETED,
          score: {
            sets: [{ setNumber: 1, side1Score: side === 1 ? 2 : 0, side2Score: side === 2 ? 2 : 0, winningSide: side }],
          },
        }
      : request;
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...(team && { disableAutoCalc: true }) } });
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
}

function start(
  drawType: string,
  drawSize = 11,
  positions = [2, 4],
  doubleExitPropagateBye = true,
  eventType: string = SINGLES,
) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  const team = eventType === TEAM;
  generate(
    { drawType, drawSize, automated: false, eventType, ...(team && { tieFormat: threeSingles }) },
    {
      scoring: { requireParticipantsForScoring: false },
      progression: { doubleExitPropagateBye },
    },
  );
  const structureId = defined(draw().structures?.[0].structureId);
  const entries = defined(draw().entries);
  for (const drawPosition of positions) {
    const participantId = defined(entries[drawPosition - 1]).participantId;
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
  }
  const first = (position: number) =>
    defined(
      matches().find((m) => m.structureId === structureId && m.roundNumber === 1 && m.roundPosition === position),
    );
  const a = first(1);
  const b = first(2);
  const c = winnerGoesTo(a);
  expect(b.winnerMatchUpId).toBe(c.matchUpId);
  return { a: a.matchUpId, b: b.matchUpId, c: c.matchUpId, first };
}

// Look at the arrival before the result is written. A second plan can
// otherwise hide an omitted position by trying the dual as two players.
function arrival(matchUpId: string, matchUpStatus: typeof WALKOVER | typeof COMPLETED) {
  const tournamentRecord = storedRecord();
  const view = buildOutcomeView({
    tournamentRecord,
    event: tournamentRecord.events?.[0],
    drawDefinition: draw(),
    inContextDrawMatchUps: matches(),
    request: { matchUpId, winningSide: 1, flags: { propagateRetirementAsExit: false } },
  });
  return pendingProducedArrival(view, { winningSide: 1, matchUpStatus, scoredTime: false });
}

function read() {
  return structuredClone({
    draw: standing().map((match) => ({ ...match, status: match.status ?? TO_BE_PLAYED })),
    scores: matches().map(({ matchUpId }) => ({
      scoreStringSide1: '',
      scoreStringSide2: '',
      sets: [],
      ...stored(matchUpId).score,
    })),
    receipts: matches().map(({ matchUpId }) => stored(matchUpId).sideExitProvenance ?? {}),
    assignments: draw().structures?.map((s) => positionAssignmentsOf(s)),
  });
}

describe.each([ADAPTIVE, LUCKY_DRAW])('%s with only positions 2 and 4 named', (drawType) => {
  const sources = ([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const).flatMap((matchUpStatus) =>
    [true, false].map((reverse) => ({ matchUpStatus, reverse })),
  );

  it.each(sources.flatMap((source) => [1, 2].map((side) => ({ ...source, side }))))(
    'protects the score after $matchUpStatus opposite a win by $side, reverse $reverse',
    ({ matchUpStatus, reverse, side }) => {
      function run(correct: boolean) {
        const { a, b, c } = start(drawType);
        if (reverse) enter(b, played(side));
        enter(a, correct ? { matchUpStatus } : walk);
        if (!reverse) enter(b, played(side));
        enter(c, played(1));
        if (correct) {
          expect(stored(c).drawPositions).toEqual([side + 2]);
          expect(stored(c).matchUpStatus).toBe(COMPLETED);
          expect(stored(c).score?.scoreStringSide1).toBe('6-1 6-1');
          const prepared = structuredClone(storedRecord());
          const call = playCall({ prepared, params: { drawId, matchUpId: a, outcome: walk } });
          expect(call.result.error).toStrictEqual(CANNOT_CHANGE_OUTCOME);
          expect(call.result.context?.blockingMatchUpId).toBe(c);
          expect(storedRecord()).toStrictEqual(prepared);
          expect(call.notices).toStrictEqual([]);
          enter(c, clear);
          enter(a, walk);
          enter(c, played(1));
        }
        return read();
      }
      expect(run(true)).toStrictEqual(run(false));
    },
  );

  const other: MatchUpOutcome[] = [
    played(1),
    played(2),
    walk,
    { ...played(1, '6-1 2-0'), matchUpStatus: RETIRED },
    both,
  ];
  it.each(
    sources.flatMap((source) =>
      other.map((outcome) => ({ ...source, outcome, peer: outcome.matchUpStatus, winner: outcome.winningSide })),
    ),
  )(
    'keeps the double walkover after $matchUpStatus, opposite $peer ($winner), reverse $reverse',
    ({ matchUpStatus, reverse, outcome }) => {
      function run(correct: boolean) {
        const { a, b, c } = start(drawType);
        if (reverse) enter(b, outcome);
        enter(a, correct ? { matchUpStatus } : walk);
        if (!reverse) enter(b, outcome);
        enter(c, both);
        if (correct) enter(a, walk);
        expect(stored(c).matchUpStatus).toBe(DOUBLE_WALKOVER);
        expect(stored(c).winningSide).toBeUndefined();
        expect(stored(c).drawPositions).toContain(1);
        return read();
      }
      expect(run(true)).toStrictEqual(run(false));
    },
  );
});

describe.each([SINGLES, DOUBLES, TEAM])('%s with reserved consolation seats and BYE propagation off', (eventType) => {
  it('keeps the reserved BYE when the other feeder sent an unnamed loser', () => {
    function run(correct: boolean) {
      const { a, b, first } = start(FIRST_MATCH_LOSER_CONSOLATION, 8, [2, 4], false, eventType);
      const d = loserGoesTo(first(1));
      const e = winnerGoesTo(d).matchUpId;
      enter(a, correct ? both : played(1));
      enter(b, played(2));
      if (correct) {
        expect(stored(e).matchUpStatus).toBe(BYE);
        enter(a, played(1));
      }
      expect(stored(e).drawPositions).toHaveLength(1);
      expect(winnerGoesTo(d).sides?.some((side) => side.bye)).toBe(true);
      expect(stored(e).matchUpStatus).toBe(BYE);
      expect(stored(e).winningSide).toBeUndefined();
      return read();
    }
    expect(run(true)).toStrictEqual(run(false));
  });

  it.each([false, true])('passes the other winner through a BYE to the waiting exit, reverse %s', (reverse) => {
    function run(correct: boolean) {
      const { first } = start(FIRST_MATCH_LOSER_CONSOLATION, 8, [], false, eventType);
      for (const position of [1, 2, 3, 4]) enter(first(position).matchUpId, played(1));
      const d = loserGoesTo(first(reverse ? 3 : 1));
      const other = loserGoesTo(first(reverse ? 1 : 3));
      const bye = winnerGoesTo(other);
      const last = winnerGoesTo(bye).matchUpId;
      const position = reverse ? 3 : 5;
      enter(d.matchUpId, correct ? both : walk);
      enter(other.matchUpId, walk);
      if (correct) {
        expect(stored(bye.matchUpId).drawPositions).toContain(position);
        expect(stored(last).drawPositions).toEqual([position]);
        expect(stored(last).matchUpStatus).toBe(WALKOVER);
        expect(stored(last).winningSide).toBe(reverse ? 1 : 2);
        expect(
          Object.values(stored(last).sideExitProvenance ?? {})
            .map((item) => item.sourceMatchUpId)
            .sort(),
        ).toEqual([d.matchUpId, bye.matchUpId].sort());
        enter(d.matchUpId, walk);
      }
      expect(stored(last).drawPositions).toEqual([3, 5]);
      expect(stored(last).matchUpStatus ?? TO_BE_PLAYED).toBe(TO_BE_PLAYED);
      expect(stored(last).winningSide).toBeUndefined();
      return read();
    }
    expect(run(true)).toStrictEqual(run(false));
  });

  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
    'awards a position already through its BYE when %s arrives',
    (matchUpStatus) => {
      function run(correct: boolean) {
        const { first } = start(FIRST_MATCH_LOSER_CONSOLATION, 8, [], false, eventType);
        for (const position of [1, 2, 3, 4]) enter(first(position).matchUpId, played(1));
        const d = loserGoesTo(first(1));
        const other = loserGoesTo(first(3));
        const bye = winnerGoesTo(d);
        const last = winnerGoesTo(bye).matchUpId;
        enter(d.matchUpId, correct ? both : played(1));
        enter(other.matchUpId, { matchUpStatus });
        if (correct) {
          expect(stored(last).matchUpStatus).toBe(DOUBLE_WALKOVER);
          enter(d.matchUpId, played(1));
        }
        const status = matchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER;
        expectAward(last, 3, 1, [bye.matchUpId, other.matchUpId], status);
        return read();
      }
      expect(run(true)).toStrictEqual(run(false));
    },
  );

  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
    'retains the other winner on relabelling a double exit to %s',
    (matchUpStatus) => {
      function run(correct: boolean) {
        const { first } = start(FIRST_MATCH_LOSER_CONSOLATION, 8, [2, 4], false, eventType);
        for (const position of [1, 2, 3, 4]) enter(first(position).matchUpId, played(1));
        const d = loserGoesTo(first(1));
        const other = loserGoesTo(first(3));
        const bye = winnerGoesTo(other);
        const last = winnerGoesTo(bye).matchUpId;
        const previous = matchUpStatus === DOUBLE_DEFAULT ? DOUBLE_WALKOVER : DOUBLE_DEFAULT;
        enter(d.matchUpId, { matchUpStatus: correct ? previous : matchUpStatus });
        expect(arrival(other.matchUpId, WALKOVER)).toMatchObject({
          drawPosition: 5,
          throughBye: { matchUpId: last },
          entry: { matchUpId: bye.matchUpId },
        });
        enter(other.matchUpId, walk);
        if (correct) {
          expectAward(last, 5, 2, [bye.matchUpId, d.matchUpId], previous === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER);
          enter(d.matchUpId, { matchUpStatus });
        }
        expectAward(last, 5, 2, [bye.matchUpId, d.matchUpId], matchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER);
        return read();
      }
      expect(run(true)).toStrictEqual(run(false));
    },
  );
});

function expectAward(id: string, position: number, side: number, feeders: string[], status: string = WALKOVER) {
  const match = stored(id);
  expect(match.matchUpStatus).toBe(status);
  expect(match.winningSide).toBe(side);
  expect(match.drawPositions).toEqual([position]);
  const receipts = defined(match.sideExitProvenance);
  expect(Object.keys(receipts).every((key) => key.startsWith('["winner",'))).toBe(true);
  expect(
    Object.values(receipts)
      .map((item) => item.sourceMatchUpId)
      .sort(),
  ).toEqual(feeders.sort());
}

describe.each([SINGLES, DOUBLES, TEAM])('%s with the same winner through two walkovers', (eventType) => {
  describe.each([COMPASS, FIRST_MATCH_LOSER_CONSOLATION])('%s', (drawType) => {
    const names = [
      { named: 'odd', positions: [1, 3, 5, 7] },
      { named: 'all', positions: [1, 2, 3, 4, 5, 6, 7, 8] },
    ];
    it.each(names.flatMap((seats) => [false, true].map((reverse) => ({ ...seats, reverse }))))(
      'keeps both feeder receipts with $named positions named, opposite half first $reverse',
      ({ positions, reverse }) => {
        function run(correct: boolean) {
          const { first, a, b, c } = start(drawType, 8, positions, true, eventType);
          const source = first(3);
          const other = winnerGoesTo(source);
          const last = winnerGoesTo(other).matchUpId;
          function opposite() {
            enter(a, both);
            enter(b, both);
          }
          function check() {
            expectAward(last, 5, 2, [c, other.matchUpId]);
            expect(Object.values(defined(stored(last).sideExitProvenance))).toEqual(
              expect.arrayContaining([
                { sourceMatchUpId: c, previousMatchUpStatus: DOUBLE_WALKOVER, matchUpStatus: WALKOVER },
                { sourceMatchUpId: other.matchUpId, previousMatchUpStatus: WALKOVER },
              ]),
            );
          }
          if (reverse) opposite();
          enter(source.matchUpId, correct ? played(1) : walk);
          enter(first(4).matchUpId, both);
          if (!reverse) opposite();
          if (correct) {
            check();
            enter(source.matchUpId, walk);
          }
          check();
          return read();
        }
        expect(run(true)).toStrictEqual(run(false));
      },
    );
  });
});

describe.each([SINGLES, DOUBLES, TEAM])('%s position through two automatic awards', (eventType) => {
  it.each([false, true])('takes both awards after a correction, opposite half first %s', (reverse) => {
    function run(correct: boolean) {
      const { first, a, b, c } = start(FEED_IN_CHAMPIONSHIP, 8, [2, 4], true, eventType);
      const other = winnerGoesTo(first(3));
      const last = winnerGoesTo(other).matchUpId;
      function opposite() {
        enter(first(3).matchUpId, both);
        enter(first(4).matchUpId, both);
      }
      if (reverse) opposite();
      enter(a, correct ? both : walk);
      enter(b, both);
      if (!reverse) opposite();
      if (correct) {
        expect(stored(last).matchUpStatus).toBe(DOUBLE_WALKOVER);
        enter(a, walk);
      }
      expectAward(c, 1, 1, [a, b]);
      expectAward(last, 1, 1, [c, other.matchUpId]);
      return read();
    }
    expect(run(true)).toStrictEqual(run(false));
  });

  it('sends an unnamed winner past the second award', () => {
    function run(correct: boolean) {
      const { first, a, b, c } = start(DOUBLE_ELIMINATION, 8, [2, 4], true, eventType);
      const other = winnerGoesTo(first(3));
      const next = winnerGoesTo(other);
      enter(a, correct ? both : walk);
      enter(b, both);
      enter(first(3).matchUpId, played(1));
      enter(first(4).matchUpId, played(1));
      enter(other.matchUpId, both);
      if (correct) enter(a, walk);
      expectAward(c, 1, 1, [a, b]);
      expectAward(next.matchUpId, 1, 1, [c, other.matchUpId]);
      expect(stored(winnerGoesTo(next).matchUpId).drawPositions).toEqual([1]);
      return read();
    }
    expect(run(true)).toStrictEqual(run(false));
  });

  it.each([true, false].flatMap((propagate) => [true, false].map((reverse) => ({ propagate, reverse }))))(
    'takes back the award and the returning player, propagate BYE $propagate, reverse $reverse',
    ({ propagate, reverse }) => {
      function run(correct: boolean) {
        const { first, a, b, c } = start(DOUBLE_ELIMINATION, 8, [2, 4], propagate, eventType);
        const crossing = vi.spyOn(placements, 'crossStructurePosition').mockClear();
        const other = winnerGoesTo(first(3));
        const next = winnerGoesTo(other);
        const last = winnerGoesTo(next).matchUpId;
        function opposite() {
          enter(first(3).matchUpId, both);
          enter(first(4).matchUpId, both);
        }
        if (reverse) {
          opposite();
          enter(b, walk);
        }
        enter(a, correct ? both : walk);
        if (!reverse) {
          enter(b, walk);
          opposite();
        }
        if (correct) {
          expectAward(c, 3, 2, [a, b]);
          expectAward(next.matchUpId, 3, 1, [c, other.matchUpId]);
          // Position 3 is earned but unnamed. The first crossing must return position 4 beside it.
          expect(crossing.mock.results[0]?.value).toBe(4);
          expect(stored(last).drawPositions).toEqual([3, 4]);
          enter(a, walk);
        }
        expect(stored(c).drawPositions).toEqual([1, 3]);
        expect(stored(next.matchUpId).drawPositions ?? []).toEqual([]);
        expect(stored(next.matchUpId).winningSide).toBeUndefined();
        expect(stored(last).drawPositions ?? []).toEqual([]);
        return read();
      }
      expect(run(true)).toStrictEqual(run(false));
    },
  );
});

describe.each([SINGLES, DOUBLES, TEAM])('%s opposite an abandoned match', (eventType) => {
  it.each([
    { names: 'none', positions: [], started: false },
    { names: 'none after a scoreless start', positions: [], started: true },
    { names: 'even', positions: [2, 4, 6, 8], started: false },
    { names: 'all', positions: [1, 2, 3, 4, 5, 6, 7, 8], started: false },
  ])('awards the waiting exit when a winner replaces the abandonment, names $names', ({ positions, started }) => {
    function run(replace: boolean) {
      const { a, b, c } = start(FIRST_MATCH_LOSER_CONSOLATION, 8, positions, true, eventType);
      if (replace) {
        enter(b, { matchUpStatus: ABANDONED });
        if (started) enter(a, { matchUpStatus: IN_PROGRESS });
      }
      const arrivals = vi.spyOn(directions, 'planDoubleExitArrivals').mockClear();
      enter(a, both);
      if (replace && !positions.includes(3)) {
        const first = arrivals.mock.results[0]?.value;
        expect(first?.find((op) => op.op === 'setMatchUpResult' && op.matchUpId === c)).toMatchObject({
          matchUpStatus: WALKOVER,
        });
        expect(arrival(b, COMPLETED)).toMatchObject({ drawPosition: 3, earned: true, entry: { matchUpId: c } });
      }
      const waiting = structuredClone(stored(c));
      enter(b, played(1, '7-5 7-5'));
      expectAward(c, 3, 2, [a, b]);
      expect(waiting.matchUpStatus).toBe(WALKOVER);
      expect(waiting.winningSide).toBeUndefined();
      expect(waiting.drawPositions ?? []).toEqual([]);
      expect(Object.values(defined(waiting.sideExitProvenance))).toStrictEqual([
        { sourceMatchUpId: a, previousMatchUpStatus: DOUBLE_WALKOVER, matchUpStatus: WALKOVER },
      ]);
      return read();
    }
    expect(run(true)).toStrictEqual(run(false));
  });
});
