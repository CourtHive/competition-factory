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
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { draw, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { SINGLES, DOUBLES } from '@Constants/eventConstants';
import {
  BYE,
  TO_BE_PLAYED,
  COMPLETED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { ADAPTIVE, LUCKY_DRAW, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

const walk: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
const both: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };

function enter(matchUpId: string, outcome: MatchUpOutcome | typeof clear) {
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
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
  generate(
    { drawType, drawSize, automated: false, eventType },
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

function read() {
  return structuredClone({
    draw: standing(),
    receipts: matches().map(({ matchUpId }) => stored(matchUpId).sideExitProvenance),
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

describe.each([SINGLES, DOUBLES])('%s with reserved consolation seats and BYE propagation off', (eventType) => {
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
      expect(stored(e).drawPositions).toEqual([1]);
      expect(stored(e).matchUpStatus).toBe(BYE);
      expect(stored(e)).not.toHaveProperty('winningSide');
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
      expect(stored(last).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(stored(last)).not.toHaveProperty('winningSide');
      return read();
    }
    expect(run(true)).toStrictEqual(run(false));
  });
});
