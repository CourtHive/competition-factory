import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import {
  at,
  enter,
  matches,
  played,
  drawId,
  generate,
  generateTeams,
  lines,
  standing,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { draw, retainEnteredLineUps, snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { EXIT_SCORE_LINES } from '@Query/matchUps/exitScoreLines';
import {
  ABANDONED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  NOT_PLAYED,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import {
  MODIFY_POSITION_ASSIGNMENTS,
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { TALLY } from '@Constants/extensionConstants';
import { FEED_IN_CHAMPIONSHIP, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function apply(matchUpId: string, outcome: MatchUpOutcome) {
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = submit(matchUpId, outcome);
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  return call;
}

function submit(matchUpId: string, outcome: MatchUpOutcome) {
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  expect(call.result.success).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  return call;
}

const scores = [
  { matchUpFormat: 'SET3-S:6/TB7', set: { side1Score: 3, side2Score: 1 } },
  { matchUpFormat: 'SET3-S:6/TB7', set: { side1Score: 6, side2Score: 1, winningSide: 1 } },
  { matchUpFormat: 'SET1-S:TB10', set: { side1TiebreakScore: 10, side2TiebreakScore: 8 } },
  { matchUpFormat: 'SET2XA-S:TB10', set: { side1TiebreakScore: 10, side2TiebreakScore: 8 } },
] as const;
it.each([SINGLES, DOUBLES].flatMap((eventType) => scores.map((item) => ({ ...item, eventType }))))(
  'sets NOT_PLAYED without the submitted points in $eventType $matchUpFormat $set',
  ({ eventType, matchUpFormat, set }) => {
    setClock('2026-10-25T00:01:00.000Z');
    const start = () => {
      generate({ drawSize: 4, eventType, matchUpFormat });
      return at('Main', 1).matchUpId;
    };
    const id = start();
    const score = { sets: [{ setNumber: 1, ...set }] };
    const { result, notices } = apply(id, { matchUpStatus: NOT_PLAYED, score });
    expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
    expect(notices.map((item) => item.split(' ')[0])).toStrictEqual([
      MODIFY_DRAW_DEFINITION,
      MODIFY_MATCHUP,
      UPDATE_INCONTEXT_MATCHUP,
    ]);
    expect(stored(id).matchUpStatus).toBe(NOT_PLAYED);
    expect(stored(id).score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
    expect(stored(id)).not.toHaveProperty('winningSide');
    expect(stored(id)).not.toHaveProperty('sideExitProvenance');
    apply(id, clear);
    expect(stored(id).matchUpStatus).toBe(TO_BE_PLAYED);
    const open = standing();
    const raw = snapshot().record;
    const fresh = start();
    expect(standing()).toStrictEqual(open);
    apply(fresh, clear);
    expect(snapshot().record).toStrictEqual(raw);
  },
);

it.each(['dual', 'line'])('sets NOT_PLAYED on a team %s and clears it again', (kind) => {
  setClock('2026-10-25T00:01:00.000Z');
  const start = () => {
    generateTeams({ drawSize: 2 });
    const dual = at('Main', 1);
    const target = kind === 'line' ? defined(lines(dual)[0]) : dual;
    return { id: target.matchUpId, dualId: dual.matchUpId };
  };
  const fresh = start();
  const open = standing();
  // Match the draw's factory stamp with the same public clear.
  apply(fresh.id, clear);
  const raw = snapshot();
  const { id, dualId } = start();
  const score = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
  // Direct dual results can also change the line receipts.
  const write = kind === 'line' ? apply : submit;
  const { result, notices } = write(id, { matchUpStatus: NOT_PLAYED, score });
  expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
  expect(notices.map((item) => item.split(' ')[0])).toStrictEqual([
    MODIFY_DRAW_DEFINITION,
    MODIFY_MATCHUP,
    ...(kind === 'line' ? [MODIFY_MATCHUP] : []),
    UPDATE_INCONTEXT_MATCHUP,
  ]);
  expect(stored(id)).toMatchObject({
    matchUpStatus: NOT_PLAYED,
    score: { scoreStringSide1: '', scoreStringSide2: '' },
  });
  expect(stored(id)).not.toHaveProperty('winningSide');
  expect(stored(id)).not.toHaveProperty('sideExitProvenance');
  if (kind === 'line') expect(stored(dualId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(dualId)).not.toHaveProperty('winningSide');
  apply(id, clear);
  expect(stored(id).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(standing()).toStrictEqual(open);
  // Entering even an unplayed result stores the teams' actual line-ups.
  retainEnteredLineUps(raw, 1);
  expect(snapshot().record).toStrictEqual(raw.record);
});

// A projected set can otherwise contribute games to the dual even
// though the line will have no points. Check the public result here
// independently of which writer is used.
it('does not count discarded games in a dual tallied by games', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({
    drawSize: 4,
    tieFormat: {
      collectionDefinitions: [
        {
          collectionId: 'singles',
          collectionName: 'Singles',
          matchUpType: SINGLES,
          matchUpFormat: 'SET3-S:6/TB7',
          matchUpCount: 3,
          scoreValue: 1,
        },
      ],
      winCriteria: { aggregateValue: true },
    },
  });
  const dual = at('Main', 1);
  const { matchUpId } = defined(lines(dual)[0]);
  const open = standing();
  const prepared = structuredClone(storedRecord());
  const score = { sets: [{ setNumber: 1, side1Score: 1, side2Score: 2 }] };
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome: { matchUpStatus: NOT_PLAYED, score } } });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.result).toStrictEqual({ success: true, connectedStructures: undefined });
  expect(stored(matchUpId).score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
  expect(stored(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(dual.matchUpId)).not.toHaveProperty('score');
  apply(matchUpId, clear);
  expect(standing()).toStrictEqual(open);
});

// These corrections must keep the whole public answer even where
// the next match, a team or its group also needs a write.
const discarded: MatchUpOutcome = {
  matchUpStatus: NOT_PLAYED,
  score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] },
};

function submitDiscarded(matchUpId: string) {
  const call = submit(matchUpId, discarded);
  expect(call.result).toStrictEqual({ success: true, connectedStructures: undefined });
  expect(stored(matchUpId).matchUpStatus).toBe(NOT_PLAYED);
  expect(stored(matchUpId).score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
  return call.notices;
}

it.each([SINGLES, DOUBLES])('keeps the receipt when reversing a winner beside a double exit in %s', (eventType) => {
  setClock('2026-10-25T00:01:00.000Z');
  generate({ eventType, drawSize: 8 });
  enter(at('Main', 1, 3), { matchUpStatus: DOUBLE_WALKOVER });
  const source = at('Main', 1, 4);
  const target = at('Main', 2, 2);
  enter(source, played(1, '6-1 6-2'));
  submitDiscarded(source.matchUpId);
  const receipt = { previousMatchUpStatus: NOT_PLAYED, sourceMatchUpId: source.matchUpId };
  const key = JSON.stringify(['winner', source.structureId, source.matchUpId]);
  expect(stored(target.matchUpId).sideExitProvenance?.[key]).toStrictEqual(receipt);
  // The current removal keeps this receipt through a clear.
  enter(source, clear);
  expect(stored(target.matchUpId).sideExitProvenance?.[key]).toStrictEqual(receipt);
  const open = standing();
  generate({ eventType, drawSize: 8 });
  enter(at('Main', 1, 3), { matchUpStatus: DOUBLE_WALKOVER });
  expect(standing()).toStrictEqual(open);
});

const singles = {
  collectionId: 'singles',
  collectionName: 'Singles',
  matchUpType: SINGLES,
  matchUpFormat: 'SET3-S:6/TB7',
  matchUpCount: 3,
};

it('stores both team positions when the draw has no line-ups', () => {
  setClock('2026-10-25T00:01:00.000Z');
  const tieFormat = { collectionDefinitions: [{ ...singles, matchUpValue: 1 }], winCriteria: { valueGoal: 2 } };
  generate({ drawSize: 4, eventType: TEAM, tieFormat });
  const dual = at('Main', 1);
  submitDiscarded(defined(lines(dual)[0]).matchUpId);
  expect(stored(dual.matchUpId).sides).toMatchObject([
    { drawPosition: 1, displaySideNumber: 1 },
    { drawPosition: 2, displaySideNumber: 2 },
  ]);
});

function announcedIds(notices: string[]) {
  return notices
    .filter((item) => item.startsWith(UPDATE_INCONTEXT_MATCHUP + ' '))
    .map((item) => JSON.parse(item.slice(item.indexOf(' ') + 1)).inContextMatchUp.matchUpId);
}

it('announces the dual before its unplayed line after automatic scoring resumes', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawSize: 4 });
  const dual = at('Main', 1);
  const line = defined(lines(dual)[2]);
  expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  enter(line, played(1));
  expect(engine.setMatchUpStatus({ drawId, matchUpId: dual.matchUpId, enableAutoCalc: true }).success).toBe(true);
  expect(stored(dual.matchUpId)).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-0' } });

  const ids = announcedIds(submitDiscarded(line.matchUpId));
  expect(ids).toStrictEqual([dual.matchUpId, line.matchUpId]);
  expect(stored(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(dual.matchUpId)).not.toHaveProperty('score');
});

it('announces only the unplayed line when its team match was already automatic and unscored', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawSize: 4 });
  const dual = at('Main', 1);
  expect(engine.setMatchUpStatus({ drawId, matchUpId: dual.matchUpId, enableAutoCalc: true }).success).toBe(true);
  const line = defined(lines(dual)[2]);
  expect(stored(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect.soft(stored(dual.matchUpId)).not.toHaveProperty('score');

  const ids = announcedIds(submitDiscarded(line.matchUpId));
  expect(ids).toStrictEqual([line.matchUpId]);
  expect(stored(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(dual.matchUpId)).not.toHaveProperty('score');
});

it('announces the group tally after a direct team correction discards the games', () => {
  setClock('2026-10-25T00:01:00.000Z');
  const tieFormat = { collectionDefinitions: [{ ...singles, scoreValue: 1 }], winCriteria: { aggregateValue: true } };
  generateTeams({ drawType: ROUND_ROBIN, drawSize: 4, tieFormat });
  for (const m of matches()) expect(engine.disableTieAutoCalc({ drawId, matchUpId: m.matchUpId }).success).toBe(true);
  const dual = defined(matches().find((m) => m.roundNumber === 1));
  enter(defined(lines(dual)[0]), played(1, '6-1 6-2'));
  enter(dual, {
    matchUpStatus: COMPLETED,
    winningSide: 1,
    score: {
      sets: [{ setNumber: 1, side1Score: 12, side2Score: 3, winningSide: 1 }],
      scoreStringSide1: '12-3',
      scoreStringSide2: '3-12',
    },
  });
  const games = () => {
    const group = defined(structuresOf(defined(draw().structures)[0]))[0];
    return defined(positionAssignmentsOf(group))
      .map((assignment) => firstClassOrExtension({ element: assignment, attribute: 'tally', name: TALLY })?.gamesWon)
      .filter((n) => n)
      .sort((a, b) => a - b);
  };
  expect(games()).toStrictEqual([3, 12]);
  const notices = submitDiscarded(dual.matchUpId);
  expect(games()).toStrictEqual([]);
  expect(notices.some((item) => item.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '))).toBe(true);
});

it('keeps the empty line receipt when score text replaces an abandoned dual', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawSize: 4 });
  const dual = at('Main', 1);
  const { matchUpId } = dual;
  enter(dual, {
    matchUpStatus: ABANDONED,
    score: { sets: [{ setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 }] },
  });
  enter(defined(lines(dual)[0]), discarded);
  const { result, notices } = submit(matchUpId, {
    matchUpStatus: NOT_PLAYED,
    score: { scoreStringSide1: '3-1', scoreStringSide2: '1-3' },
  });
  expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
  const receipt = { name: EXIT_SCORE_LINES, value: { lineIds: [] } };
  expect(stored(matchUpId)).toMatchObject({ extensions: [receipt] });
  expect(notices.map((item) => item.split(' ')[0])).toStrictEqual([
    MODIFY_DRAW_DEFINITION,
    MODIFY_MATCHUP,
    UPDATE_INCONTEXT_MATCHUP,
  ]);
  const { matchUp } = JSON.parse(defined(notices[1]).slice(MODIFY_MATCHUP.length + 1));
  const { inContextMatchUp } = JSON.parse(defined(notices[2]).slice(UPDATE_INCONTEXT_MATCHUP.length + 1));
  expect(matchUp.matchUpId).toBe(matchUpId);
  expect(matchUp.extensions).toContainEqual(receipt);
  expect(inContextMatchUp).toMatchObject({ matchUpId, _exitScoreLines: receipt.value });
});

it('reopens the defaulted next match when NOT_PLAYED is entered again on a dual', () => {
  setClock('2026-10-25T00:01:00.000Z');
  const tieFormat = { collectionDefinitions: [{ ...singles, matchUpValue: 1 }], winCriteria: { valueGoal: 2 } };
  const start = () => generate({ drawType: FEED_IN_CHAMPIONSHIP, drawSize: 4, eventType: TEAM, tieFormat });
  start();
  const dual = at('Main', 1);
  const next = at('Main', 2).matchUpId;
  const first = { setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 };
  enter(dual, { matchUpStatus: COMPLETED, winningSide: 2 }, { disableAutoCalc: true });
  enter(at('Main', 2), { ...discarded, matchUpStatus: DEFAULTED }, { propagateExitStatus: true });
  enter(dual, { matchUpStatus: NOT_PLAYED, score: { sets: [first] } });
  expect(stored(next).matchUpStatus).toBe(DEFAULTED);
  expect(Object.keys(defined(stored(next).sideExitProvenance))).toHaveLength(1);
  expect(stored(next).schedule?.scoredTime).toBeDefined();
  const again: MatchUpOutcome = {
    matchUpStatus: NOT_PLAYED,
    score: { sets: [first, { ...first, setNumber: 2, side2Score: 2 }] },
  };
  const { result, notices } = submit(dual.matchUpId, again);
  expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
  expect(stored(next).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(next)).not.toHaveProperty('sideExitProvenance');
  expect(stored(next)).not.toHaveProperty('schedule.scoredTime');
  expect(notices.map((item) => item.split(' ')[0])).toStrictEqual([
    MODIFY_DRAW_DEFINITION,
    MODIFY_MATCHUP,
    MODIFY_MATCHUP,
    UPDATE_INCONTEXT_MATCHUP,
  ]);
  const corrected = standing();
  submit(dual.matchUpId, clear);
  const cleared = standing();
  start();
  expect(standing()).toStrictEqual(cleared);
  enter(at('Main', 1), again, { disableAutoCalc: true });
  expect(standing()).toStrictEqual(corrected);
});
