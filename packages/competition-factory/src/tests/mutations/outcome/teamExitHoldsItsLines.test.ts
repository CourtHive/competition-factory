import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { exitScoreLines } from '@Query/matchUps/exitScoreLines';
import { expectTeamWinnerRefused } from '@Tests/testHarness/outcome/manualTeamWinner';
import { DISABLE_AUTO_CALC } from '@Constants/extensionConstants';
import { INVALID_DATE, INVALID_MATCHUP_STATUS, INVALID_SCORE } from '@Constants/errorConditionConstants';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as legacy from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { CLEAR_SCORE, SCORE } from '@Constants/matchUpActionConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { drawId, stored, snapshot, frozenInstant } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { describe, expect, it, vi, afterEach } from 'vitest';

// constants and types
import {
  ABANDONED,
  CANCELLED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  DEFAULTED,
  RETIRED,
  WALKOVER,
  TO_BE_PLAYED,
  COMPLETED,
  IN_PROGRESS,
  NOT_PLAYED,
  SUSPENDED,
} from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
function start(drawType: string = SINGLE_ELIMINATION, format: object = tieFormat) {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, drawType, drawId, tieFormat: format, eventType: TEAM } as any],
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
  const teams = defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps)
    .filter((m) => m.tieMatchUps)
    .map((m) => stored(m.matchUpId));
  const dual = defined(teams.find((m) => m.roundNumber === 1 && (drawType === ROUND_ROBIN || m.roundPosition === 1)));
  const lines = defined(dual.tieMatchUps);
  const send = ({ matchUpId }: { matchUpId: string }, outcome: MatchUpOutcome) => {
    const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true });
    expect(result).toMatchObject({ success: true });
    return result;
  };
  const matches = () =>
    structuredClone(
      teams.map(({ matchUpStatus, drawPositions, sides, ...rest }) => ({
        matchUpStatus,
        drawPositions,
        sides: sides?.map(({ sideNumber, lineUp }) => ({ sideNumber, lineUp })),
        ...Object.fromEntries(
          Object.entries(rest).filter(([k]) =>
            [
              'score',
              'winningSide',
              'sideExitProvenance',
              'matchUpStatusCode',
              'sideStatusCodes',
              'statusReasons',
            ].includes(k),
          ),
        ),
      })),
    );
  return { dual, lines, send, matches, teams };
}
const exits: MatchUpOutcome[] = [
  { matchUpStatus: CANCELLED },
  { matchUpStatus: ABANDONED },
  { matchUpStatus: WALKOVER, winningSide: 1 },
  { matchUpStatus: DEFAULTED, winningSide: 1 },
  { matchUpStatus: RETIRED, winningSide: 1 },
  { matchUpStatus: DOUBLE_WALKOVER },
  { matchUpStatus: DOUBLE_DEFAULT },
];
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  setSubscriptions({ subscriptions: {} });
});
it.each(exits)('records both wins under $matchUpStatus and counts them once the team exit is cleared', (exit) => {
  const { dual, lines, send, matches } = start();
  send(dual, exit);
  const before = matches();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const notified = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
  for (const line of lines.slice(0, 2)) {
    notified.mockClear();
    const result = send(line, { winningSide: 2 });
    expect(result.tieMatchUpResult).toStrictEqual({ success: true, score: dual.score });
    expect(line.winningSide).toBe(2);
    expect(matches()).toStrictEqual(before);
    expect(notified.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId)).toEqual([
      line.matchUpId,
    ]);
  }
  send(dual, clear);
  expect(dual).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2, score: { scoreStringSide1: '0-2' } });
  expect(lines.map((l) => l.winningSide)).toEqual([2, 2, undefined]);
  const settled = matches();
  const fresh = start();
  for (const line of fresh.lines.slice(0, 2)) fresh.send(line, { winningSide: 2 });
  expect(settled).toStrictEqual(fresh.matches());
  expect(recorder).not.toHaveBeenCalled();
});
it.each(exits)('a single win under $matchUpStatus counts once the exit is cleared', (exit) => {
  const { dual, lines, send } = start();
  send(dual, exit);
  send(lines[0], { winningSide: 2 });
  send(dual, clear);
  expect(dual).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '0-1' } });
  expect(dual).not.toHaveProperty('winningSide');
  expect(lines[0].winningSide).toBe(2);
});
it.each([SINGLE_ELIMINATION, ROUND_ROBIN])(
  'only points earned before the double default can come off it in %s',
  (drawType) => {
    for (const first of [0, 1]) {
      const { dual, lines, send } = start(drawType);
      send(lines[0], { winningSide: 1 });
      send(dual, { matchUpStatus: DOUBLE_DEFAULT });
      send(lines[1], { winningSide: 1 });
      expect(dual.score?.scoreStringSide1).toBe('1-0');
      send(lines[first], clear);
      expect(dual.matchUpStatus).toBe(DOUBLE_DEFAULT);
      if (first) expect(dual.score?.scoreStringSide1).toBe('1-0');
      else expect(dual).not.toHaveProperty('score');
      send(dual, clear);
      expect(dual).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-0' } });
    }
  },
);

