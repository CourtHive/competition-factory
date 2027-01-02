import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { at, drawId, played } from './ruleExamples/standingDraw';
import { main, read, start } from './openReceiver';
import { afterEach, expect, it } from 'vitest';
import { stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import {
  MISSING_ASSIGNMENTS,
  CANNOT_CHANGE_OUTCOME,
  INCOMPATIBLE_MATCHUP_STATUS,
  INVALID_VALUES,
} from '@Constants/errorConditionConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  SINGLE_ELIMINATION,
  DOUBLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  WALKOVER,
  DOUBLE_WALKOVER,
  SUSPENDED,
  IN_PROGRESS,
  ABANDONED,
  CANCELLED,
  COMPLETED,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const columns = [TO_BE_PLAYED, SUSPENDED, IN_PROGRESS, ABANDONED, CANCELLED, WALKOVER, COMPLETED];
const rows = [
  'through a bye',
  'same winner',
  'exchange',
  'loser exit',
  'first double exit',
  'second double exit',
] as const;
type Arrival = (typeof rows)[number];
const doubleExit = { matchUpStatus: DOUBLE_WALKOVER };
const walk = { matchUpStatus: WALKOVER, winningSide: 1 };

// Columns are in the order above. "keep" has no receipt. A carried exit can
// either leave the entered status intact or decide the receiver. The first
// double exit on an open path records current behaviour, not a ruling on it.
const missing = MISSING_ASSIGNMENTS.code;
const locked = CANNOT_CHANGE_OUTCOME.code;
const invalid = INVALID_VALUES.code;
const blocked = INCOMPATIBLE_MATCHUP_STATUS.code;
type Cell = 'keep' | 'carry' | 'award' | typeof missing | typeof locked | typeof invalid | typeof blocked;
function decisions(named: boolean): Record<Arrival, Cell[]> {
  const first = named ? 'carry' : 'award';
  const progress = named ? 'award' : invalid;
  return {
    'through a bye': ['keep', 'keep', 'keep', 'keep', 'keep', missing, missing],
    'same winner': ['keep', 'keep', 'keep', 'keep', 'keep', 'keep', 'keep'],
    exchange: ['keep', 'keep', 'keep', 'keep', 'keep', 'keep', 'keep'],
    'loser exit': ['award', progress, progress, 'carry', 'carry', locked, locked],
    'first double exit': ['award', blocked, blocked, first, first, blocked, blocked],
    'second double exit': ['award', blocked, blocked, first, first, blocked, blocked],
  };
}

function setup(row: Arrival, named: boolean, standing: boolean, status: string) {
  const drawType = {
    'through a bye': FIRST_MATCH_LOSER_CONSOLATION,
    'same winner': SINGLE_ELIMINATION,
    exchange: FEED_IN_CHAMPIONSHIP,
    'loser exit': FIRST_ROUND_LOSER_CONSOLATION,
    'first double exit': DOUBLE_ELIMINATION,
    'second double exit': DOUBLE_ELIMINATION,
  }[row];
  const pair = row === 'first double exit' || row === 'second double exit';
  const { put, score } = start({
    drawType,
    named,
    byes: row === 'through a bye' ? [2] : [],
    keep: (n) => (pair ? (n === 5 || n === 7) && (status === WALKOVER || status === COMPLETED) : n % 2 === 1),
  });

  prepare(row, standing, pair, isResult(status), put, score);
  const source = main(1, pair ? 4 : 2);
  const other = main(1, 3);
  if (row === 'through a bye')
    return { source, other, target: at('Consolation', 2).matchUpId, outcome: played(2), flags: {} };
  if (row === 'loser exit')
    return {
      source,
      other,
      target: at('Consolation', 1).matchUpId,
      outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
      flags: { propagateExitStatus: true },
    };
  if (pair) return { source, other, target: main(2, 2), outcome: doubleExit, flags: {} };
  const flags = row === 'exchange' && !standing ? { allowChangePropagation: true } : {};
  return { source, other, target: main(2), outcome: played(row === 'same winner' ? 1 : 2), flags };
}
function isResult(status: string) {
  return status === WALKOVER || status === COMPLETED;
}
function prepare(
  row: Arrival,
  standing: boolean,
  pair: boolean,
  settled: boolean,
  put: ReturnType<typeof start>['put'],
  score: ReturnType<typeof start>['score'],
) {
  if (settled) {
    if (row === 'loser exit') {
      score(main(1), 2);
      if (!standing) score(main(1, 2), 2);
    }
    if (pair && !standing) score(main(1, 4), 1);
    if (pair && (!standing || row === 'first double exit')) score(main(1, 3), 1);
  }
  if (row === 'same winner' || row === 'exchange') {
    score(main(1), 1);
    if (!standing) {
      if (row === 'same winner') put(main(1, 2), walk);
      else score(main(1, 2), 1);
    }
  }
}
function submit(matchUpId: string, outcome: object, flags: object = {}) {
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome, ...flags } });
  if (call.result.error) {
    expect(call.notices).toStrictEqual([]);
    expect(storedRecord()).toStrictEqual(prepared);
    return call.result.error.code;
  }
  expect(call.result.success).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  return 'ok';
}

