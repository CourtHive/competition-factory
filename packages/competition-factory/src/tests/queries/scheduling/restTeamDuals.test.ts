import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import POLICY_SCHEDULING_DEFAULT from '@Fixtures/policies/POLICY_SCHEDULING_DEFAULT';
import { getParticipantRest } from '@Query/matchUps/scheduling/getParticipantRest';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';
import { setClock } from '@Tools/clock';

// constants and types
import { INDIVIDUAL } from '@Constants/participantConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * A TEAM dual lists its whole squad, but nobody is known to have played it: a player's matches are the lines they
 * played. So a dual adds no load and no rest to any individual; their lines do. Every case asks about the R2 dual,
 * scheduled 15:00, as of 13:00, unless it says otherwise.
 */

const drawId = 'd';
const day = '2026-09-12';
const at = (clock: string) => `${day}T${clock}:00.000Z`;
const reserve = 'reserve';
const noLoad = { singles: 0, doubles: 0, total: 0, ordinal: 1 };

afterEach(() => setClock());

const allMatchUps = () => tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps as any[];
const matchUp = (matchUpId: string) => allMatchUps().find((m) => m.matchUpId === matchUpId);

function scheduleItems(matchUpId: string, schedule: Record<string, string>) {
  const result = tournamentEngine.addMatchUpScheduleItems({ drawId, matchUpId, schedule });
  expect(result.success).toEqual(true);
}

/** The R1 dual's side-1 team with a reserve who plays no line; the R2 dual scheduled 15:00. */
function setup() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    policyDefinitions: POLICY_SCHEDULING_DEFAULT,
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 1,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const duals = allMatchUps().filter((m) => m.matchUpType === TEAM);
  const dual = duals.find((m) => m.roundNumber === 1);
  const final = duals.find((m) => m.roundNumber === 2);

  const participant = {
    person: { standardFamilyName: 'Reserve', standardGivenName: 'Squad' },
    participantRole: COMPETITOR,
    participantType: INDIVIDUAL,
    participantId: reserve,
  };
  expect(tournamentEngine.addParticipant({ participant }).success).toBe(true);
  const groupingParticipantId = dual.sides[0].participantId;
  const individualParticipantIds = [reserve];
  expect(
    tournamentEngine.addIndividualParticipantIds({ groupingParticipantId, individualParticipantIds }).success,
  ).toBe(true);
  scheduleItems(final.matchUpId, { scheduledDate: day, scheduledTime: '15:00' });

  // DOMINANT_DUO: one doubles line, then two singles lines
  const [doubles, singles1, singles2] = dual.tieMatchUps;
  const pair = sideOne(doubles).participant.individualParticipantIds;
  const singlesPlayer = sideOne(singles1).participantId;
  // the side-1 singles player also plays the doubles line
  expect(pair).toContain(singlesPlayer);
  return { dual, final, lines: { doubles, singles1, singles2 }, singlesPlayer, teamId: groupingParticipantId };
}

/** Score each line at its clock, side 1 winning unless a winner is given. */
function scoreLines(entries: [line: any, clock: string, winningSide?: number][]) {
  for (const [line, clock, winningSide = 1] of entries) {
    setClock(at(clock));
    const outcome = { winningSide };
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome }).success).toBe(true);
  }
  setClock();
}

const playAllLines = (lines: any) =>
  scoreLines([
    [lines.doubles, '09:00'],
    [lines.singles1, '10:00'],
    [lines.singles2, '11:00'],
  ]);

function rowsFor(params: { matchUpId: string; scheduledDate?: string; matchUps?: any[] }) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  const result: any = getParticipantRest({ tournamentRecord: tournamentRecord as any, asOf: at('13:00'), ...params });
  expect(result.rest.evaluated).toBe(true);
  return result.rest.rows as any[];
}

/** A line's side 1, read from the record as it stands. */
const sideOne = (line: any) => matchUp(line.matchUpId).sides.find((side: any) => side.sideNumber === 1);
const rowOf = (rows: any[], participantId: string) => rows.find((row) => row.participantId === participantId);

/** No load and no previous match: the row a squad member gets from a dual alone. */
function expectNothingFromTheDual(row: any) {
  expect(row).toMatchObject({ status: 'none', load: noLoad });
  expect(row).not.toHaveProperty('fromMatchUpId');
}

it('counts the lines a line player played and not the dual, and times rest from the last line', () => {
  const { final, lines, singlesPlayer } = setup();
  playAllLines(lines);
  expect(rowOf(rowsFor({ matchUpId: final.matchUpId }), singlesPlayer)).toMatchObject({
    load: { singles: 1, doubles: 1, total: 2, ordinal: 3 },
    fromMatchUpId: lines.singles1.matchUpId,
    source: 'scoredTime',
    restMinutes: 180,
  });
});