it.each(exits)('the order of the lines and $matchUpStatus changes only the score held at the decision', (exit) => {
  function play(earlier: boolean) {
    const { send, dual, lines, matches } = start();
    if (earlier) send(lines[0], { winningSide: 1 });
    send(dual, exit);
    const score = structuredClone(dual.score);
    if (!earlier) send(lines[0], { winningSide: 1 });
    send(lines[1], { winningSide: 2 });
    expect(dual.score).toStrictEqual(score);
    const standing = matches();
    return standing.map(({ score: _held, ...result }) => result);
  }
  expect(play(true)).toStrictEqual(play(false));
});

it.each([CANCELLED, ABANDONED] as const)(
  'keeps the stored score and reason of a team match marked %s',
  (matchUpStatus) => {
    const { dual, lines, send } = start();
    send(lines[0], { winningSide: 1 });
    send(dual, { matchUpStatus, matchUpStatusCode: 'OA' });
    const score = structuredClone(dual.score);
    expect(score?.scoreStringSide1).toBe(matchUpStatus === CANCELLED ? '' : '1-0');
    send(lines[1], { winningSide: 2 });
    expect(dual).toMatchObject({ matchUpStatus, matchUpStatusCode: 'OA' });
    expect(dual.score).toStrictEqual(score);
    send(dual, clear);
    expect(dual).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-1' } });
    expect(dual).not.toHaveProperty('matchUpStatusCode');
    expect(dual).not.toHaveProperty('extensions');
  },
);

it('remembers which line counted across a reload and drops the marker as soon as the distinction goes away', () => {
  const { dual, lines, send } = start();
  const marker = () => stored(dual.matchUpId).extensions?.find((e) => e.name === 'exitScoreLines');
  send(lines[0], { winningSide: 1 });
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(marker()).toBeUndefined();
  send(lines[1], { winningSide: 2 });
  expect(marker()?.value).toStrictEqual([lines[0].matchUpId]);
  expect(engine.setState(structuredClone(storedRecord())).success).toBe(true);
  send(lines[1], clear);
  expect(marker()).toBeUndefined();
  expect(stored(dual.matchUpId).score?.scoreStringSide1).toBe('1-0');
  send(lines[1], { winningSide: 2 });
  send(lines[0], clear);
  expect(marker()).toBeUndefined();
  expect(stored(dual.matchUpId)).not.toHaveProperty('score');
  send(dual, clear);
  expect(stored(dual.matchUpId).score?.scoreStringSide1).toBe('0-1');
});

it('offers line and team clears when the same winner can keep playing', () => {
  const { dual, lines, send, teams } = start();
  const other = defined(teams.find((m) => m.roundNumber === 1 && m.matchUpId !== dual.matchUpId));
  const final = defined(teams.find((m) => m.roundNumber === 2));
  send(dual, { matchUpStatus: WALKOVER, winningSide: 1 });
  for (const line of defined(other.tieMatchUps).slice(0, 2)) send(line, { winningSide: 1 });
  send(defined(final.tieMatchUps?.[0]), { winningSide: 1 });
  for (const line of lines.slice(0, 2)) send(line, { winningSide: 1 });
  const offered = (matchUpId: string) =>
    engine.matchUpActions({ drawId, matchUpId }).validActions?.some((a) => a.type === CLEAR_SCORE);
  expect(offered(lines[0].matchUpId)).toBe(true);
  expect(offered(dual.matchUpId)).toBe(true);
  const before = structuredClone(final);
  send(dual, clear);
  expect(dual).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  expect(final).toStrictEqual(before);
});

it.each([
  { notes: 'Line finished' },
  { schedule: { startTime: '10:00', endTime: '11:30' } },
  { notes: 'Late start', schedule: { startTime: '10:00' } },
])('records a deciding line with %j without moving the team', (extra) => {
  const { dual, lines, send, matches } = start();
  send(dual, { matchUpStatus: WALKOVER, winningSide: 1 });
  send(lines[0], { winningSide: 2 });
  const before = matches();
  const record = vi.spyOn(recording, 'recordWholeCall');
  const line = lines[1];
  const result = engine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome: { winningSide: 2 }, ...extra });
  expect(result.success).toBe(true);
  expect(line.winningSide).toBe(2);
  expect(matches()).toStrictEqual(before);
  if ('notes' in extra) expect(line.notes).toBe(extra.notes);
  if ('schedule' in extra) expect(line.timeItems?.length).toBeGreaterThan(0);
  expect(record).not.toHaveBeenCalled();
});

