import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import POLICY_SCHEDULING_DEFAULT from '@Fixtures/policies/POLICY_SCHEDULING_DEFAULT';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/matchUpTypes';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { COMPETITOR } from '@Constants/participantRoles';

/**
 * `getParticipants` lists a TEAM line for each of its players, and judges their schedule conflicts by it. A line
 * scheduled on its own is on court at its own time, not at its dual's; what a line's own schedule does not say, its
 * date, its time or its court, is its dual's. Each line is listed once for each of its players. Whether a walked-over
 * line was played is read from its own score.
 */

const drawId = 'd';
const singlesDrawId = 's';
const day = '2026-09-12';
const rival = 'rival';

const allMatchUps = () => tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps as any[];

function scheduleItems(matchUpId: string, schedule: Record<string, string>, onDraw = drawId) {
  const result = tournamentEngine.addMatchUpScheduleItems({ drawId: onDraw, matchUpId, schedule });
  expect(result.success).toEqual(true);
}

/**
 * A DOMINANT_DUO dual of two with line-ups, scheduled 10:00; the side-1 player of one of its singles lines also
 * meets a rival in a SINGLES draw of two.
 */
function setup({ lineIndex = 0 }: { lineIndex?: number } = {}) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 2, eventType: TEAM_EVENT, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    participantsProfile: { participantsCount: 0 },
    venueProfiles: [{ venueId: 'v', courtsCount: 2, startTime: '08:00', endTime: '20:00' }],
    policyDefinitions: POLICY_SCHEDULING_DEFAULT,
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 1,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const dual = allMatchUps().find((m) => m.matchUpType === TEAM);
  const line = dual.tieMatchUps.filter((m) => m.matchUpType === SINGLES)[lineIndex];
  const player = line.sides[0].participantId;
  expect(player).toBeDefined();

  const participant = {
    person: { standardFamilyName: 'Rival', standardGivenName: 'Singles' },
    participantRole: COMPETITOR,
    participantType: INDIVIDUAL,
    participantId: rival,
  };
  expect(tournamentEngine.addParticipant({ participant }).success).toBe(true);
  const eventId = 'singles';
  const event = { eventId, eventName: 'Singles', eventType: SINGLES_EVENT };
  expect(tournamentEngine.addEvent({ event }).success).toBe(true);
  expect(tournamentEngine.addEventEntries({ eventId, participantIds: [player, rival] }).success).toBe(true);
  const generated = tournamentEngine.generateDrawDefinition({ eventId, drawId: singlesDrawId, drawSize: 2 });
  expect(tournamentEngine.addDrawDefinition({ eventId, drawDefinition: generated.drawDefinition }).success).toBe(true);
  const singles = allMatchUps().find((m) => m.drawId === singlesDrawId);

  scheduleItems(dual.matchUpId, { scheduledDate: day, scheduledTime: '10:00' });
  return { dual, line, player, singles };
}

function participantFor(participantId: string) {
  const { participants } = tournamentEngine.getParticipants({
    scheduleAnalysis: true,
    withScheduleItems: true,
    withStatistics: true,
    withMatchUps: true,
  });
  return participants.find((p) => p.participantId === participantId);
}

const rawItemsFor = (participant: any, matchUpId: string) =>
  participant.scheduleItems.filter((item: any) => item.matchUpId === matchUpId);

const itemsFor = (participant: any, matchUpId: string) =>
  rawItemsFor(participant, matchUpId).map(({ scheduledDate, scheduledTime }: any) => ({
    scheduledDate,
    scheduledTime,
  }));

const conflictPair = (prior: string, later: string) => ({
  priorScheduledMatchUpId: prior,
  matchUpIdWithConflict: later,
});

it("a line scheduled on its own is listed at its own time, not at its dual's", () => {
  const { line, player } = setup();
  scheduleItems(line.matchUpId, { scheduledDate: day, scheduledTime: '15:00' });

  expect(itemsFor(participantFor(player), line.matchUpId)).toEqual([{ scheduledDate: day, scheduledTime: '15:00' }]);
});

