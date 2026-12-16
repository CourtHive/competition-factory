import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import * as readModel from '@Query/readModel';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * CFS writes a MODIFY_MATCHUP as the slim result row (`matchUpResultRow`) from the notice's matchUp, and a rebuild
 * writes the full row from the hydrated draw (`cast`). The columns both write must agree, or the incremental read
 * model drifts from a rebuild (CFS notice-completeness.spec.ts: `venue_id` after a schedule change, `score_string`
 * `''` against `null` after a walkover).
 */

let noticed: any[] = [];

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  noticed = [];
});

function seed() {
  const {
    drawIds: [drawId],
    venueIds: [venueId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }],
    venueProfiles: [{ courtsCount: 2 }],
    setState: true,
  });
  setSubscriptions({ subscriptions: { modifyMatchUp: (payload: any) => noticed.push(...[payload].flat()) } });
  const matchUp: any = tournamentEngine
    .allTournamentMatchUps({ inContext: true })
    .matchUps?.find((m: any) => m.roundNumber === 1 && m.sides?.every((side: any) => side.participantId));
  return { drawId, venueId, matchUp };
}

/** The slim row from the last notice for `matchUpId`, and the full row a rebuild writes for it. */
function rowsFor(matchUpId: string) {
  const notice = noticed.filter((n) => n?.matchUp?.matchUpId === matchUpId).at(-1);
  expect(notice).toBeDefined();
  const tournamentId = tournamentEngine.getTournament().tournamentRecord?.tournamentId as string;
  const slim = readModel.matchUpResultRow(notice.matchUp, tournamentId, undefined);
  const { tournamentRecord } = tournamentEngine.getTournament();
  const cast: any = readModel.cast({ tournamentRecord });
  const full = (cast.rows?.matchUps ?? cast.rows?.match_ups ?? []).find((row: any) => row.match_up_id === matchUpId);
  expect(full).toBeDefined();
  return { slim, full };
}

describe('the slim result row writes what the full row writes', () => {
  it('venue_id and scheduled_date after a schedule change', () => {
    const { drawId, venueId, matchUp } = seed();
    const { courts } = tournamentEngine.getVenuesAndCourts() as any;
    // a date inside the generated tournament, whose dates follow the current day
    const scheduledDate = tournamentEngine.getTournament().tournamentRecord?.startDate;
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      matchUpId: matchUp.matchUpId,
      drawId,
      schedule: { scheduledDate, venueId, courtId: courts[0].courtId },
    });
    expect(result.success).toEqual(true);
    const { slim, full } = rowsFor(matchUp.matchUpId);
    expect(full.venue_id).toEqual(venueId);
    expect(slim.venue_id).toEqual(full.venue_id);
    expect(slim.scheduled_date).toEqual(full.scheduled_date);
  });

  it('score_string after a walkover and after a played result', () => {
    const { drawId, matchUp } = seed();
    let result: any = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 },
      matchUpId: matchUp.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    let rows = rowsFor(matchUp.matchUpId);
    expect(rows.slim.score_string).toEqual(rows.full.score_string);

    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide: 2 });
    result = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, drawId, outcome });
    expect(result.success).toEqual(true);
    rows = rowsFor(matchUp.matchUpId);
    expect(rows.full.score_string).toBeTruthy();
    expect(rows.slim.score_string).toEqual(rows.full.score_string);
  });
});
