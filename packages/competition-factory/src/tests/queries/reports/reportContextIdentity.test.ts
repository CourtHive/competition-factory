import { buildReportContext } from '@Query/reports/buildReportContext';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateReport } from '@Query/reports/generateReport';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { COMPASS, FEED_IN_CHAMPIONSHIP, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { DOUBLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { REPORT_SOURCE } from '@Constants/reportConstants';

const DATE = '2026-06-01';
const NEXT_DATE = '2026-06-02';

/**
 * A tournament every factory report has something to say about: singles draws of four draw types, seeded, a doubles
 * draw, a team event, one venue, scheduled, called and completed matchUps over two days.
 */
function generateRichTournament() {
  tournamentEngine.reset();
  const result: any = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId: 'v1', courtsCount: 8, startTime: '08:00', endTime: '21:00' }],
    drawProfiles: [
      { drawId: 'se', drawSize: 16, seedsCount: 4 },
      { drawId: 'rr', drawSize: 8, drawType: ROUND_ROBIN },
      { drawId: 'fic', drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP, seedsCount: 4 },
      { drawId: 'compass', drawSize: 8, drawType: COMPASS },
      { drawId: 'dbl', drawSize: 8, eventType: DOUBLES_EVENT, seedsCount: 2 },
      { drawId: 'team', drawSize: 4, eventType: TEAM_EVENT },
    ],
    schedulingProfile: [
      {
        scheduleDate: DATE,
        venues: [
          {
            venueId: 'v1',
            rounds: [
              { drawId: 'se', roundNumber: 1 },
              { drawId: 'fic', roundNumber: 1 },
              { drawId: 'dbl', roundNumber: 1 },
              { drawId: 'se', roundNumber: 2 },
              { drawId: 'dbl', roundNumber: 2 },
            ],
          },
        ],
      },
      {
        scheduleDate: NEXT_DATE,
        venues: [
          {
            venueId: 'v1',
            rounds: [
              { drawId: 'se', roundNumber: 3 },
              { drawId: 'fic', roundNumber: 2 },
              { drawId: 'se', roundNumber: 4 },
            ],
          },
        ],
      },
    ],
    scenarioProfile: { anchor: `${DATE}T09:00`, assignCourts: true, called: { withinMinutes: 30 } },
    completeAllMatchUps: true,
    randomWinningSide: true,
    autoSchedule: true,
    endDate: NEXT_DATE,
    startDate: DATE,
    setState: true,
    nonRandom: 7,
  });
  expect(result.success).toBe(true);

  // call some scheduled matchUps late, some early, so call timing has rows
  const { matchUps } = tournamentEngine.allTournamentMatchUps() as any;
  const scheduled = matchUps.filter((m: any) => m.schedule?.scheduledDate && m.schedule?.scheduledTime);
  expect(scheduled.length).toBeGreaterThan(10);
  scheduled.slice(0, 10).forEach(({ matchUpId, drawId, schedule }: any, index: number) => {
    const planned = Date.parse(`${schedule.scheduledDate}T${schedule.scheduledTime}:00.000Z`);
    const calledAt = new Date(planned + (index * 7 - 20) * 60_000).toISOString();
    expect(tournamentEngine.setMatchUpCalledAt({ matchUpId, drawId, calledAt }).success).toBe(true);
  });

  return tournamentEngine.getTournament().tournamentRecord;
}

const factoryReportIds = () => {
  const { availableReports } = tournamentEngine.getAvailableReports() as any;
  return availableReports.filter((r: any) => r.source !== REPORT_SOURCE.SERVER).map((r: any) => r.reportId);
};

describe('generateReport with a report context', () => {
  // generatedAt reads the clock: fixed, so a report generated twice is the same report
  beforeEach(() => setClock('2026-06-03T12:00:00.000Z'));
  afterEach(() => setClock());

  it('generates every listed report identically with and without a context', () => {
    generateRichTournament();
    const { availableReports } = tournamentEngine.getAvailableReports() as any;
    const reportIds = availableReports.map((r: any) => r.reportId);
    expect(factoryReportIds().length).toBeGreaterThanOrEqual(12);

    const parameters = { utcOffsetMinutes: -240, asOfMs: Date.parse(`${NEXT_DATE}T23:00:00.000Z`) };
    const context: any = tournamentEngine.buildReportContext();
    expect(context.error).toBeUndefined();

    // every report through one context, as a Reports tab generating them in a row would
    const withContext = reportIds.map((reportId) => tournamentEngine.generateReport({ reportId, parameters, context }));
    const without = reportIds.map((reportId) => tournamentEngine.generateReport({ reportId, parameters }));
    expect(withContext).toEqual(without);

    // and every factory report has content, so the comparison is of reports rather than of errors
    for (const reportId of factoryReportIds()) {
      const report: any = without[reportIds.indexOf(reportId)];
      expect(report.error, reportId).toBeUndefined();
      expect(report.rows.length, reportId).toBeGreaterThan(0);
    }
  });

  it('generates identically when called directly with a record and its context', () => {
    const tournamentRecord = generateRichTournament();
    const context = buildReportContext({ tournamentRecord }) as any;
    const parameters = { utcOffsetMinutes: 0, asOfMs: Date.parse(`${NEXT_DATE}T23:00:00.000Z`) };
    for (const reportId of factoryReportIds()) {
      const withContext = generateReport({ tournamentRecord, reportId, parameters, context });
      const without = generateReport({ tournamentRecord, reportId, parameters });
      expect(withContext, reportId).toEqual(without);
    }
  });

  it('refuses a context built from another tournament', () => {
    const other: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] }).tournamentRecord;
    const otherContext: any = buildReportContext({ tournamentRecord: other });
    const tournamentRecord = generateRichTournament();

    for (const reportId of factoryReportIds()) {
      const result: any = tournamentEngine.generateReport({ reportId, context: otherContext });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.context).toEqual({
        contextTournamentId: other.tournamentId,
        tournamentId: tournamentRecord.tournamentId,
      });
    }
  });

  it('refuses a context that is not a report context', () => {
    generateRichTournament();
    for (const context of [{}, 'context', { tournamentRecord: {} }]) {
      const result: any = tournamentEngine.generateReport({ reportId: factoryReportIds()[0], context });
      expect(result.error).toEqual(INVALID_VALUES);
    }
  });
});
