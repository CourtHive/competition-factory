import { at, drawId, generate, matches, played, winnerGoesTo } from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { draw, stored } from './clearRecord';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { BYE, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS, INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

function start(eventType: string, named: number[], required = false, drawType: string = SINGLE_ELIMINATION) {
  setClock('2026-10-25T00:01:00.000Z');
  generate(
    { eventType, drawType, drawSize: 8, automated: false, ...(eventType === TEAM && { tieFormat: threeSingles }) },
    required ? undefined : { scoring: { requireParticipantsForScoring: false } },
  );
  const structureId = defined(draw().structures?.[0].structureId);
  const entries = defined(draw().entries);
  for (const drawPosition of named) {
    const participantId = defined(entries[drawPosition - 1]).participantId;
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition, participantId }).success).toBe(true);
  }
  return structureId;
}

function enter(matchUpId: string, outcome: MatchUpOutcome, team = false) {
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...(team && { disableAutoCalc: true }) } });
  expect(call.arrayStack).toBe(true);
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  return call.notices
    .filter((n) => n.startsWith(MODIFY_MATCHUP + ' '))
    .map((n) => JSON.parse(n.slice(MODIFY_MATCHUP.length + 1)).matchUp.matchUpId);
}

function results() {
  const keys = ['drawPositions', 'matchUpStatus', 'winningSide', 'score', 'sideExitProvenance', 'matchUpStatusCodes'];
  return structuredClone(
    matches().map(({ matchUpId }) =>
      Object.fromEntries(Object.entries(stored(matchUpId)).filter(([key]) => keys.includes(key))),
    ),
  );
}

function waiting(matchUpId: string, required = false) {
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared: structuredClone(prepared), params: { drawId, matchUpId, outcome: played(1) } });
  expect(call.result.error).toStrictEqual(required ? INVALID_MATCHUP_STATUS : MISSING_ASSIGNMENTS);
  expect(call.notices).toStrictEqual([]);
  expect(storedRecord()).toStrictEqual(prepared);
}

describe.each([SINGLES, DOUBLES, TEAM])('a position through a BYE, %s', (eventType) => {
  function through(assigned: boolean) {
    const structureId = start(eventType, assigned ? [1, 3, 4, 5, 6, 7, 8] : [4, 6, 8]);
    expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 2 }).success).toBe(true);
    const source = at('Main', 1, 2);
    enter(source.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, eventType === TEAM);
    const meeting = winnerGoesTo(source);
    expect(stored(meeting.matchUpId).drawPositions).toStrictEqual([1, 4]);
    return meeting;
  }

  it('sends the arrived position on when it wins by walkover', () => {
    function play(assigned: boolean) {
      const meeting = through(assigned);
      const before = results();
      const changed = enter(meeting.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, eventType === TEAM);
      const next = winnerGoesTo(meeting).matchUpId;
      expect(stored(next).drawPositions).toStrictEqual([1]);
      expect(changed).toContain(next);
      return { before, after: results() };
    }
    expect(play(false)).toStrictEqual(play(true));
  });

  it('still needs both names under the default policy', () => {
    const structureId = start(eventType, [3, 4], true);
    expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 2 }).success).toBe(true);
    enter(at('Main', 1, 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, eventType === TEAM);
    waiting(at('Main', 2).matchUpId, true);
  });
});

describe.each([SINGLES, DOUBLES])('playing after the BYE, %s', (eventType) => {
  it('takes a score, but only once both positions arrive', () => {
    const structureId = start(eventType, []);
    expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 2 }).success).toBe(true);
    const meeting = at('Main', 2);
    waiting(meeting.matchUpId);
    enter(at('Main', 1, 2).matchUpId, played(1));
    enter(meeting.matchUpId, played(1));
    expect(stored(at('Main', 3).matchUpId).drawPositions).toStrictEqual([1]);
  });

  it('still waits for a qualifier after a BYE', () => {
    const structureId = start(eventType, []);
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition: 1, qualifier: true }).success).toBe(true);
    expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 2 }).success).toBe(true);
    enter(at('Main', 1, 2).matchUpId, played(1));
    waiting(at('Main', 2).matchUpId);
  });

  it('lets two earlier winners play the final after both advance through BYEs', () => {
    const main = start(eventType, [], false, FIRST_MATCH_LOSER_CONSOLATION);
    const ordered = (id: string) =>
      matches()
        .filter((m) => m.structureId === id)
        .sort((a, b) => (a.roundNumber ?? 0) - (b.roundNumber ?? 0) || (a.roundPosition ?? 0) - (b.roundPosition ?? 0));
    const retirement: MatchUpOutcome = { ...played(1, '6-1 2-0'), matchUpStatus: RETIRED };
    for (const m of ordered(main)) enter(m.matchUpId, retirement);
    const other = defined(draw().structures?.[1].structureId);
    for (const m of ordered(other).filter((m) => m.roundNumber === 1)) enter(m.matchUpId, retirement);
    for (const m of ordered(other).filter((m) => m.roundNumber === 2))
      expect(stored(m.matchUpId).matchUpStatus).toBe(BYE);
    const final = defined(ordered(other).pop());
    expect(stored(final.matchUpId).drawPositions).toStrictEqual([3, 5]);
    enter(final.matchUpId, retirement);
    expect(stored(final.matchUpId).winningSide).toBe(1);
  });
});