function receiver(id: string) {
  const m = stored(id);
  return {
    status: m.matchUpStatus ?? TO_BE_PLAYED,
    winner: m.winningSide,
    score: m.score?.scoreStringSide1 || undefined,
    positions: m.drawPositions ?? [],
    receipts: m.sideExitProvenance ?? {},
  };
}

function receipt(position: number) {
  const source = at('Main', 1, position);
  const loser = position === 2;
  const key = JSON.stringify([loser ? 'loser' : 'winner', source.structureId, source.matchUpId]);
  return {
    [key]: {
      sourceMatchUpId: source.matchUpId,
      matchUpStatus: WALKOVER,
      previousMatchUpStatus: loser ? WALKOVER : DOUBLE_WALKOVER,
    },
  };
}

// A refusal leaves only the accepted prefix on the new draw. Otherwise put
// the standing feeder results on first, omitting the result that was replaced.
function check(row: Arrival, status: string, cell: Cell, named: boolean) {
  const { target, source, other, flags, outcome } = setup(row, named, false, status);
  const second = row === 'second double exit';
  const carried = cell === 'carry' || cell === 'award';
  const refused = cell === locked || cell === invalid || cell === blocked;
  const loser = row === 'loser exit';
  const settled = isResult(status);
  expect(enter(target, status)).toBe(cell === missing ? missing : 'ok');
  const before = receiver(target);
  expect(before).toStrictEqual({
    status: cell === missing ? TO_BE_PLAYED : status,
    winner: settled && cell !== missing ? 1 : undefined,
    score: status === COMPLETED && cell !== missing ? '6-1 6-1' : undefined,
    positions: places(row, settled),
    receipts: {},
  });
  if (second) {
    expect(submit(other, doubleExit)).toBe(refused ? cell : 'ok');
    expect(receiver(target)).toStrictEqual(
      refused ? before : { ...before, status: cell === 'award' ? WALKOVER : status, receipts: receipt(3) },
    );
  }
  if (cell !== missing && !(second && refused)) expect(submit(source, outcome, flags)).toBe(refused ? cell : 'ok');
  const award = second ? DOUBLE_WALKOVER : WALKOVER;
  const actual = receiver(target);
  expect(actual).toStrictEqual({
    ...before,
    positions: row === 'exchange' ? [1, 4] : before.positions,
    status: cell === 'award' ? award : before.status,
    receipts: carried ? { ...(second && receipt(3)), ...receipt(loser ? 2 : 4) } : {},
  });
  const seen = read();

  freshCheck(row, status, cell, named, seen, actual);
}

function places(row: Arrival, settled: boolean) {
  if (row === 'through a bye') return [1, 4];
  if (row === 'loser exit') return [1, 2];
  if (row === 'same winner' || row === 'exchange') return [1, 3];
  return settled ? [5, 7] : [];
}

function enter(id: string, status: string) {
  if (status === TO_BE_PLAYED) return 'ok';
  if (status === COMPLETED) return submit(id, played(1));
  return submit(id, status === WALKOVER ? walk : { matchUpStatus: status });
}

function freshCheck(
  row: Arrival,
  status: string,
  cell: Cell,
  named: boolean,
  seen: ReturnType<typeof read>,
  actual: ReturnType<typeof receiver>,
) {
  const refused = cell === locked || cell === invalid || cell === blocked;
  const carried = cell === 'carry' || cell === 'award';
  const second = row === 'second double exit';
  const award = second ? DOUBLE_WALKOVER : WALKOVER;
  const fresh = setup(row, named, !refused && cell !== missing, status);
  if (!refused && cell !== missing) {
    if (second) expect(submit(fresh.other, doubleExit)).toBe('ok');
    expect(submit(fresh.source, fresh.outcome, fresh.flags)).toBe('ok');
  }
  if (cell !== missing) expect(enter(fresh.target, status)).toBe(carried && status !== TO_BE_PLAYED ? locked : 'ok');
  // Once automatic, the receiving exit cannot be overwritten in the reverse order.
  expect(receiver(fresh.target)).toStrictEqual(cell === 'carry' ? { ...actual, status: award } : actual);
  if (cell === 'carry') return;
  if (row === 'exchange' && isResult(status) && !named) {
    // Same as dev. The losing participant is seated elsewhere in consolation.

    const seat = (state: typeof seen, key: string) => state.draw.find((m) => m.at === key)?.players;
    const loser = seat(seen, 'Main 1 2')?.[0];
    expect(loser).toBeTruthy();
    expect(seat(seen, 'Consolation 2 2')?.[0]).toBe(loser);
    expect(seat(seen, 'Consolation 1 1')?.[1]).toBeFalsy();
    expect(seat(read(), 'Consolation 1 1')?.[1]).toBe(loser);
    expect(seat(read(), 'Consolation 2 2')?.[0]).toBeFalsy();
    expect(seen.results).toStrictEqual(read().results);
  } else expect(seen).toStrictEqual(read());
}

for (const named of [false, true])
  for (const row of rows) {
    const expected = decisions(named)[row];
    it.each(columns.map((status, i) => ({ status, cell: expected[i]! })))(
      (named ? 'named ' : 'open ') + row + ' with $status',
      ({ status, cell }) => check(row, status, cell, named),
    );
  }