it.each([{ notes: 'Team plays on' }, { schedule: { startTime: '10:00' } }])(
  'settles the team clear carrying %j',
  (extra) => {
    const { dual, lines, send, matches } = start();
    send(dual, { matchUpStatus: WALKOVER, winningSide: 1 });
    for (const line of lines.slice(0, 2)) send(line, { winningSide: 2 });
    const record = vi.spyOn(recording, 'recordWholeCall');
    const result = engine.setMatchUpStatus({ drawId, matchUpId: dual.matchUpId, outcome: clear, ...extra });
    expect(result.success).toBe(true);
    expect(dual).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2, score: { scoreStringSide1: '0-2' } });
    if ('notes' in extra) expect(dual.notes).toBe(extra.notes);
    if ('schedule' in extra) expect(dual.timeItems?.length).toBeGreaterThan(0);
    expect(record).not.toHaveBeenCalled();
    const settled = matches();
    const fresh = start();
    for (const line of fresh.lines.slice(0, 2)) fresh.send(line, { winningSide: 2 });
    expect(settled).toStrictEqual(fresh.matches());
  },
);

it('drops old counted line IDs when the team decision becomes a walkover', () => {
  const { dual, lines, send } = start();
  send(lines[0], { winningSide: 1 });
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 1 });
  send(lines[1], { winningSide: 2 });
  expect(dual.extensions?.some((e) => e.name === 'exitScoreLines')).toBe(true);
  send(dual, { matchUpStatus: WALKOVER, winningSide: 1 });
  expect(dual).not.toHaveProperty('score');
  expect(dual.extensions?.find((e) => e.name === 'exitScoreLines')).toBeUndefined();
  send(lines[0], clear);
  expect(dual).not.toHaveProperty('score');
});

it.each([...exits, { winningSide: 1 } as MatchUpOutcome, undefined])(
  'a note changes only the addressed team or line under %j',
  (exit) => {
    vi.setSystemTime(new Date(frozenInstant));
    const write = (noted: boolean) => {
      const { dual, lines } = start();
      const changes: ReturnType<typeof snapshot>['record'][] = [];
      const writer = vi.spyOn(legacy, 'setMatchUpState');
      const written = new Map<string, string>();
      const record = vi.spyOn(recording, 'recordWholeCall');
      const calls: [typeof dual, MatchUpOutcome][] = [];
      if (exit) calls.push([dual, exit]);
      if (exit?.matchUpStatus === DOUBLE_DEFAULT) calls.push([dual, exit]);
      calls.push([lines[0], { winningSide: 2 }], [lines[1], { winningSide: 2 }], [dual, clear]);
      for (const [target, outcome] of calls) {
        const notes = 'Result ' + changes.length;
        const result = engine.setMatchUpStatus({
          drawId,
          matchUpId: target.matchUpId,
          outcome,
          propagateExitStatus: true,
          ...(target === dual && outcome.winningSide && !outcome.matchUpStatus && { disableAutoCalc: true }),
          ...(noted && { notes }),
        });
        expect(result.success).toBe(true);
        if (noted) written.set(target.matchUpId, notes);
        const { entities, record: state } = snapshot();
        for (const { content } of entities.values()) {
          if (!('matchUpId' in content)) continue;
          if ('notes' in content) {
            expect(content.notes).toEqual(written.get(content.matchUpId));
            delete content.notes;
          }
        }
        if (noted) expect(target.notes).toBe(notes);
        changes.push(state);
      }
      expect(record).not.toHaveBeenCalled();
      expect(writer).not.toHaveBeenCalled();
      writer.mockRestore();
      record.mockRestore();
      return changes;
    };
    expect(write(true)).toStrictEqual(write(false));
  },
);

it('checks the surviving points after a deduction and a reload', () => {
  const { dual, lines, send } = start();
  send(lines[0], { winningSide: 1 });
  send(lines[1], { winningSide: 2 });
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 1 });
  send(lines[2], { winningSide: 2 });
  expect(dual.score?.scoreStringSide1).toBe('1-1');
  expect(engine.setState(structuredClone(storedRecord())).success).toBe(true);
  send(lines[1], clear);
  const held = stored(dual.matchUpId);
  expect(held.score?.scoreStringSide1).toBe('1-0');
  expect(held.tieMatchUps?.[2].winningSide).toBe(2);
  const violations = () => drawInvariants(storedRecord()).filter((v) => v.rule === 'tie-score');
  expect(violations()).toStrictEqual([]);
  const set = defined(held.score?.sets?.[0]);
  set.side1Score = 2;
  expect(violations()).toMatchObject([{ matchUpId: dual.matchUpId }]);
});

