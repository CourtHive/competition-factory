import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as legacy from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { drawId, stored, snapshot, frozenInstant } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it, vi, afterEach } from 'vitest';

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
} from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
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
