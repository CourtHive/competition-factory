import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { allCompetitionMatchUps } from '@Query/matchUps/getAllCompetitionMatchUps';
import { getEventDateIssues } from '@Query/matchUps/scheduling/getEventDateIssues';
import { eventDateResolver } from '@Query/events/eventPlaysOnDate';
import { definedAttributes } from '@Tools/definedAttributes';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { extractDate } from '@Tools/dateTime';
import { expect, it } from 'vitest';

// constants
import { FEED_IN_CHAMPIONSHIP, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { SCHEDULED_DATE } from '@Constants/timeItemConstants';
import { TEAM } from '@Constants/eventConstants';

/**
 * `getEventDateIssues` reads the stored record instead of hydrating every matchUp (2026-12-13). This pins that the
 * walk answers exactly what the hydrated version answered, across every shape the walk has to reach: round robin
 * groups, a consolation structure, the lines of a team matchUp, a day given only by `scheduledTime`, a day given only
 * by the legacy timeItem, two tournaments, and every filter.
 */

/** The implementation before 2026-12-13, kept as the oracle. */
function hydratedEventDateIssues({ tournamentRecords, scheduledDate, matchUpIds, eventIds }: any) {
  const matchUps =
    allCompetitionMatchUps({
      matchUpFilters: matchUpIds || eventIds ? definedAttributes({ matchUpIds, eventIds }) : undefined,
      tournamentRecords,
    }).matchUps ?? [];
  const resolve = eventDateResolver(tournamentRecords);
  const issues: any[] = [];
  for (const matchUp of matchUps) {
    const schedule: any = matchUp.schedule ?? {};
    const day = extractDate(schedule.scheduledDate) || extractDate(schedule.scheduledTime);
    if (!day || (scheduledDate && day !== scheduledDate)) continue;
    const { tournamentId, eventId, matchUpId } = matchUp as any;
    const verdict = resolve({ tournamentId, eventId, date: day });
    if (!verdict.plays) issues.push({ matchUpId, eventId, tournamentId, scheduledDate: day, reason: verdict.reason });
  }
  return issues;
}

const byId = (issues: any[]) => [...issues].sort((a, b) => (a.matchUpId < b.matchUpId ? -1 : 1));

// 2026-11-13 is a Friday; the tournament runs Fri 13 .. Mon 16
const DAYS = ['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16'];

/** One tournament of every shape, every matchUp scheduled across the four days, three ways. */
function buildTournament(tournamentId: string) {
  mocksEngine.generateTournamentRecord({
    tournamentAttributes: { tournamentId },
    startDate: DAYS[0],
    endDate: DAYS[3],
    eventProfiles: [
      { eventId: `${tournamentId}-se`, drawProfiles: [{ drawSize: 16 }] },
      { eventId: `${tournamentId}-rr`, drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN }] },
      { eventId: `${tournamentId}-fic`, drawProfiles: [{ drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP }] },
      {
        eventId: `${tournamentId}-team`,
        eventType: TEAM,
        tieFormat: resolveTieFormat(tieFormatConstants.DOMINANT_DUO),
        drawProfiles: [{ drawSize: 4 }],
      },
    ],
    setState: true,
  });
  tournamentEngine.setEventDates({ eventId: `${tournamentId}-se`, weekdays: ['SAT'] });
  tournamentEngine.setEventDates({ eventId: `${tournamentId}-rr`, startDate: DAYS[1], endDate: DAYS[2] });
  tournamentEngine.setEventDates({ eventId: `${tournamentId}-team`, weekdays: ['FRI', 'SUN'] });
  tournamentEngine.setEventDates({ eventId: `${tournamentId}-fic`, weekdays: ['SUN', 'MON'] });

  // every matchUp, team lines included, scheduled by date, by time only, or left unscheduled. Days follow round
  // order (round r on day r-1 or r), since a later round placed before an earlier one is refused (ANACHRONISM); a
  // placement the played-order rule still refuses is simply left out: parity holds over whatever is scheduled, and the
  // shape controls below prove every kind of matchUp is reached.
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
  matchUps.forEach(({ matchUpId, drawId, roundNumber }: any, i: number) => {
    if (i % 7 === 6) return;
    const day = DAYS[Math.min(DAYS.length - 1, (roundNumber ?? 1) - 1 + (i % 2))];
    const schedule = i % 5 === 4 ? { scheduledTime: `${day}T10:00` } : { scheduledDate: day };
    tournamentEngine.addMatchUpScheduleItems({ matchUpId, drawId, schedule });
  });

  // a pre-CODES matchUp: its day only in the legacy timeItem
  const record: any = tournamentEngine.getTournament().tournamentRecord;
  const legacy = record.events[0].drawDefinitions[0].structures[0].matchUps[0];
  legacy.schedule = undefined;
  legacy.timeItems = [{ itemType: SCHEDULED_DATE, itemValue: DAYS[0], createdAt: new Date().toISOString() }];
  return { record, legacyMatchUpId: legacy.matchUpId };
}

it('answers exactly what the hydrated implementation answered, for every shape and every filter', () => {
  const first = buildTournament('parity-a');
  const second = buildTournament('parity-b');
  const tournamentRecords = { 'parity-a': first.record, 'parity-b': second.record };

  const all = hydratedEventDateIssues({ tournamentRecords });
  // CONTROL: the comparison is over a real set, reaching every shape and every reason, not over nothing
  const reasons = new Set(all.map(({ reason }) => reason));
  expect(reasons).toEqual(new Set(['EVENT_WEEKDAY', 'OUTSIDE_EVENT_DATES']));
  const allMatchUps = allCompetitionMatchUps({ tournamentRecords }).matchUps ?? [];
  const kinds = new Set(
    all.map(({ matchUpId }) => {
      const matchUp: any = allMatchUps.find((m: any) => m.matchUpId === matchUpId);
      if (matchUp.collectionId) return 'teamLine';
      const event = matchUp.eventId.split('-').at(-1);
      return event === 'fic' ? `fic:${matchUp.stage}` : event;
    }),
  );
  expect(kinds).toEqual(new Set(['se', 'rr', 'team', 'teamLine', 'fic:MAIN', 'fic:CONSOLATION']));
  expect(all.some(({ matchUpId }) => matchUpId === first.legacyMatchUpId)).toEqual(true);
  expect(all.some(({ tournamentId }) => tournamentId === 'parity-b')).toEqual(true);

  const filters = [
    {},
    ...DAYS.map((scheduledDate) => ({ scheduledDate })),
    { eventIds: ['parity-a-rr', 'parity-b-team'] },
    { matchUpIds: all.filter((_, i) => i % 3 === 0).map(({ matchUpId }) => matchUpId) },
    { matchUpIds: [first.legacyMatchUpId], scheduledDate: DAYS[0] },
    { eventIds: ['parity-a-team'], scheduledDate: DAYS[1] },
  ];
  for (const filter of filters) {
    const result = getEventDateIssues({ tournamentRecords, ...filter });
    expect(result.success).toEqual(true);
    expect(byId(result.eventDateIssues ?? [])).toEqual(byId(hydratedEventDateIssues({ tournamentRecords, ...filter })));
  }
});
