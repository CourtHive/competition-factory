import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as scheduling from '@Mutate/matchUps/schedule/scheduleItems/scheduleItems';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';

import { describe, expect, it, vi, afterEach } from 'vitest';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { setClock } from '@Tools/clock';
import { frozenInstant, snapshot, stored } from './clearRecord';

// constants

import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, WALKOVER, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import {
  INVALID_DATE,
  INVALID_END_TIME,
  MISSING_TOURNAMENT_RECORD,
  STRUCTURE_NOT_FOUND,
  INVALID_RESUME_TIME,
  INVALID_STOP_TIME,
  INVALID_VALUES,
  VENUE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

/**
 * S7, § 2 row 29: a schedule refused by its own write (a stop, resume or end time out of order, a venue not found, a
 * court order not a number) is refused before the outcome lands. v1 applied the schedule after the outcome and met
 * these there: the result was written and directed, then the call returned the error (measured 2026-11-01). Both
 * pipelines now ask `scheduleRefusal` first, so the record is unchanged, the code is the writer's own, and the
 * differential compares the two refusals (it threw a divergence on every shape below before).
 */

const won = generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
const inProgress = { matchUpStatus: IN_PROGRESS, score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] } };

const SHAPES: [string, Record<string, unknown>, Record<string, unknown> | undefined, string][] = [
  ['a winner with a stop time and no start time', { stopTime: '10:20' }, won, INVALID_STOP_TIME.code],
  [
    'a winner with a stop and resume time, no start',
    { stopTime: '10:20', resumeTime: '10:40' },
    won,
    INVALID_STOP_TIME.code,
  ],
  ['a winner with a resume time and no stop time', { resumeTime: '10:40' }, won, INVALID_RESUME_TIME.code],
  [
    'a winner with an end time before its start time',
    { startTime: '11:00', endTime: '10:00' },
    won,
    INVALID_END_TIME.code,
  ],
  ['a winner with a venue not found', { venueId: 'nowhere' }, won, VENUE_NOT_FOUND.code],
  ['a winner with a court order not a number', { courtOrder: 'x' }, won, INVALID_VALUES.code],
  [
    'a matchUp in progress with a stop time and no start time',
    { stopTime: '10:20' },
    inProgress,
    INVALID_STOP_TIME.code,
  ],
  ['a schedule alone, a stop time and no start time', { stopTime: '10:20' }, undefined, INVALID_STOP_TIME.code],
];

describe('a schedule its own write refuses is refused before the outcome, alike under v1, v2 and differential', () => {
  it.each(SHAPES)('%s', (_label, schedule, outcome, code) => {
    {
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawId: 'd', drawSize: 8 }],
        startDate: '2026-01-01',
        endDate: '2026-01-07',
        nonRandom: 1,
        setState: true,
      });
      const { matchUpId } = tournamentEngine
        .allDrawMatchUps({ drawId: 'd' })
        .matchUps.find((matchUp: any) => matchUp.roundNumber === 1);
      const before = canonicalJson(tournamentEngine.getTournament().tournamentRecord);

      const result: any = tournamentEngine.setMatchUpStatus({
        drawId: 'd',
        matchUpId,
        ...(outcome ? { outcome } : {}),
        schedule,
      });
      expect(['v2', result.error?.code]).toEqual(['v2', code]);
      expect(canonicalJson(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
    }
  });

  it('CONTROL: a schedule its write accepts still lands with the outcome', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId: 'd', drawSize: 8 }],
      startDate: '2026-01-01',
      endDate: '2026-01-07',
      nonRandom: 1,
      setState: true,
    });
    const { matchUpId } = tournamentEngine
      .allDrawMatchUps({ drawId: 'd' })
      .matchUps.find((matchUp: any) => matchUp.roundNumber === 1);
    const schedule = { startTime: '10:00', stopTime: '10:20', resumeTime: '10:40', endTime: '11:30' };
    const result: any = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: won, schedule });
    expect(result.success).toEqual(true);
    const { matchUp } = tournamentEngine.findMatchUp({ drawId: 'd', matchUpId });
    expect([matchUp.winningSide, matchUp.schedule.startTime, matchUp.schedule.endTime]).toEqual([1, '10:00', '11:30']);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

it('reports a missing tournament for an attached schedule without recording the result', () => {
  const { drawDefinition, matchUpId } = scheduledWinner();
  const copied = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const before = structuredClone(drawDefinition);
  const call = { drawDefinition, matchUpId, outcome: { winningSide: 1 } };
  const refused = setMatchUpStatus({ ...call, schedule: { startTime: '10:00' } });
  expect(refused).toMatchObject({ error: MISSING_TOURNAMENT_RECORD, stack: ['setMatchUpStatus', 'setMatchUpStatus'] });
  expect(drawDefinition).toStrictEqual(before);
  expect(old).not.toHaveBeenCalled();
  expect(copied).not.toHaveBeenCalled();
  expect(setMatchUpStatus(call).success).toBe(true);
});

function scheduledWinner() {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawId: 'd', drawSize: 4 }], nonRandom: 7, setState: true });
  const tournamentRecord = tournamentEngine.getTournament().tournamentRecord!;
  const event = tournamentRecord.events![0];
  const drawDefinition = event.drawDefinitions![0];
  const matchUpId = drawDefinition.structures![0].matchUps![0].matchUpId;
  return { drawDefinition, event, tournamentRecord, matchUpId };
}

