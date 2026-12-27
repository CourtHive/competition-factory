import { deleteNotices, setSchemaWriteMode, setSubscriptions } from '@Global/state/globalState';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { expectStoredResult } from '@Tests/testHarness/outcome/directionFixtures';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';

import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_WALKOVER, IN_PROGRESS, SUSPENDED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

import { BRIDGE, LEGACY, NATIVE, type SchemaWriteMode } from '@Constants/schemaWriteModeConstants';

import {
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';

// Count writes to the live match separately from the stored result checks.
const v1Writes = vi.hoisted(() => ({ count: 0 }));
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { inDraftWrites } = await import('@Global/state/withDraftWrites');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      // a write to a copy of the record is a recorded call's reading of v1 (`plan/recordedCall.ts`): v1 was not asked
      if (!inDraftWrites()) v1Writes.count += 1;
      return actual.setMatchUpState(...args);
    },
  };
});

const hydrations = vi.hoisted(() => ({ count: 0 }));
vi.mock('@Query/matchUps/drawMatchUps', async (importOriginal) => {
  const actual: any = await importOriginal();
  const counted =
    (original: (...args: any[]) => any) =>
    (...args: any[]) => {
      if (args[0]?.inContext || args[0]?.nextMatchUps) hydrations.count += 1;
      return original(...args);
    };
  return {
    ...actual,
    getAllDrawMatchUps: counted(actual.getAllDrawMatchUps),
    getDrawMatchUps: counted(actual.getDrawMatchUps),
  };
});

afterEach(() => {
  setSchemaWriteMode(NATIVE);
  // `setSubscriptions({})` clears nothing (it is refused, MISSING_VALUE): an empty map is what clears
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const TOPICS = [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS, UPDATE_INCONTEXT_MATCHUP];
const inProgress = (scoreString: string) =>
  generateOutcomeFromScoreString({ scoreString, matchUpStatus: IN_PROGRESS }).outcome;

type Step = (matchUpId: string) => {
  outcome: Record<string, unknown>;
  matchUpFormat?: string;
  schedule?: Record<string, unknown>;
};
const SHAPES: [string, Step[]][] = [
  ['an in-progress score', [() => ({ outcome: inProgress('3-2') })]],
  ['an in-progress score, corrected', [() => ({ outcome: inProgress('3-2') }), () => ({ outcome: inProgress('4-2') })]],
  [
    'a suspended match',
    [() => ({ outcome: generateOutcomeFromScoreString({ scoreString: '3-2', matchUpStatus: SUSPENDED }).outcome })],
  ],
  [
    'an in-progress score cleared',
    [() => ({ outcome: inProgress('3-2') }), () => ({ outcome: { matchUpStatus: TO_BE_PLAYED, score: undefined } })],
  ],
  ['a format change with a live score', [() => ({ outcome: inProgress('6-3 2-1'), matchUpFormat: 'SET5-S:6/TB7' })]],
  // the second call changes nothing but stamps: owned since S2 (F2 (i) stamps each touched entity once, as v1 does)
  ['the same score submitted twice', [() => ({ outcome: inProgress('3-2') }), () => ({ outcome: inProgress('3-2') })]],
  // S7: a schedule carried with the outcome, written as v1's writer writes it, before `scoredTime` is stamped onto it
  [
    'an in-progress score with a schedule',
    [() => ({ outcome: inProgress('3-2'), schedule: { scheduledDate: startDate(), scheduledTime: '10:00' } })],
  ],
  [
    'a schedule changed with a score correction',
    [
      () => ({ outcome: inProgress('3-2'), schedule: { scheduledDate: startDate(), scheduledTime: '10:00' } }),
      () => ({ outcome: inProgress('4-2'), schedule: { scheduledTime: '11:30', courtOrder: 2 } }),
    ],
  ],
  ['a winner with a schedule', [() => ({ outcome: { winningSide: 1 }, schedule: { scheduledDate: startDate() } })]],
  [
    'a result turned into a double exit, carrying a schedule',
    [
      () => ({ outcome: { matchUpStatus: WALKOVER, winningSide: 1 } }),
      () => ({ outcome: { matchUpStatus: DOUBLE_WALKOVER }, schedule: { scheduledDate: startDate() } }),
    ],
  ],
];

/** the tournament's first day, which a scheduled date must fall on or after */
function startDate() {
  return tournamentEngine.getTournament().tournamentRecord.startDate;
}

/** the steps on a first-round matchUp, from a fresh record, every topic subscribed and the clock fixed */
function play(steps: Step[], writeMode: SchemaWriteMode = NATIVE, refusal?: string) {
  setSchemaWriteMode(writeMode);

  setClock('2026-10-25T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, drawId: 'd' }], nonRandom: 1, setState: true });
  // what generating the record raised is not the call's: nobody was subscribed, so it would ride out with the first call
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((p) => notices.push(`${topic} ${canonicalJson(p)}`)),
      ]),
    ),
  });
  const { matchUpId } = tournamentEngine.allDrawMatchUps({ drawId: 'd', matchUpFilters: { roundNumbers: [1] } })
    .matchUps[0];

  v1Writes.count = 0;
  steps.forEach((step, i) => {
    setClock(`2026-10-25T00:0${i + 1}:00.000Z`);
    const request = step(matchUpId);
    const recordBefore = canonicalJson(tournamentEngine.getTournament().tournamentRecord);
    const firstNotice = notices.length;
    const result = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, ...structuredClone(request) });
    const record = canonicalJson(tournamentEngine.getTournament().tournamentRecord);
    const delivered = notices.slice(firstNotice);
    if (refusal) {
      expect(result.error?.code).toBe(refusal);
      expect(record).toBe(recordBefore);
      expect(delivered).toEqual([]);
      return;
    }
    expect(result.success).toBe(true);
    const match = expectStoredResult(storedRecord(), matchUpId, request.outcome);
    if ([TO_BE_PLAYED, WALKOVER, DOUBLE_WALKOVER].includes(match.matchUpStatus!))
      expect(match).not.toHaveProperty('score');
    if (request.matchUpFormat) expect(match.matchUpFormat).toBe(request.matchUpFormat);
    if (request.schedule) {
      if ('startTime' in request.schedule) {
        expect(match.timeItems?.map((item) => [item.itemType, item.itemValue])).toEqual([
          ['SCHEDULE.TIME.START', request.schedule.startTime],
          ['SCHEDULE.TIME.END', request.schedule.endTime],
        ]);
      } else expect(match.schedule).toMatchObject(request.schedule);
    }
    assertResultNotices({ recordBefore, record, notices: delivered });
  });
  expect(v1Writes.count).toBe(0);
}