it('ignores a leftover marker on a reopened match when the next default is entered', () => {
  const { dual, lines, send } = start();
  dual.extensions = [{ name: 'exitScoreLines', value: [lines[2].matchUpId] }];
  send(lines[0], { winningSide: 1 });
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 1 });
  send(lines[1], { winningSide: 2 });
  expect(dual.extensions?.find((e) => e.name === 'exitScoreLines')?.value).toStrictEqual([lines[0].matchUpId]);
  send(lines[0], clear);
  expect(dual).not.toHaveProperty('score');
});

it('a new team decision takes account of the lines standing at that decision', () => {
  const { dual, lines, send } = start();
  send(lines[0], { winningSide: 1 });
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 1 });
  send(lines[1], { winningSide: 2 });
  send(dual, { matchUpStatus: RETIRED, winningSide: 1 });
  const result = structuredClone(dual.score);
  expect(dual.extensions?.find((e) => e.name === 'exitScoreLines')).toBeUndefined();
  const fresh = start();
  fresh.send(fresh.lines[0], { winningSide: 1 });
  fresh.send(fresh.lines[1], { winningSide: 2 });
  fresh.send(fresh.dual, { matchUpStatus: RETIRED, winningSide: 1 });
  expect(result).toStrictEqual(fresh.dual.score);
});

it('keeps a three-line aggregate open when a counted line is corrected', () => {
  const format = {
    collectionDefinitions: [
      {
        collectionId: 'singles',
        collectionName: 'Singles',
        matchUpType: 'SINGLES',
        matchUpFormat: 'SET3-S:6/TB7',
        matchUpCount: 3,
        collectionValue: 1,
        winCriteria: { aggregateValue: true },
      },
    ],
    winCriteria: { valueGoal: 1 },
  };
  const { lines, dual, send } = start(SINGLE_ELIMINATION, format);
  send(lines[0], { winningSide: 1 });
  send(lines[1], { winningSide: 1 });
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 2 });
  const held = structuredClone(dual.score);
  expect(held?.scoreStringSide1).toBe('0-0');
  const correction = generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide: 1 }).outcome;
  send(lines[0], correction);
  expect(dual.score).toStrictEqual(held);
  send(lines[2], { winningSide: 1 });
  send(lines[1], correction);
  expect(dual.score).toStrictEqual(held);
  expect(drawInvariants(storedRecord())).toStrictEqual([]);
  const fresh = start(SINGLE_ELIMINATION, format);
  fresh.send(fresh.lines[0], correction);
  fresh.send(fresh.lines[1], correction);
  fresh.send(fresh.dual, { matchUpStatus: DEFAULTED, winningSide: 2 });
  expect(fresh.dual.score).toStrictEqual(held);
});

it('announces and dates the new note when a double default is repeated', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
  const { dual, send } = start();
  const outcome: MatchUpOutcome = { matchUpStatus: DOUBLE_DEFAULT };
  send(dual, outcome);
  const before = dual.updatedAt;
  vi.setSystemTime(new Date(Date.parse(frozenInstant) + 10000));
  const notified = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId: dual.matchUpId,
    propagateExitStatus: true,
    outcome,
    notes: 'Confirmed',
  });
  expect(result.success).toBe(true);
  expect(dual.notes).toBe('Confirmed');
  expect(notified.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId)).toContain(
    dual.matchUpId,
  );
  expect(dual.updatedAt).not.toStrictEqual(before);
});

it.each([true, false])('reports the loss of a held score when a counted line still stands, later line=%s', (later) => {
  const { dual, lines, send } = start();
  send(lines[0], { winningSide: 1 });
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 1 });
  if (later) send(lines[1], { winningSide: 2 });
  expect(dual.score?.scoreStringSide1).toBe('1-0');
  const before = later ? undefined : structuredClone(storedRecord());
  delete dual.score;
  expect(drawInvariants(storedRecord(), before).filter((v) => v.rule === 'tie-score')).toMatchObject([
    { matchUpId: dual.matchUpId },
  ]);
});

