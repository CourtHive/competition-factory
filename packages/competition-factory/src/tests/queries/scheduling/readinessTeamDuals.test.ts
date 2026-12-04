import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getMatchUpReadiness } from '@Query/matchUps/scheduling/getMatchUpReadiness';
import POLICY_SCHEDULING_DEFAULT from '@Fixtures/policies/POLICY_SCHEDULING_DEFAULT';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * Readiness follows the rule rest follows (`getParticipantRest`): a TEAM dual lists its whole squad, but nobody is
 * known to play it. A player is on court in the lines they play, so a dual is no individual's neighbour, overlap or
 * recovery; the lines are. A dual still depends on the duals that feed it.
 *
 * Every case holds the R1 dual on court from 10:00 and asks about 10:30, unless it says otherwise.
 */

const drawId = 'd';
const singlesDrawId = 's';
const day = '2026-09-12';
const reserve = 'reserve';
const rival = 'rival';

const allMatchUps = () => tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps as any[];
const matchUp = (matchUpId: string) => allMatchUps().find((m) => m.matchUpId === matchUpId);

function scheduleItems(matchUpId: string, schedule: Record<string, string>, onDraw = drawId) {
  const result = tournamentEngine.addMatchUpScheduleItems({ drawId: onDraw, matchUpId, schedule });
  expect(result.success).toEqual(true);
}

function addIndividual(participantId: string, standardFamilyName: string) {
  const participant = {
    person: { standardFamilyName, standardGivenName: 'Squad' },
    participantRole: COMPETITOR,
    participantType: INDIVIDUAL,
    participantId,
  };
  expect(tournamentEngine.addParticipant({ participant }).success).toBe(true);
}

/**
 * A DOMINANT_DUO draw of four with the R1 dual on court from 10:00; a reserve on its side-1 team who plays no line;
 * and a SINGLES draw of two in which the reserve meets a rival from outside the team.
 */
function setup({ lineUps = true }: { lineUps?: boolean } = {}) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM_EVENT, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    policyDefinitions: POLICY_SCHEDULING_DEFAULT,
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 1,
  });
  if (lineUps)
    expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const duals = allMatchUps().filter((m) => m.matchUpType === TEAM);
  const dual = duals.find((m) => m.roundNumber === 1);
  const final = duals.find((m) => m.roundNumber === 2);

  addIndividual(reserve, 'Reserve');
  addIndividual(rival, 'Rival');
  const groupingParticipantId = dual.sides[0].participantId;
  const individualParticipantIds = [reserve];
  expect(
    tournamentEngine.addIndividualParticipantIds({ groupingParticipantId, individualParticipantIds }).success,
  ).toBe(true);

  const eventId = 'singles';
  const event = { eventId, eventName: 'Singles', eventType: SINGLES_EVENT };
  expect(tournamentEngine.addEvent({ event }).success).toBe(true);
  expect(tournamentEngine.addEventEntries({ eventId, participantIds: [reserve, rival] }).success).toBe(true);
  const generated = tournamentEngine.generateDrawDefinition({ eventId, drawId: singlesDrawId, drawSize: 2 });
  expect(tournamentEngine.addDrawDefinition({ eventId, drawDefinition: generated.drawDefinition }).success).toBe(true);
  const singles = allMatchUps().find((m) => m.drawId === singlesDrawId);

  scheduleItems(dual.matchUpId, { scheduledDate: day, scheduledTime: '10:00', startTime: '10:00' });
  return { dual, final, singles, lines: dual.tieMatchUps as any[] };
}

function readinessFor(matchUpId: string) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  const result: any = getMatchUpReadiness({ tournamentRecord: tournamentRecord as any, matchUpId });
  expect(result.error).toBeUndefined();
  expect(result.readiness.evaluated).toBe(true);
  return result.readiness;
}

const namedMatchUpIds = (readiness: any) => readiness.findings.flatMap((finding: any) => finding.matchUpIds ?? []);