it('returns a schedule write error unchanged before committing the result', () => {
  const args = scheduledWinner();
  const before = structuredClone(args.tournamentRecord);
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const copied = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const actual = scheduling.addMatchUpScheduleItems;
  const blocked = vi
    .spyOn(scheduling, 'addMatchUpScheduleItems')
    .mockImplementation((params) =>
      params.validateOnly ? actual(params) : { error: INVALID_VALUES, info: 'Cannot schedule' },
    );
  try {
    const refused = setMatchUpStatus({ ...args, outcome: { winningSide: 1 }, schedule: { startTime: '10:00' } });
    expect(refused).toMatchObject({
      error: INVALID_VALUES,
      info: 'Cannot schedule',
      stack: ['setMatchUpStatus', 'setMatchUpStatus'],
    });
    expect(args.tournamentRecord).toStrictEqual(before);
    expect(old).not.toHaveBeenCalled();
    expect(copied).not.toHaveBeenCalled();
  } finally {
    blocked.mockRestore();
  }
});

function carriedWalkover() {
  setClock(frozenInstant);
  const drawId = 'd';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawId, drawType: FIRST_ROUND_LOSER_CONSOLATION }],
    nonRandom: 1,
    setState: true,
  });
  const { matchUpId } = tournamentEngine
    .allDrawMatchUps({ drawId })
    .matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 1);
  const clean = structuredClone(storedRecord());
  const result = tournamentEngine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    propagateExitStatus: true,
  });
  expect(result.success).toBe(true);
  return { clean, relabel: { drawId, matchUpId, outcome: { matchUpStatus: DEFAULTED, winningSide: 1 } as const } };
}

it('keeps a carried exit and its time unchanged when the schedule write fails', () => {
  const { relabel } = carriedWalkover();
  const before = structuredClone(storedRecord());
  const notice = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: notice, [MODIFY_MATCHUP]: notice } });
  const actual = scheduling.addMatchUpScheduleItems;
  vi.spyOn(scheduling, 'addMatchUpScheduleItems').mockImplementation((params) =>
    params.validateOnly ? actual(params) : { error: INVALID_VALUES, info: 'Cannot schedule' },
  );
  const refused = tournamentEngine.setMatchUpStatus({ ...relabel, schedule: { startTime: '10:00' } });
  expect(refused).toMatchObject({
    error: INVALID_VALUES,
    info: 'Cannot schedule',
    stack: ['setMatchUpStatus', 'setMatchUpStatus'],
  });
  expect(notice).not.toHaveBeenCalled();
  expect(storedRecord()).toStrictEqual(before);
});

it.each([
  { schedule: { startTime: '10:00' }, propagateExitStatus: undefined },
  { schedule: { startTime: '10:00' }, propagateExitStatus: true },
  { schedule: { scheduledDate: 'not-a-date' }, propagateExitStatus: undefined },
  { schedule: { stopTime: '10:00' }, propagateExitStatus: undefined },
  { schedule: { venueId: 'missing' }, propagateExitStatus: undefined },
])('a scheduled change of a carried exit needs a tournament record %j', ({ schedule, propagateExitStatus }) => {
  const { clean, relabel } = carriedWalkover();
  const before = structuredClone(storedRecord());
  const notice = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: notice, [MODIFY_MATCHUP]: notice } });
  const event = storedRecord().events![0];
  const drawDefinition = event.drawDefinitions![0];
  const copied = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const result = setMatchUpStatus({
    ...relabel,
    drawDefinition,
    event,
    ...(propagateExitStatus !== undefined && { propagateExitStatus }),
    schedule,
  });
  expect(result).toMatchObject({ error: MISSING_TOURNAMENT_RECORD, stack: ['setMatchUpStatus', 'setMatchUpStatus'] });
  expect(old).not.toHaveBeenCalled();
  expect(copied).not.toHaveBeenCalled();
  expect(notice).not.toHaveBeenCalled();
  expect(storedRecord()).toStrictEqual(before);
  expect(setMatchUpStatus({ ...relabel, drawDefinition, event }).success).toBe(true);
  const source = stored(relabel.matchUpId);
  expect(source).not.toHaveProperty('timeItems');
  expect(source.matchUpStatus).toBe(DEFAULTED);
  expect(stored(source.loserMatchUpId!).matchUpStatus).toBe(DEFAULTED);
  const after = snapshot().record;
  expect(tournamentEngine.setState(clean).success).toBe(true);
  expect(tournamentEngine.setMatchUpStatus({ ...relabel, propagateExitStatus: true }).success).toBe(true);
  expect(after).toStrictEqual(snapshot().record);
});

it('refuses an invalid date before relabelling a carried exit', () => {
  const { relabel } = carriedWalkover();
  const before = structuredClone(storedRecord());
  const refused = tournamentEngine.setMatchUpStatus({ ...relabel, schedule: { scheduledDate: 'not-a-date' } });
  expect(refused.error).toEqual(INVALID_DATE);
  expect(storedRecord()).toStrictEqual(before);

  const accepted = tournamentEngine.setMatchUpStatus({ ...relabel, schedule: { startTime: '10:00' } });
  expect(accepted.success).toBe(true);
  const source = stored(relabel.matchUpId);
  expect(source.timeItems).toContainEqual(
    expect.objectContaining({ itemType: 'SCHEDULE.TIME.START', itemValue: '10:00' }),
  );
  expect(stored(source.loserMatchUpId!).matchUpStatus).toBe(DEFAULTED);
});

it('returns the structure lookup error without a schedule writer frame', () => {
  const args = scheduledWinner();
  const structure = args.drawDefinition.structures![0];
  Reflect.deleteProperty(structure, 'structureId');
  const before = structuredClone(args.tournamentRecord);
  const copied = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const refused = setMatchUpStatus({ ...args, outcome: { winningSide: 1 }, schedule: { startTime: '10:00' } });
  expect(refused).toMatchObject({ error: STRUCTURE_NOT_FOUND, stack: ['setMatchUpStatus'] });
  expect(args.tournamentRecord).toStrictEqual(before);
  expect(copied).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
});