it.each([0, 1, 2])('the winner comes from the lines after %i wins', (n) => {
  const { dual, lines, send } = start();
  for (const line of lines.slice(0, n)) send(line, { winningSide: 1 });
  const actions = (matchUpId: string) =>
    engine.matchUpActions({ drawId, matchUpId }).validActions?.map((action) => action.type);
  const before = structuredClone(storedRecord());
  const writes = vi.spyOn(legacy, 'setMatchUpState').mockClear();
  const copies = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const notified = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified, [MODIFY_DRAW_DEFINITION]: notified } });
  for (const outcome of [{ winningSide: 1 }, { matchUpStatus: COMPLETED, winningSide: 2 }]) {
    const result = engine.setMatchUpStatus({
      drawId,
      matchUpId: dual.matchUpId,
      outcome,
      notes: 'Proposed',
      schedule: { startTime: '10:00' },
    });
    expect(result).toMatchObject({
      error: INVALID_MATCHUP_STATUS,
      info: 'Automatic scoring takes the team winner from its lines. Disable automatic scoring to enter a winner by hand.',
    });
    expect(storedRecord()).toStrictEqual(before);
    expect(notified).not.toHaveBeenCalled();
  }
  expect(writes).not.toHaveBeenCalled();
  expect(copies).not.toHaveBeenCalled();
  expect(actions(dual.matchUpId)).not.toContain(SCORE);
  expect(actions(lines[0].matchUpId)).toContain(SCORE);
  if (n === 0) {
    expect(
      engine.setMatchUpStatus({ drawId, matchUpId: dual.matchUpId, disableAutoCalc: true, outcome: { winningSide: 2 } })
        .success,
    ).toBe(true);
    expect(actions(dual.matchUpId)).toContain(SCORE);
    send(dual, { winningSide: 1 });
  }
});

it('leaves a repeated team note untouched, then announces the changed note', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
  const { dual } = start();
  const submit = (notes: string) =>
    engine.setMatchUpStatus({
      drawId,
      matchUpId: dual.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: DOUBLE_DEFAULT },
      notes,
    });
  expect(submit('Confirmed').success).toBe(true);
  const before = structuredClone(storedRecord());
  const stamp = dual.updatedAt;
  const notified = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
  vi.setSystemTime(new Date(Date.parse(frozenInstant) + 10000));
  expect(submit('Confirmed').success).toBe(true);
  expect(dual.updatedAt).toBe(stamp);
  expect(storedRecord()).toStrictEqual(before);
  expect(notified).not.toHaveBeenCalled();
  expect(submit('Revised').success).toBe(true);
  expect(dual.updatedAt).not.toBe(stamp);
  expect(dual.notes).toBe('Revised');
  expect(notified.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId)).toStrictEqual([
    dual.matchUpId,
  ]);
});

it.each([true, false])(
  'cancelling a held team result agrees with cancelling the standing lines, aggregate=%s',
  (aggregate) => {
    const format = aggregate
      ? {
          collectionDefinitions: [
            {
              collectionId: 'singles',
              collectionName: 'Singles',
              matchUpType: 'SINGLES',
              matchUpFormat: 'SET3-S:6/TB7',
              matchUpCount: 3,
              collectionValue: 1,
              winCriteria: { aggregateValue: true },
            },
          ],
          winCriteria: { valueGoal: 1 },
        }
      : tieFormat;
    function cancel(held: boolean) {
      const { dual, lines, send, matches } = start(ROUND_ROBIN, format);
      send(lines[0], { winningSide: 1 });
      if (held) send(dual, { matchUpStatus: DEFAULTED, winningSide: 2 });
      send(lines[1], { winningSide: 2 });
      if (held) {
        expect(dual.score?.scoreStringSide1).toBe(aggregate ? '0-0' : '1-0');
        expect(exitScoreLines(dual)).toStrictEqual([lines[0].matchUpId]);
      }
      const result = send(dual, { matchUpStatus: CANCELLED });
      expect(dual.matchUpStatus).toBe(CANCELLED);
      expect(dual.score?.scoreStringSide1).toBe('');
      expect(exitScoreLines(dual)).toBeUndefined();
      expect(lines.slice(0, 2).map((m) => m.winningSide)).toStrictEqual([1, 2]);
      const group = defined(
        structuresOf(defined(defined(defined(storedRecord().events)[0].drawDefinitions)[0].structures)[0]),
      )[0];
      return { matches: matches(), positions: structuredClone(positionAssignmentsOf(group)), success: result.success };
    }
    const direct = cancel(false);
    expect(cancel(true)).toStrictEqual(direct);
  },
);

it.each([IN_PROGRESS, SUSPENDED, NOT_PLAYED] as const)('refuses a team winner hidden behind %s', (matchUpStatus) => {
  const { dual } = start();
  const notice = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice, [MODIFY_DRAW_DEFINITION]: notice } });
  expectTeamWinnerRefused({ drawId, matchUpId: dual.matchUpId, outcome: { matchUpStatus, winningSide: 1 } });
  expect(notice).not.toHaveBeenCalled();
});

const overtime = { decidedIn: 'EXTERNAL', decidedBy: { method: 'OFFICIAL_DECISION' } } as const;
const levelSet = (points: number) => ({ setNumber: 1, side1Score: points, side2Score: points });

