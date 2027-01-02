import { unplacedDoubleExit } from '@Mutate/matchUps/outcome/plan/planShared';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { at, byId, drawId, generate, matches, played, standing } from './ruleExamples/standingDraw';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { stored } from './clearRecord';
import { afterEach, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { MISSING_DRAW_POSITIONS } from '@Constants/errorConditionConstants';
import {
  ABANDONED,
  COMPLETED,
  DEFAULTED,
  RETIRED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  WALKOVER,
  BYE,
} from '@Constants/matchUpStatusConstants';
import {
  DOUBLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  LUCKY_DRAW,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function start(eventType: string, drawType: string, drawSize = 8, automated = false) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  const team = eventType === TEAM;
  generate(
    { drawType, drawSize, eventType, automated, ...(team && { tieFormat: threeSingles }) },
    { scoring: { requireParticipantsForScoring: false } },
  );
  const score = team
    ? {
        matchUpStatus: COMPLETED,
        winningSide: 1,
        score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 0, winningSide: 1 }] },
      }
    : played(1);
  function put(round: number, position: number, outcome: object, params: object = {}) {
    const prepared = structuredClone(storedRecord());
    const matchUpId = at('Main', round, position).matchUpId;
    const call = playCall({
      prepared,
      params: { drawId, matchUpId, outcome, ...(team && { disableAutoCalc: true }), ...params },
    });
    expect(call.result.success, JSON.stringify(call.result)).toBe(true);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  }
  return { put, score };
}

function movement() {
  const all = matches();
  const place = (m: (typeof all)[number]) => [m.structureName, m.roundNumber, m.roundPosition];
  const source = (id?: string) => place(byId(id));
  return all.map((m) => {
    const raw = stored(m.matchUpId);
    return {
      at: place(m),
      positions: raw.drawPositions ?? [],
      status: m.matchUpStatus,
      winner: m.winningSide,
      receipts: Object.entries(raw.sideExitProvenance ?? {}).map(([key, { sourceMatchUpId, ...mark }]) => {
        const [role, structureId, id] = JSON.parse(key);
        expect(structureId).toBe(byId(id).structureId);
        return { role, from: source(id), source: source(sourceMatchUpId), ...mark };
      }),
    };
  });
}

for (const drawType of [SINGLE_ELIMINATION, DOUBLE_ELIMINATION]) {
  it(`${drawType} an abandoned feeder does not supply a second receipt`, () => {
    function play(kind: string) {
      const { put } = start(kind, drawType);
      put(1, 3, { matchUpStatus: ABANDONED });
      const before = movement();
      put(1, 4, { matchUpStatus: DOUBLE_DEFAULT });
      const target = stored(at('Main', 2, 2).matchUpId);
      expect(target.matchUpStatus).toBe(DEFAULTED);
      expect(Object.values(target.sideExitProvenance ?? {}).map((mark) => mark.sourceMatchUpId)).toStrictEqual([
        at('Main', 1, 4).matchUpId,
      ]);
      return [before, movement()];
    }
    const individual = play(SINGLES);
    expect(play(DOUBLES)).toStrictEqual(individual);
    expect(play(TEAM)).toStrictEqual(individual);
  });
}

it('a prior win reserves the first-loss bye even before the loser is named', () => {
  function play(kind: string) {
    const { put, score } = start(kind, FIRST_MATCH_LOSER_CONSOLATION);
    put(1, 4, { matchUpStatus: DEFAULTED, winningSide: 1 });
    put(1, 3, score);
    const before = movement();
    put(2, 2, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: true });

    expect(at('Consolation', 2, 2).matchUpStatus).toBe(BYE);
    return [before, movement()];
  }
  const individual = play(SINGLES);
  expect(play(DOUBLES)).toStrictEqual(individual);
  expect(play(TEAM)).toStrictEqual(individual);
});

it('a winning position arrives without cancelling an abandonment', () => {
  function play(kind: string, reverse: boolean) {
    const { put, score } = start(kind, SINGLE_ELIMINATION);
    const abandoned = { matchUpStatus: ABANDONED };
    if (reverse) put(2, 2, abandoned);
    put(1, 3, score);
    if (!reverse) put(2, 2, abandoned);
    const target = stored(at('Main', 2, 2).matchUpId);
    expect(target.matchUpStatus).toBe(ABANDONED);
    expect(target.drawPositions).toEqual([5]);
    const first = movement();
    put(1, 3, score);
    expect(movement()).toStrictEqual(first);
    return first;
  }
  const fresh = play(SINGLES, false);
  for (const kind of [SINGLES, DOUBLES, TEAM]) {
    expect(play(kind, false)).toStrictEqual(fresh);
    expect(play(kind, true)).toStrictEqual(fresh);
  }
});

for (const kind of [SINGLES, DOUBLES, TEAM])
  for (const exit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT]) {
    it(`${kind} replaces ${exit} with a default before selection as on dev`, () => {
      const { put, score } = start(kind, LUCKY_DRAW, 6, true);
      for (const i of [1, 2, 3]) put(1, i, score);
      expect(at('Main', 2, 1).drawPositions?.filter(Boolean) ?? []).toEqual([]);
      expect(unplacedDoubleExit(at('Main', 2, 1))).toBe(false);
      put(2, 1, { matchUpStatus: exit });
      expect(unplacedDoubleExit(at('Main', 2, 1))).toBe(true);
      const id = at('Main', 2, 1).matchUpId;
      const previous = structuredClone(stored(id));
      expect(previous.matchUpStatus).toBe(exit);
      expect(previous).not.toHaveProperty('drawPositions');
      const result = { matchUpStatus: DEFAULTED, winningSide: 1 };
      const extra = { allowChangePropagation: true };
      put(2, 1, result, extra);
      const correctedMatch = stored(id);
      expect(correctedMatch).toMatchObject(result);
      expect(correctedMatch).not.toHaveProperty('drawPositions');
      expect(correctedMatch).not.toHaveProperty('sideExitProvenance');
      expect(correctedMatch.score?.sets ?? []).toEqual([]);
      const corrected = standing();
      const opening = start(kind, LUCKY_DRAW, 6, true);
      for (const i of [1, 2, 3]) opening.put(1, i, opening.score);
      const expected = standing().map((m) => (m.at === 'Main 2 1' ? { ...m, status: DEFAULTED, winner: 1 } : m));
      expect(corrected).toStrictEqual(expected);
    });
  }

for (const kind of [SINGLES, DOUBLES])
  for (const status of [COMPLETED, RETIRED]) {
    it(kind + ' cannot replace a double exit before selection with ' + status, () => {
      const { put, score } = start(kind, LUCKY_DRAW, 6, true);
      for (const i of [1, 2, 3]) put(1, i, score);
      put(2, 1, { matchUpStatus: DOUBLE_WALKOVER });
      const matchUpId = at('Main', 2, 1).matchUpId;
      expect(stored(matchUpId)).not.toHaveProperty('drawPositions');
      const prepared = structuredClone(storedRecord());
      const outcome = { ...played(1, status === COMPLETED ? '6-1 6-1' : '6-1 2-0'), matchUpStatus: status };
      const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
      expect(call.result.error?.code).toBe(MISSING_DRAW_POSITIONS.code);
      expect(call.notices).toStrictEqual([]);
      expect(storedRecord()).toStrictEqual(prepared);
    });
  }