describe('local results and schedules', () => {
  it.each(SHAPES)('%s', (_label, steps) => play(steps));
  it('an exit corrected to a double exit loses its winner', () => {
    play([
      () => ({ outcome: { matchUpStatus: WALKOVER, winningSide: 1 } }),
      () => ({ outcome: { matchUpStatus: DOUBLE_WALKOVER } }),
    ]);
  });
  it('a time that does not parse prevents the result', () => {
    play(
      [() => ({ outcome: { winningSide: 1 }, schedule: { scheduledTime: 'not a time' } })],
      NATIVE,
      'ERR_INVALID_TIME',
    );
  });
  it('a repeated double exit takes a schedule', () => {
    play([
      () => ({ outcome: { matchUpStatus: DOUBLE_WALKOVER } }),
      () => ({ outcome: { matchUpStatus: DOUBLE_WALKOVER }, schedule: { scheduledDate: startDate() } }),
    ]);
  });
  it('a start and end time survive the result', () => {
    play([() => ({ outcome: { winningSide: 1 }, schedule: { startTime: '10:00', endTime: '11:00' } })]);
  });
  it.each([BRIDGE, LEGACY] as const)('%s stores the live score', (mode) => play(SHAPES[0][1], mode));
});

it('a match cannot be scheduled after its next match', () => {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true });
  const feeder = matchUps.find((matchUp: any) => matchUp.roundNumber === 1);
  const next = matchUps.find((matchUp: any) => matchUp.matchUpId === feeder.winnerMatchUpId);
  const scheduledDate = startDate();
  tournamentEngine.addMatchUpScheduleItems({
    schedule: { scheduledDate, scheduledTime: '10:00' },
    matchUpId: next.matchUpId,
    drawId: 'd',
  });

  const before = canonicalJson(tournamentEngine.getTournament().tournamentRecord);
  v1Writes.count = 0;
  const result: any = tournamentEngine.setMatchUpStatus({
    schedule: { scheduledDate, scheduledTime: '12:00' },
    matchUpId: feeder.matchUpId,
    outcome: { winningSide: 1 },
    drawId: 'd',
  });
  expect(result.error?.code).toBe('ANACHRONISM');
  expect(v1Writes.count).toBe(0);
  expect(canonicalJson(tournamentEngine.getTournament().tournamentRecord)).toBe(before);
});