it("finds a line player's clash in the line they play, not in their dual", () => {
  const { dual, lines } = setup();
  // DOMINANT_DUO: one doubles line, then two singles lines; both second singles players also play the doubles
  const [doubles, , singles2] = lines;
  const players = matchUp(singles2.matchUpId).sides.map((side: any) => side.participantId);
  const pairs = matchUp(doubles.matchUpId).sides.flatMap((side: any) => side.participant.individualParticipantIds);
  expect(players).toHaveLength(2);
  for (const player of players) expect(pairs).toContain(player);

  scheduleItems(doubles.matchUpId, { scheduledDate: day, scheduledTime: '10:00', startTime: '10:00' });
  scheduleItems(singles2.matchUpId, { scheduledDate: day, scheduledTime: '10:30' });

  const readiness = readinessFor(singles2.matchUpId);
  // the doubles line they are still on court in is the one neighbour; the dual it belongs to adds none
  expect(namedMatchUpIds(readiness)).not.toContain(dual.matchUpId);
  expect(readiness.findings).toEqual([
    expect.objectContaining({ kind: 'overlap', participantIds: players, matchUpIds: [doubles.matchUpId] }),
  ]);
});

it('finds no clash with its own lines for a dual', () => {
  const { dual, lines } = setup();
  const [doubles] = lines;
  scheduleItems(doubles.matchUpId, { scheduledDate: day, scheduledTime: '09:00', startTime: '09:00' });
  scheduleItems(dual.matchUpId, { scheduledTime: '09:30', startTime: '09:30' });
  // a line under way is part of the dual, not something standing in its way
  expect(readinessFor(dual.matchUpId).findings).toEqual([]);
});

it('finds no clash with the dual for a squad member who plays no line', () => {
  const { dual, singles } = setup();
  scheduleItems(singles.matchUpId, { scheduledDate: day, scheduledTime: '10:30' }, singlesDrawId);
  const readiness = readinessFor(singles.matchUpId);
  expect(namedMatchUpIds(readiness)).not.toContain(dual.matchUpId);
  expect(readiness.findings).toEqual([]);
});

it('counts a dual with no lines assigned for no individual, and keeps the duals it depends on', () => {
  const { dual, final, singles, lines } = setup({ lineUps: false });
  expect(lines.every((line) => !matchUp(line.matchUpId).sides.some((side: any) => side.participantId))).toBe(true);

  // the reserve's singles, under way at 09:45, and the dual at 10:00: neither names the other
  scheduleItems(singles.matchUpId, { scheduledDate: day, scheduledTime: '09:45', startTime: '09:45' }, singlesDrawId);
  expect(readinessFor(dual.matchUpId).findings).toEqual([]);
  scheduleItems(singles.matchUpId, { scheduledTime: '10:30', startTime: '' }, singlesDrawId);
  expect(readinessFor(singles.matchUpId).findings).toEqual([]);

  // the final still depends on the R1 duals, on court or unscheduled
  scheduleItems(final.matchUpId, { scheduledDate: day, scheduledTime: '10:30' });
  const readiness = readinessFor(final.matchUpId);
  const dependencies = readiness.findings.filter((finding: any) => finding.kind === 'dependency');
  expect(dependencies.flatMap((finding: any) => finding.matchUpIds)).toContain(dual.matchUpId);
  expect(dependencies).toHaveLength(2);
});

it('still counts a dual for a team whose members are unknown, which stands for itself', () => {
  const { dual } = setup();
  const teamId = dual.sides[0].participantId;
  const memberless = tournamentEngine
    .allTournamentMatchUps({ inContext: true, nextMatchUps: true })
    .matchUps.map((m: any) =>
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
  // a second dual for the same team at 10:30, built from the first: without members the team is its own participant
  const second = { ...memberless.find((m: any) => m.matchUpId === dual.matchUpId), matchUpId: 'second' };
  second.schedule = { scheduledDate: day, scheduledTime: '10:30' };
  delete second.winnerMatchUpId;
  delete second.tieMatchUps;
  const { tournamentRecord } = tournamentEngine.getTournament();
  const result: any = getMatchUpReadiness({
    tournamentRecord: tournamentRecord as any,
    matchUps: [...memberless, second],
    matchUpId: 'second',
  });
  expect(result.readiness.findings).toEqual([
    expect.objectContaining({ kind: 'overlap', participantIds: [teamId], matchUpIds: [dual.matchUpId] }),
  ]);
});
