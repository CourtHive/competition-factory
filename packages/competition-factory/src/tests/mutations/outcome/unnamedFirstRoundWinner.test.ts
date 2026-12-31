import {
  at,
  clear,
  drawId,
  generate,
  lines,
  played,
  players,
  standing,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { INVALID_MATCHUP_STATUS, MISSING_ASSIGNMENTS, RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  vi.restoreAllMocks();
  engine.reset();
});

function start(eventType: string, requireParticipantsForScoring = false) {
  setClock('2026-10-25T00:01:00.000Z');
  generate(
    { drawSize: 4, eventType, automated: false, ...(eventType === TEAM && { tieFormat: threeSingles }) },
    { scoring: { requireParticipantsForScoring } },
  );
  const one = at('Main', 1);
  const two = at('Main', 1, 2);
  const next = winnerGoesTo(one);
  expect(winnerGoesTo(two).matchUpId).toBe(next.matchUpId);
  expect([...players(one), ...players(two)].filter(Boolean)).toHaveLength(0);
  return { one, two, next };
}

function send(matchUpId: string, outcome: MatchUpOutcome | typeof clear, manual = false, refusal?: string) {
  const prepared = structuredClone(storedRecord());
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const entry = playCall({
    prepared,
    params: { drawId, matchUpId, outcome, ...(manual && { disableAutoCalc: true }) },
  });
  expect.soft(rec).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
  if (refusal) {
    expect(entry.result.error?.code).toBe(refusal);
    expect(entry.notices).toStrictEqual([]);
    expect(storedRecord()).toStrictEqual(prepared);
  } else {
    expect(entry.result.success, JSON.stringify(entry.result)).toBe(true);
    assertResultNotices({ ...entry, recordBefore: JSON.stringify(prepared) });
  }
  return entry;
}

describe.each([SINGLES, DOUBLES, TEAM])('unnamed positions in %s', (eventType) => {
  const manual = eventType === TEAM;
  const result = (winningSide: number): MatchUpOutcome =>
    manual
      ? {
          winningSide,
          matchUpStatus: COMPLETED,
          score: {
            sets: [
              {
                setNumber: 1,
                winningSide,
                side1Score: winningSide === 1 ? 2 : 0,
                side2Score: winningSide === 2 ? 2 : 0,
              },
            ],
            scoreStringSide1: winningSide === 1 ? '2-0' : '0-2',
            scoreStringSide2: winningSide === 1 ? '0-2' : '2-0',
          },
        }
      : played(winningSide);
  const win = (id: string, side: number) => send(id, result(side), manual);
  it.each([1, 2])('advances position %i with the score and moves only the winning position on correction', (side) => {
    const { one, two, next } = start(eventType);
    const { result: answer, notices } = win(one.matchUpId, side);
    expect(answer).toStrictEqual({ success: true, context: {} });
    expect(notices.filter((n) => n.startsWith(MODIFY_MATCHUP + ' '))).toHaveLength(2);
    expect(stored(one.matchUpId)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: side,
      score: result(side).score,
    });
    expect(stored(next.matchUpId)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [side] });
    expect(stored(next.matchUpId)).not.toHaveProperty('sideExitProvenance');
    const first = snapshot().record;
    win(one.matchUpId, side);
    expect(snapshot().record).toStrictEqual(first);
    win(two.matchUpId, 1);
    expect(stored(next.matchUpId).drawPositions).toStrictEqual([side, 3]);
    const swap = win(one.matchUpId, 3 - side);
    expect(stored(next.matchUpId).drawPositions).toStrictEqual([3 - side, 3]);
    const changed = snapshot().record;
    const actual = standing();
    send(one.matchUpId, clear, manual);
    expect(stored(next.matchUpId).drawPositions).toStrictEqual([3]);
    const cleared = snapshot().record;
    start(eventType);
    win(two.matchUpId, 1);
    if (manual) {
      send(one.matchUpId, clear, true);
      // The existing native clear keeps two empty numbered sides. A
      // fresh team match has no sides key. Check this sole difference
      // before comparing the rest of the saved record.
      const source = defined(
        matchUpsOf(cleared.events?.[0]?.drawDefinitions?.[0]?.structures?.[0])?.find(
          (m) => m.matchUpId === one.matchUpId,
        ),
      );
      expect(source.sides).toStrictEqual([{ sideNumber: 1 }, { sideNumber: 2 }]);
      expect(stored(one.matchUpId)).not.toHaveProperty('sides');
      delete source.sides;
    }
    expect(cleared).toStrictEqual(snapshot().record);
    expect(win(one.matchUpId, 3 - side).result).toStrictEqual(swap.result);
    expect(actual).toStrictEqual(standing());
    expect(changed).toStrictEqual(snapshot().record);
  });
  it('holds both positions once the receiver is played', () => {
    const { one, two, next } = start(eventType);
    win(one.matchUpId, 1);
    win(two.matchUpId, 2);
    win(next.matchUpId, 1);
    send(one.matchUpId, clear, manual, RESULTS_DOWNSTREAM.code);
  });
  it('respects the requirement for named participants', () => {
    const { one } = start(eventType, true);
    send(one.matchUpId, result(1), manual, INVALID_MATCHUP_STATUS.code);
  });
});

it('leaves automatic team scoring to the lines', () => {
  const { one, next } = start(TEAM);
  send(one.matchUpId, { winningSide: 1 }, false, INVALID_MATCHUP_STATUS.code);
  for (const line of lines(one).slice(0, 2)) send(defined(line).matchUpId, played(1), false, MISSING_ASSIGNMENTS.code);
  expect(stored(one.matchUpId)).not.toHaveProperty('winningSide');
  expect(stored(next.matchUpId).drawPositions).toStrictEqual([]);
});