it.each([
  [0, 2],
  [2, undefined],
  [2, 1],
  [3, 2],
] as const)('refuses an outside decision after %i of three lines with submitted tally %s', (count, points) => {
  const { dual, lines, send } = start();
  for (const [i, line] of lines.slice(0, count).entries()) send(line, { winningSide: 1 + (i % 2) });
  const score = { overtime, ...(points !== undefined && { sets: [levelSet(points)] }) };
  expectTeamWinnerRefused({
    drawId,
    matchUpId: dual.matchUpId,
    outcome: { matchUpStatus: COMPLETED, winningSide: 2, score },
  });
});

it('accepts only the level set the completed lines earned', () => {
  const { dual, lines, send } = start(SINGLE_ELIMINATION, {
    collectionDefinitions: [{ ...tieFormat.collectionDefinitions[0], matchUpCount: 2 }],
    winCriteria: { valueGoal: 1.5 },
  });
  send(lines[0], { winningSide: 1 });
  send(lines[1], { winningSide: 2 });
  expect(dual.score?.scoreStringSide1).toBe('1-1');
  const decide = (points: number): MatchUpOutcome => {
    const score = { overtime, sets: [levelSet(points)] };
    return { matchUpStatus: COMPLETED, winningSide: 2, score };
  };
  expectTeamWinnerRefused({ drawId, matchUpId: dual.matchUpId, outcome: decide(2) });
  expectTeamWinnerRefused({ drawId, matchUpId: dual.matchUpId, enableAutoCalc: true, outcome: decide(1) });
  send(dual, decide(1));
  expect(dual).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2, score: { sets: [levelSet(1)], overtime } });
});

it('offers and accepts a manual winner when the flag is stored as an extension', () => {
  const { dual, send } = start();
  dual.extensions = [...(dual.extensions ?? []), { name: DISABLE_AUTO_CALC, value: true }];
  const actions = engine.matchUpActions({ drawId, matchUpId: dual.matchUpId }).validActions;
  expect(actions?.map((a) => a.type)).toContain(SCORE);
  send(dual, { winningSide: 2 });
  expect(dual).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
});

it('refuses an invalid date before releasing a team exit over a played line', () => {
  const { dual, lines, send } = start();
  send(lines[0], { winningSide: 1 });
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 2 });
  const before = structuredClone(storedRecord());
  const notice = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice, [MODIFY_DRAW_DEFINITION]: notice } });
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId: dual.matchUpId,
    outcome: clear,
    schedule: { scheduledDate: 'not-a-date' },
  });
  expect(result.error).toEqual(INVALID_DATE);
  expect(storedRecord()).toStrictEqual(before);
  expect(notice).not.toHaveBeenCalled();
});

it('keeps the manual score when cancelling a held default in a group', () => {
  const { dual, lines, send } = start(ROUND_ROBIN);
  expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  send(lines[0], { winningSide: 1 });
  const score = {
    sets: [{ setNumber: 1, side1Score: 1, side2Score: 0 }],
    scoreStringSide1: '1-0',
    scoreStringSide2: '0-1',
  };
  send(dual, { matchUpStatus: DEFAULTED, winningSide: 1, score });
  send(lines[1], { winningSide: 2 });
  send(dual, { matchUpStatus: CANCELLED });
  expect(dual.matchUpStatus).toBe(CANCELLED);
  expect(dual.score).toStrictEqual(score);
});

it('withdraws a winner earned on the lines when a correction leaves them level', () => {
  const { dual, lines, send, matches, teams } = start();
  send(lines[0], { winningSide: 1 });
  send(lines[1], { winningSide: 1 });
  expect(dual.winningSide).toBe(1);
  const next = defined(teams.find((m) => m.roundNumber === 2));
  expect(next.drawPositions?.filter(Boolean)).toHaveLength(1);
  send(lines[1], { winningSide: 2 });
  expect(dual.winningSide).toBeUndefined();
  expect(next.drawPositions?.filter(Boolean)).toHaveLength(0);
  const corrected = matches();
  const fresh = start();
  fresh.send(fresh.lines[0], { winningSide: 1 });
  fresh.send(fresh.lines[1], { winningSide: 2 });
  expect(corrected).toStrictEqual(fresh.matches());
});

it('keeps an event-reported score when cancelling a held default in a group', () => {
  const format = { ...tieFormat, scoreSource: 'REPORTED' };
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, drawId, drawType: ROUND_ROBIN, eventType: TEAM, tieFormat: format }],
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  const dual = defined(engine.allDrawMatchUps({ drawId }).matchUps.find((m) => m.matchUpType === TEAM));
  const { matchUpId } = dual;
  const score = {
    sets: [{ setNumber: 1, side1Score: 1, side2Score: 0 }],
    scoreStringSide1: '1-0',
    scoreStringSide2: '0-1',
  };
  const outcome = { matchUpStatus: DEFAULTED, winningSide: 1, score };
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: CANCELLED } }).success).toBe(true);
  expect(stored(matchUpId).matchUpStatus).toBe(CANCELLED);
  expect(stored(matchUpId).score).toStrictEqual(score);
});