it('a doubles line scheduled on its own is listed at its own time for both of its pair', () => {
  const { dual } = setup();
  const doubles = dual.tieMatchUps.find((m) => m.matchUpType === DOUBLES);
  scheduleItems(doubles.matchUpId, { scheduledDate: day, scheduledTime: '16:00' });

  const pair = doubles.sides[0].participant.individualParticipantIds;
  expect(pair).toHaveLength(2);
  for (const participantId of pair) {
    const items = itemsFor(participantFor(participantId), doubles.matchUpId);
    expect(items).toEqual([{ scheduledDate: day, scheduledTime: '16:00' }]);
  }
});

it("a line scheduled away from its dual does not conflict with what is on court at the dual's time", () => {
  const { line, player, singles } = setup();
  scheduleItems(line.matchUpId, { scheduledDate: day, scheduledTime: '15:00' });
  scheduleItems(singles.matchUpId, { scheduledDate: day, scheduledTime: '10:30' }, singlesDrawId);

  const conflicts = participantFor(player).scheduleConflicts ?? [];
  const named = conflicts.flatMap(({ priorScheduledMatchUpId, matchUpIdWithConflict }) => [
    priorScheduledMatchUpId,
    matchUpIdWithConflict,
  ]);
  expect(named).not.toContain(line.matchUpId);
});

it('a line scheduled on its own still conflicts with what is on court at its own time', () => {
  const { line, player, singles } = setup();
  scheduleItems(line.matchUpId, { scheduledDate: day, scheduledTime: '15:00' });
  scheduleItems(singles.matchUpId, { scheduledDate: day, scheduledTime: '15:30' }, singlesDrawId);

  expect(participantFor(player).scheduleConflicts).toContainEqual({
    priorScheduledMatchUpId: line.matchUpId,
    matchUpIdWithConflict: singles.matchUpId,
  });
});

it("a line with no date or time of its own is listed at its dual's time", () => {
  const { line, player } = setup();

  expect(itemsFor(participantFor(player), line.matchUpId)).toEqual([{ scheduledDate: day, scheduledTime: '10:00' }]);
});

it("a walked-over line is judged by its own score, not by its dual's", () => {
  const { dual, line, player, singles } = setup({ lineIndex: 1 });
  const [, scored] = dual.tieMatchUps.filter((m) => m.matchUpType === SINGLES).toReversed();
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide: 1 });
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: scored.matchUpId, outcome }).success).toBe(true);
  const walkover = { outcome: { matchUpStatus: WALKOVER, winningSide: 2 } };
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, ...walkover }).success).toBe(true);
  // the player's singles match is on court before the dual, so the walked-over line would follow it
  scheduleItems(singles.matchUpId, { scheduledDate: day, scheduledTime: '09:30' }, singlesDrawId);

  const tied = allMatchUps().find((m) => m.matchUpId === dual.matchUpId);
  expect(tied.score?.scoreStringSide1).toBeDefined();
  const conflicts = participantFor(player).scheduleConflicts ?? [];
  expect(conflicts).not.toContainEqual({
    priorScheduledMatchUpId: singles.matchUpId,
    matchUpIdWithConflict: line.matchUpId,
  });
});

it("a line with a time of its own and no date is listed on its dual's date, and judged there", () => {
  const { line, player, singles } = setup();
  scheduleItems(line.matchUpId, { scheduledTime: '15:00' });
  scheduleItems(singles.matchUpId, { scheduledDate: day, scheduledTime: '15:30' }, singlesDrawId);

  const participant = participantFor(player);
  expect(itemsFor(participant, line.matchUpId)).toEqual([{ scheduledDate: day, scheduledTime: '15:00' }]);
  const [item] = rawItemsFor(participant, line.matchUpId);
  // what follows from the date and the time is figured for the dual's date and the line's own time
  expect(item.isoDateString).toEqual(`${day}T15:00`);
  expect(item.dateAfterRecovery).toEqual(day);
  expect(item.timeAfterRecovery > '15:00').toBe(true);
  expect(participant.scheduleConflicts).toContainEqual(conflictPair(line.matchUpId, singles.matchUpId));
});

