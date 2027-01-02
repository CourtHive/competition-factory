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
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import {
  MISSING_ASSIGNMENTS,
  CANNOT_CHANGE_OUTCOME,
  INCOMPATIBLE_MATCHUP_STATUS,
  INVALID_VALUES,
  INVALID_MATCHUP_STATUS,
  CANNOT_CHANGE_WINNING_SIDE,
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
  DOUBLE_DEFAULT,
  DEFAULTED,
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

type Profile = { eventType: string; lines: boolean; named: boolean; required: boolean };
function setup(row: Arrival, profile: Profile, standing: boolean, status: string) {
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
    ...profile,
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
function tableCalls({ eventType, lines }: Profile) {
  const hand = eventType === TEAM && !lines;
  function send(id: string, outcome: object, flags: object = {}) {
    return submit(id, outcome, { ...(hand && { disableAutoCalc: true }), ...flags });
  }
  function score(id: string, winner: number, flags: object = {}) {
    if (lines) {
      const pair = stored(id).tieMatchUps?.slice(0, 2) ?? [];
      expect(pair).toHaveLength(2);
      for (const line of pair) {
        const reply = send(line.matchUpId, played(winner), flags);
        if (reply !== 'ok') return reply;
      }
      return 'ok';
    }
    if (!hand) return send(id, played(winner), flags);
    const set = {
      setNumber: 1,
      winningSide: winner,
      side1Score: winner === 1 ? 2 : 0,
      side2Score: winner === 2 ? 2 : 0,
    };
    return send(id, { matchUpStatus: COMPLETED, winningSide: winner, score: { sets: [set] } }, flags);
  }
  function enter(id: string, status: string) {
    if (status === TO_BE_PLAYED) return 'ok';
    if (status === COMPLETED) return score(id, 1);
    return send(id, status === WALKOVER ? walk : { matchUpStatus: status });
  }
  function feed(row: Arrival, match: ReturnType<typeof setup>) {
    if (row === 'through a bye' || row === 'same winner' || row === 'exchange')
      return score(match.source, row === 'same winner' ? 1 : 2, match.flags);
    return send(match.source, match.outcome, match.flags);
  }
  return { send, enter, feed };
}

// A missing line participant prevents the opening score itself. All
// reachable refusals below are checked for an unchanged record and silence.
function expectations(row: Arrival, status: string, cell: Cell, profile: Profile) {
  const { eventType, lines, named, required } = profile;
  const team = eventType === TEAM;
  const notReady =
    required &&
    row !== 'same winner' &&
    row !== 'exchange' &&
    (status === SUSPENDED || status === IN_PROGRESS || (cell === missing && !(lines && status === COMPLETED)));
  // Dev releases the call-off only in these dual corrections.
  const released =
    team &&
    (status === ABANDONED || status === CANCELLED) &&
    ((row === 'exchange' && (lines || !named)) || (row === 'same winner' && !lines && named));
  const expectedScore = team ? '2-0' : '6-1 6-1';
  const exchangeLocked =
    team && row === 'exchange' && (status === SUSPENDED || status === IN_PROGRESS || isResult(status));
  const lineMissing = lines && !named && row === 'through a bye' && cell !== missing;
  let error: string | undefined;
  if (cell === locked || cell === invalid || cell === blocked) error = cell;
  if (exchangeLocked) error = CANNOT_CHANGE_WINNING_SIDE.code;
  if (lineMissing) error = missing;
  return { notReady, released, expectedScore, error };
}

function check(row: Arrival, status: string, cell: Cell, profile: Profile) {
  const { send, enter, feed } = tableCalls(profile);
  const { notReady, released, expectedScore, error } = expectations(row, status, cell, profile);
  const refused = !!error;
  const match = setup(row, profile, false, status);
  const { target, other } = match;
  const second = row === 'second double exit';
  const carried = cell === 'carry' || cell === 'award';
  const loser = row === 'loser exit';
  const settled = isResult(status);
  if (notReady) {
    expect(enter(target, status)).toBe(INVALID_MATCHUP_STATUS.code);
    return;
  }
  expect(enter(target, status)).toBe(cell === missing ? missing : 'ok');
  const before = receiver(target);
  expect(before).toStrictEqual({
    status: cell === missing ? TO_BE_PLAYED : status,
    winner: settled && cell !== missing ? 1 : undefined,
    score: status === COMPLETED && cell !== missing ? expectedScore : undefined,
    positions: places(row, settled),
    receipts: {},
  });
  if (second) {
    expect(send(other, doubleExit)).toBe(refused ? cell : 'ok');
    expect(receiver(target)).toStrictEqual(
      refused ? before : { ...before, status: cell === 'award' ? WALKOVER : status, receipts: receipt(3) },
    );
  }
  if (cell !== missing && !(second && refused)) expect(feed(row, match)).toBe(error ?? 'ok');
  const award = second ? DOUBLE_WALKOVER : WALKOVER;
  const standingStatus = released ? TO_BE_PLAYED : before.status;
  const actual = receiver(target);
  expect(actual).toStrictEqual({
    ...before,
    positions: row === 'exchange' && !refused ? [1, 4] : before.positions,
    status: cell === 'award' ? award : standingStatus,
    receipts: carried ? { ...(second && receipt(3)), ...receipt(loser ? 2 : 4) } : {},
  });
  const seen = read();

  freshCheck(row, status, cell, profile, seen, actual, refused, released);
}

function places(row: Arrival, settled: boolean) {
  if (row === 'through a bye') return [1, 4];
  if (row === 'loser exit') return [1, 2];
  if (row === 'same winner' || row === 'exchange') return [1, 3];
  return settled ? [5, 7] : [];
}

function freshCheck(
  row: Arrival,
  status: string,
  cell: Cell,
  profile: Profile,
  seen: ReturnType<typeof read>,
  actual: ReturnType<typeof receiver>,
  refused: boolean,
  released: boolean,
) {
  const { named } = profile;
  const { send, feed, enter } = tableCalls(profile);
  const carried = cell === 'carry' || cell === 'award';
  const second = row === 'second double exit';
  const award = second ? DOUBLE_WALKOVER : WALKOVER;
  const fresh = setup(row, profile, !refused && cell !== missing, status);
  if (!refused && cell !== missing) {
    if (second) expect(send(fresh.other, doubleExit)).toBe('ok');
    expect(feed(row, fresh)).toBe('ok');
  }
  if (cell !== missing && !released)
    expect(enter(fresh.target, status)).toBe(carried && status !== TO_BE_PLAYED ? locked : 'ok');
  // Once automatic, the receiving exit cannot be overwritten in the reverse order.
  expect(receiver(fresh.target)).toStrictEqual(cell === 'carry' ? { ...actual, status: award } : actual);
  if (cell === 'carry') return;
  if (row === 'same winner' && profile.lines) {
    // Dev keeps the manually awarded walkover when the same team
    // subsequently wins its lines. Both orders store the same lines.
    const place = 'Main 1 2';
    const freshState = read();
    const atSource = (s: typeof seen) => s.draw.find((m) => m.at === place);
    expect(atSource(seen)).toMatchObject({ status: WALKOVER, winner: 1, score: undefined });
    expect(atSource(freshState)).toMatchObject({ status: COMPLETED, winner: 1, score: '2-0' });
    expect(atSource(seen)?.lines).toStrictEqual(atSource(freshState)?.lines);
    const rest = (s: typeof seen) => ({
      ...s,
      draw: s.draw.filter((m) => m.at !== place),
      results: s.results.filter((m) => m.matchUpId !== fresh.source),
    });
    expect(rest(seen)).toStrictEqual(rest(freshState));
  } else if (row === 'exchange' && isResult(status) && !named && !refused) {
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

for (const [eventType, lines] of [
  [SINGLES, false],
  [DOUBLES, false],
  [TEAM, false],
  [TEAM, true],
] as const)
  for (const mode of ['open', 'named', 'default']) {
    const profile = { eventType, lines, named: mode !== 'open', required: mode === 'default' };
    for (const row of rows) {
      const expected = decisions(profile.named)[row];
      // There is no line score for an unnamed team. In these rows the
      // preparation itself needs two such scores, before the receiving call.
      const needsLine = lines && !profile.named;
      if (needsLine && (row === 'same winner' || row === 'exchange')) continue;
      const cases = columns
        .map((status, i) => ({ status, cell: expected[i]! }))
        .filter(({ status }) => !needsLine || row === 'through a bye' || !isResult(status));
      it.each(cases)(
        eventType + (lines ? ' by lines ' : ' ') + mode + ' ' + row + ' with $status',
        ({ status, cell }) => check(row, status, cell, profile),
      );
    }
  }

// A loser receipt can wait under an entered status. Taking the receipt
// back does not withdraw a player from the receiving match.
for (const [eventType, lines] of [
  [SINGLES, false],
  [DOUBLES, false],
  [TEAM, false],
  [TEAM, true],
] as const) {
  for (const named of [false, true]) {
    const label = (named ? 'named ' : 'open ') + eventType + (lines ? ' by lines' : '');
    it(label + ' advances a winner replacing a double default under an abandonment', () => {
      function play(replace: boolean) {
        const { put } = start({
          drawType: FIRST_MATCH_LOSER_CONSOLATION,
          eventType,
          lines,
          named,
          keep: () => false,
          doubleExitPropagateBye: false,
        });
        const source = main(1);
        const target = at('Consolation', 1).matchUpId;
        const abandoned = { matchUpStatus: ABANDONED };
        if (replace) {
          put(target, abandoned);
          expect(stored(target)).not.toHaveProperty('sideExitProvenance');
          put(source, { matchUpStatus: DOUBLE_DEFAULT });
          expect(stored(target)).toMatchObject(abandoned);
          for (const id of [main(2), target]) {
            expect(Object.values(stored(id).sideExitProvenance ?? {})).toStrictEqual([
              { sourceMatchUpId: source, matchUpStatus: DEFAULTED, previousMatchUpStatus: DOUBLE_DEFAULT },
            ]);
          }
        }
        put(source, { matchUpStatus: WALKOVER, winningSide: 2 });
        if (!replace && !named) put(target, abandoned);
        expect(stored(main(2)).drawPositions).toStrictEqual([2]);
        expect(stored(main(2))).not.toHaveProperty('sideExitProvenance');
        expect(stored(target)).not.toHaveProperty('sideExitProvenance');
        expect(receiver(target).status).toBe(named ? TO_BE_PLAYED : ABANDONED);
        return read();
      }
      const actual = play(true);
      expect(actual).toStrictEqual(play(false));
      if (named) {
        // Same as dev, not judged right. A named loser arrives and the
        // call-off disappears. Entering it last on a fresh draw keeps it.
        const target = at('Consolation', 1).matchUpId;
        expect(
          submit(target, { matchUpStatus: ABANDONED }, eventType === TEAM && !lines ? { disableAutoCalc: true } : {}),
        ).toBe('ok');
        expect(receiver(target).status).toBe(ABANDONED);
      }
    });
  }
}

for (const [eventType, lines] of [
  [SINGLES, false],
  [DOUBLES, false],
  [TEAM, false],
  [TEAM, true],
] as const) {
  for (const mode of ['open', 'named', 'default']) {
    const named = mode !== 'open';
    if (lines && !named) continue;
    it.each([ABANDONED, CANCELLED])(
      eventType + (lines ? ' by lines ' : ' ') + mode + ' same loser carries a walkover into %s',
      (matchUpStatus) => {
        function play(replace: boolean) {
          const { score, put } = start({
            drawType: FIRST_ROUND_LOSER_CONSOLATION,
            eventType,
            lines,
            named,
            required: mode === 'default',
          });
          const source = main(1, 2);
          const target = at('Consolation', 1).matchUpId;
          if (replace) score(source, 2);
          put(target, { matchUpStatus });
          const before = receiver(target);
          expect(before.status).toBe(matchUpStatus);
          expect(stored(target)).not.toHaveProperty('sideExitProvenance');
          const call = put(source, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: true });
          const after = receiver(target);
          expect(after.receipts).toStrictEqual(receipt(2));
          expect(after.positions).toStrictEqual(before.positions);
          expect(after.winner).toBeUndefined();
          expect(after.score).toBeUndefined();
          expect(stored(source)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
          expect(at('Consolation', 1).sides?.[1]?.participantId).toBe(at('Main', 1, 2).sides?.[0]?.participantId);
          return { reply: call.result, after, state: read() };
        }
        const actual = play(true);
        const fresh = play(false);
        expect(fresh.after.status).toBe(matchUpStatus);
        // Fully named individuals keep dev's replacement by an automatic
        // walkover. The decision on the open path is the same as fresh.
        const status = named && eventType !== TEAM ? WALKOVER : matchUpStatus;
        expect(actual.after).toStrictEqual({ ...fresh.after, status });
        expect(actual.reply).toStrictEqual(fresh.reply);
        if (!named) expect(actual.state).toStrictEqual(fresh.state);
      },
    );
  }
}