for (const decision of [false, true]) {
  it.each([
    { label: 'no lines', winners: [], status: TO_BE_PLAYED, tally: undefined },
    { label: 'one line played', winners: [1], status: IN_PROGRESS, tally: '1-0' },
    { label: 'the other side winning both lines', winners: [1, 1], status: COMPLETED, tally: '2-0' },
    { label: 'level lines', winners: [1, 2], status: IN_PROGRESS, tally: '1-1' },
  ])(
    `switching to manual scoring accepts a winner with $label, official decision ${decision}`,
    ({ winners, status, tally }) => {
      const { dual, lines, send } = start(SINGLE_ELIMINATION, {
        collectionDefinitions: [{ ...tieFormat.collectionDefinitions[0], matchUpCount: 2 }],
        winCriteria: { valueGoal: 1.5 },
      });
      for (const [i, winningSide] of winners.entries()) send(lines[i], { winningSide });
      expect(dual.matchUpStatus).toBe(status);
      expect(dual.winningSide).toBe(status === COMPLETED ? 1 : undefined);
      expect(dual.score?.scoreStringSide1).toBe(tally);
      const before = structuredClone(dual.tieMatchUps);
      const copied = vi.spyOn(recording, 'recordWholeCall').mockClear();
      const old = vi.spyOn(legacy, 'setMatchUpState').mockClear();
      const notified = vi.fn();
      setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
      const score = { overtime, sets: [levelSet(2)] };
      const outcome: MatchUpOutcome = decision
        ? { matchUpStatus: COMPLETED, winningSide: 2, score }
        : { winningSide: 2 };
      const result = engine.setMatchUpStatus({ drawId, matchUpId: dual.matchUpId, disableAutoCalc: true, outcome });
      expect(result).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
      expect(dual).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2, disableAutoCalc: true });
      if (decision) expect(dual.score).toMatchObject({ overtime, sets: [levelSet(2)] });
      expect(dual.tieMatchUps).toStrictEqual(before);
      expect(stored(dual.winnerMatchUpId!).drawPositions).toContain(dual.drawPositions![1]);
      expect(notified).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ matchUp: expect.objectContaining({ matchUpId: dual.matchUpId, winningSide: 2 }) }),
        ]),
      );
      expect(old).not.toHaveBeenCalled();
      expect(copied).not.toHaveBeenCalled();
    },
  );
}

it.each([{ enableAutoCalc: true }, { disableAutoCalc: false }])(
  'refuses a winner on an automatic team with %j',
  (flags) => {
    const { dual } = start();
    const notified = vi.fn();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
    expectTeamWinnerRefused({ drawId, matchUpId: dual.matchUpId, ...flags, outcome: { winningSide: 1 } });
    expect(notified).not.toHaveBeenCalled();
  },
);

for (const manual of [false, true]) {
  it.each(exits)(
    `turning automatic scoring on with $matchUpStatus on a ${manual ? 'manual' : 'line-scored'} team`,
    ({ matchUpStatus, winningSide }) => {
      const { dual, lines, send } = start();
      const matchUpId = dual.matchUpId;
      const strings = { scoreStringSide1: '2-0', scoreStringSide2: '0-2' };
      if (manual) {
        const outcome = { matchUpStatus: COMPLETED, winningSide: 1, score: strings };
        expect(engine.setMatchUpStatus({ drawId, matchUpId, disableAutoCalc: true, outcome }).success).toBe(true);
        expect(dual.disableAutoCalc).toBe(true);
      }
      send(lines[0], { winningSide: 1 });
      send(lines[1], { winningSide: 1 });
      const before = structuredClone(dual.tieMatchUps);
      const held = structuredClone(dual.score);
      const notified = vi.fn();
      setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });

      // Ask for the other side to distinguish the submitted winner from the one projected by the lines.
      const outcome = { matchUpStatus, ...(winningSide && { winningSide: 2 }) };
      const result = engine.setMatchUpStatus({ drawId, matchUpId, enableAutoCalc: true, outcome });
      expect(result.success).toBe(true);
      expect(notified).toHaveBeenCalled();
      expect(dual).not.toHaveProperty('disableAutoCalc');
      expect(dual.tieMatchUps).toStrictEqual(before);
      const calledOff = matchUpStatus === ABANDONED || matchUpStatus === CANCELLED;
      expect(dual.matchUpStatus).toBe(calledOff ? COMPLETED : matchUpStatus);
      const winner = winningSide || calledOff ? 1 : undefined;
      expect(dual.winningSide).toBe(winner);
      const next = stored(defined(dual.winnerMatchUpId));
      expect(next.drawPositions?.filter(Boolean)).toEqual(winner ? [defined(dual.drawPositions)[0]] : []);
      if (matchUpStatus === WALKOVER || matchUpStatus === DOUBLE_WALKOVER) {
        expect(dual).not.toHaveProperty('score');
      } else if (matchUpStatus === DOUBLE_DEFAULT) {
        expect(dual.score).toStrictEqual(held);
      } else {
        expect(dual.score).toStrictEqual({ ...strings, sets: [{ side1Score: 2, side2Score: 0, winningSide: 1 }] });
      }
    },
  );
}