it("a line with a date of its own and no time is listed at its dual's time on that date", () => {
  const { line, player, singles } = setup();
  scheduleItems(line.matchUpId, { scheduledDate: day });
  scheduleItems(singles.matchUpId, { scheduledDate: day, scheduledTime: '10:30' }, singlesDrawId);

  const participant = participantFor(player);
  expect(itemsFor(participant, line.matchUpId)).toEqual([{ scheduledDate: day, scheduledTime: '10:00' }]);
  expect(participant.scheduleConflicts).toContainEqual(conflictPair(line.matchUpId, singles.matchUpId));
});

it("a line scheduled on its own with no court of its own is on its dual's court", () => {
  const { dual, line, player } = setup();
  const [court] = tournamentEngine.getVenuesAndCourts().courts;
  scheduleItems(dual.matchUpId, { scheduledDate: day, venueId: 'v', courtId: court.courtId });
  scheduleItems(line.matchUpId, { scheduledDate: day, scheduledTime: '15:00' });

  const [item] = rawItemsFor(participantFor(player), line.matchUpId);
  expect(item).toMatchObject({ scheduledTime: '15:00', venueId: 'v', courtId: court.courtId });
});

it("a line on a court of its own keeps it, and stands at its dual's time", () => {
  const { dual, line, player } = setup();
  const [dualCourt, lineCourt] = tournamentEngine.getVenuesAndCourts().courts;
  scheduleItems(dual.matchUpId, { scheduledDate: day, venueId: 'v', courtId: dualCourt.courtId });
  scheduleItems(line.matchUpId, { scheduledDate: day, courtId: lineCourt.courtId });

  const [item] = rawItemsFor(participantFor(player), line.matchUpId);
  expect(item).toMatchObject({ scheduledDate: day, scheduledTime: '10:00', courtId: lineCourt.courtId });
});

it("a line is not given its dual's record of play", () => {
  const { dual, line, player } = setup({ lineIndex: 1 });
  const [scored] = dual.tieMatchUps.filter((m) => m.matchUpType === SINGLES);
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide: 1 });
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: scored.matchUpId, outcome }).success).toBe(true);
  expect(allMatchUps().find((m) => m.matchUpId === dual.matchUpId).schedule.scoredTime).toBeDefined();

  const [item] = rawItemsFor(participantFor(player), line.matchUpId);
  expect(item.scheduledTime).toEqual('10:00');
  expect(item.scoredTime).toBeUndefined();
});

it('a line is listed once for each of its players, whether it is scheduled on its own or not', () => {
  const { line, player } = setup();
  expect(rawItemsFor(participantFor(player), line.matchUpId)).toHaveLength(1);

  // a scored line carries a time of scoring of its own, which once listed it a second time with no date or time
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide: 1 });
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome }).success).toBe(true);
  expect(itemsFor(participantFor(player), line.matchUpId)).toEqual([{ scheduledDate: day, scheduledTime: '10:00' }]);

  scheduleItems(line.matchUpId, { scheduledDate: day, scheduledTime: '15:00' });
  expect(itemsFor(participantFor(player), line.matchUpId)).toEqual([{ scheduledDate: day, scheduledTime: '15:00' }]);
});

it("a line's result counts once in its player's statistics", () => {
  const { line, player } = setup();
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide: 1 });
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome }).success).toBe(true);

  const statistics = participantFor(player).statistics;
  const singlesRatio = statistics.find(({ statCode }) => statCode === 'winRatio.SINGLES');
  expect(singlesRatio).toMatchObject({ numerator: 1, denominator: 1 });
  const winRatio = statistics.find(({ statCode }) => statCode === 'winRatio');
  expect(winRatio).toMatchObject({ numerator: 1, denominator: 1 });
});