it.each([
  ['a date outside the tournament, row 25', { scheduledDate: '1999-01-01' }],
  ['a time that does not parse, asked before the dispatch refuses the changed winner, row 16', { scheduledTime: 'x' }],
])('invalid schedule: %s', (_label, schedule) => {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true });
  const first = matchUps.filter((matchUp: any) => matchUp.roundNumber === 1);
  // the first matchUp decided and its winner played on in the next round: its winner cannot change (row 14)
  const [feeder, other] = first.filter((matchUp: any) => matchUp.winnerMatchUpId === first[0].winnerMatchUpId);
  for (const { matchUpId } of [feeder, other])
    tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: { winningSide: 1 } });
  tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: feeder.winnerMatchUpId, outcome: inProgress('3-2') });

  const before = canonicalJson(tournamentEngine.getTournament().tournamentRecord);
  v1Writes.count = 0;
  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: feeder.matchUpId,
    outcome: { winningSide: 2 },
    drawId: 'd',
    schedule,
  });
  expect(result.error?.code).toBe(
    typeof schedule === 'object' && 'scheduledDate' in schedule ? 'ERR_INVALID_DATE' : 'ERR_INVALID_TIME',
  );
  expect(v1Writes.count).toBe(0);
  expect(canonicalJson(tournamentEngine.getTournament().tournamentRecord)).toBe(before);
});

it('a missing draw position prevents a winner', () => {
  setClock('2026-10-25T00:00:00.000Z');
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawId: 'd' }],
    nonRandom: 1,
  });
  // a record the factory did not produce: a first-round matchUp stored without its drawPositions
  const matchUp = defined(
    matchUpsOf(
      defined(
        defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].structures,
        'structures',
      )[0],
    ),
    'matchUps',
  ).find((candidate: any) => candidate.roundNumber === 1 && candidate.roundPosition === 1);
  Reflect.deleteProperty(defined(matchUp, 'matchUp'), 'drawPositions');
  tournamentEngine.setState(tournamentRecord);

  const before = canonicalJson(tournamentEngine.getTournament().tournamentRecord);
  v1Writes.count = 0;
  const result: any = tournamentEngine.setMatchUpStatus({
    policyDefinitions: { scoring: { requireParticipantsForScoring: false } },
    matchUpId: defined(matchUp, 'matchUp').matchUpId,
    outcome: { winningSide: 1 },
    drawId: 'd',
  });
  expect(result.error?.code).toBe('ERR_MISSING_DRAW_POSITIONS');
  expect(v1Writes.count).toBe(0);
  expect(canonicalJson(tournamentEngine.getTournament().tournamentRecord)).toBe(before);
});

it('an owned write takes no hydration when no one subscribes to the in-context matchUp', () => {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, drawId: 'd' }], nonRandom: 1, setState: true });
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: () => undefined } });
  const { matchUpId } = tournamentEngine.allDrawMatchUps({ drawId: 'd', matchUpFilters: { roundNumbers: [1] } })
    .matchUps[0];

  v1Writes.count = 0;
  hydrations.count = 0;
  const result: any = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: inProgress('3-2') });
  expect(result.success).toEqual(true);
  expect(v1Writes.count).toEqual(0);
  expect(hydrations.count).toEqual(0);
});

it('a result turned into a double exit takes no hydration: the double exit is planned on the working view (S6)', () => {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, drawId: 'd' }], nonRandom: 1, setState: true });
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: () => undefined } });
  const { matchUpId } = tournamentEngine.allDrawMatchUps({ drawId: 'd', matchUpFilters: { roundNumbers: [1] } })
    .matchUps[0];
  tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: { matchUpStatus: WALKOVER, winningSide: 1 } });

  v1Writes.count = 0;
  hydrations.count = 0;
  const result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    drawId: 'd',
    matchUpId,
  });
  expect(result.success).toEqual(true);
  expect(v1Writes.count).toEqual(0);
  expect(hydrations.count).toEqual(0);
});