describe('manual team results without sets', () => {
  const strings = { scoreStringSide1: '1-3', scoreStringSide2: '3-1' };
  const cases = [[], [1], [1, 1], [1, 2]].flatMap((winners) => [
    { winners, decision: true },
    { winners, decision: false },
  ]);
  it.each(cases)('records a manual result over lines $winners, decision alone $decision', ({ winners, decision }) => {
    const score: MatchUpOutcome['score'] & { overtime?: typeof overtime } = decision ? { overtime } : strings;
    const { dual, lines, send } = start(SINGLE_ELIMINATION, {
      collectionDefinitions: [{ ...tieFormat.collectionDefinitions[0], matchUpCount: 2 }],
      winCriteria: { valueGoal: 1.5 },
    });
    for (const [i, winningSide] of winners.entries()) send(lines[i], { winningSide });
    const held = structuredClone(dual.score);
    const before = structuredClone(dual.tieMatchUps);
    const notified = vi.fn();
    const old = vi.spyOn(legacy, 'setMatchUpState').mockClear();
    const copied = vi.spyOn(recording, 'recordWholeCall').mockClear();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
    const outcome: MatchUpOutcome = { matchUpStatus: COMPLETED, winningSide: 2, score: structuredClone(score) };
    const result = engine.setMatchUpStatus({ drawId, matchUpId: dual.matchUpId, disableAutoCalc: true, outcome });
    expect(result).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
    expect(dual).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2, disableAutoCalc: true });
    expect(dual.score).toStrictEqual(decision ? { ...held, overtime } : strings);
    expect(dual.tieMatchUps).toStrictEqual(before);
    expect(stored(dual.winnerMatchUpId!).drawPositions).toContain(dual.drawPositions![1]);
    expect(notified).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ matchUp: expect.objectContaining({ matchUpId: dual.matchUpId, winningSide: 2 }) }),
      ]),
    );
    expect(old).not.toHaveBeenCalled();
    expect(copied).not.toHaveBeenCalled();
  });

  it('still checks how an external manual decision was made', () => {
    const { dual } = start();
    const before = structuredClone(storedRecord());
    const score = { overtime: { decidedIn: 'EXTERNAL' } };
    const result = engine.setMatchUpStatus({
      drawId,
      matchUpId: dual.matchUpId,
      disableAutoCalc: true,
      outcome: { winningSide: 2, score },
    });
    expect(result.error).toEqual(INVALID_SCORE);
    expect(storedRecord()).toStrictEqual(before);
  });
});

it.each([{ enableAutoCalc: true }, { disableAutoCalc: false }])(
  'refuses either winner on a manual team when switching to the lines with %j',
  (flags) => {
    const { dual } = start();
    const { matchUpId } = dual;
    const manual = { winningSide: 2 };
    expect(engine.setMatchUpStatus({ drawId, matchUpId, disableAutoCalc: true, outcome: manual })).toMatchObject({
      success: true,
      stack: ['setMatchUpStatus'],
    });
    expect(dual).toMatchObject({ winningSide: 2, disableAutoCalc: true });
    const notified = vi.fn();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
    for (const winningSide of [1, 2])
      expectTeamWinnerRefused({ drawId, matchUpId, ...flags, outcome: { winningSide } });
    expect(notified).not.toHaveBeenCalled();
    const control = engine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } });
    expect(control.success).toBe(true);
    expect(dual).toMatchObject({ winningSide: 1, disableAutoCalc: true });
    expect(notified).toHaveBeenCalled();
    const after = structuredClone(stored(dual.winnerMatchUpId!));
    const fresh = start();
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId: fresh.dual.matchUpId,
        disableAutoCalc: true,
        outcome: { winningSide: 1 },
      }).success,
    ).toBe(true);
    expect(after.drawPositions).toStrictEqual(stored(fresh.dual.winnerMatchUpId!).drawPositions);
  },
);