it('gives a squad member who played no line no load and no rest from the dual', () => {
  const { final, lines } = setup();
  playAllLines(lines);
  expectNothingFromTheDual(rowOf(rowsFor({ matchUpId: final.matchUpId }), reserve));
});

it('times a line player from the line when the dual records a later finish', () => {
  const { dual, final, lines, singlesPlayer } = setup();
  scheduleItems(dual.matchUpId, { scheduledDate: day, scheduledTime: '09:00' });
  playAllLines(lines);
  scheduleItems(dual.matchUpId, { endTime: '12:30' });
  const rows = rowsFor({ matchUpId: final.matchUpId });
  expect(rowOf(rows, singlesPlayer)).toMatchObject({
    load: { singles: 1, doubles: 1, total: 2, ordinal: 3 },
    fromMatchUpId: lines.singles1.matchUpId,
    restMinutes: 180,
  });
  expectNothingFromTheDual(rowOf(rows, reserve));
});

it('reads a line player from their line, not as on court, while their dual is still under way', () => {
  const { dual, lines, singlesPlayer } = setup();
  scheduleItems(dual.matchUpId, { scheduledDate: day, startTime: '09:00' });
  // one line each: the dual is undecided, under way, and its last line has not begun
  scoreLines([
    [lines.doubles, '09:00'],
    [lines.singles1, '10:00', 2],
  ]);
  expect(matchUp(dual.matchUpId).winningSide).toBeUndefined();

  // the target is the dual's last line: its side-1 player played the doubles line, so rest runs from that line, and
  // the dual under way does not put them on court
  const rows = rowsFor({ matchUpId: lines.singles2.matchUpId, scheduledDate: day });
  const singles2Player = sideOne(lines.singles2).participantId;
  expect(sideOne(lines.doubles).participant.individualParticipantIds).toContain(singles2Player);
  expect(singles2Player).not.toEqual(singlesPlayer);
  expect(rowOf(rows, singles2Player)).toMatchObject({
    status: 'rested',
    load: { singles: 0, doubles: 1, total: 1, ordinal: 2 },
    fromMatchUpId: lines.doubles.matchUpId,
    source: 'scoredTime',
    restMinutes: 240,
  });
});

it('counts a dual whose result was entered directly for no one', () => {
  const { dual, final, singlesPlayer } = setup();
  setClock(at('09:30'));
  const outcome = { winningSide: 1 };
  const result = tournamentEngine.setMatchUpStatus({
    drawId,
    matchUpId: dual.matchUpId,
    outcome,
    disableAutoCalc: true,
  });
  expect(result.success).toBe(true);
  setClock();

  // every squad member of the decided side; the other side is still to be decided upstream
  const rows = rowsFor({ matchUpId: final.matchUpId }).filter((row) => !row.pendingUpstream);
  expect(rows.length).toBeGreaterThan(2);
  for (const row of rows) expectNothingFromTheDual(row);
  expectNothingFromTheDual(rowOf(rows, singlesPlayer));
  expectNothingFromTheDual(rowOf(rows, reserve));
});

it('drops a dual dated by its scheduledDate, with or without a scored time', () => {
  const { dual, final, lines, singlesPlayer } = setup();
  scheduleItems(dual.matchUpId, { scheduledDate: day, scheduledTime: '09:00' });
  playAllLines(lines);
  // a dual decided before its result carried a time is dated by its scheduledDate alone
  const unstamped = allMatchUps().map((m) => {
    if (m.matchUpId !== dual.matchUpId) return m;
    const { scoredTime, ...schedule } = m.schedule;
    expect(scoredTime).toBeDefined();
    return { ...m, schedule };
  });

  for (const matchUps of [undefined, unstamped]) {
    const rows = rowsFor({ matchUpId: final.matchUpId, matchUps });
    expect(rowOf(rows, singlesPlayer)).toMatchObject({
      load: { singles: 1, doubles: 1, total: 2, ordinal: 3 },
      fromMatchUpId: lines.singles1.matchUpId,
      restMinutes: 180,
    });
    expectNothingFromTheDual(rowOf(rows, reserve));
  }
});

it('still counts a dual for a team whose members are unknown, which stands for itself', () => {
  const { dual, final, lines, teamId } = setup();
  playAllLines(lines);
  // without its members a side is its own participant, so the team is the row and the dual its match
  const memberless = allMatchUps().map((m) =>
    m.matchUpType === TEAM
      ? {
          ...m,
          sides: m.sides.map((side: any) =>
            side.participantId === teamId
              ? { ...side, participant: { ...side.participant, individualParticipantIds: [] } }
              : side,
          ),
        }
      : m,
  );
  const rows = rowsFor({ matchUpId: final.matchUpId, matchUps: memberless });
  expect(rowOf(rows, teamId)).toMatchObject({
    load: { singles: 0, doubles: 0, total: 1, ordinal: 2 },
    fromMatchUpId: dual.matchUpId,
    source: 'scoredTime',
  });
});
