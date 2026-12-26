import { storeCourtRow } from '@Tests/helpers/storeCourtRow';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { CONFLICT_COURT_DOUBLE_BOOKING, CONFLICT_COURT_IN_PLAY, SCHEDULE_CONFLICT } from '@Constants/scheduleConstants';
import { COMPLETED, IN_PROGRESS, INCOMPLETE, SUSPENDED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

/**
 * A court plays one matchUp at a time: two or more LIVE matchUps on one court and date are a
 * CONFLICT for each, naming the others, whatever their rows. Live is TMX's Live bucket: IN_PROGRESS, or scored with no
 * winner, and neither INCOMPLETE nor SUSPENDED.
 *
 * The grid: an 8 draw on 2 courts. Court 1 holds R1 #1 (row 1) and R1 #2 (row 2); court 2 holds R1 #3 (row 1) and
 * R1 #4 (row 2). No two of them share a participant or a dependency, so no other issue stands in front.
 */

const DATE = '2026-06-01';
// a set under way: what a live, suspended or incomplete matchUp carries
const PARTIAL = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }], scoreStringSide1: '3-2' };

function setup() {
  tournamentEngine.reset();
  const {
    venueIds: [venueId],
  } = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 2, startTime: '08:00', endTime: '20:00' }],
    drawProfiles: [{ drawId: 'd1', drawSize: 8 }],
    startDate: DATE,
    endDate: DATE,
    setState: true,
  });
  const courtIds = tournamentEngine.findVenue({ venueId }).venue.courts.map(({ courtId }) => courtId);
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { drawIds: ['d1'] } });
  const idOf = (roundPosition: number) =>
    matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === roundPosition).matchUpId;

  const place = (roundPosition: number, court: number, row: number) => {
    const result = tournamentEngine.addMatchUpScheduleItems({
      schedule: { venueId, courtId: courtIds[court - 1], courtOrder: row, scheduledDate: DATE },
      matchUpId: idOf(roundPosition),
      drawId: 'd1',
    });
    expect(result.success).toEqual(true);
  };
  place(1, 1, 1);
  place(2, 1, 2);
  place(3, 2, 1);
  place(4, 2, 2);

  const setLive = (roundPosition: number) => {
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: IN_PROGRESS },
      matchUpId: idOf(roundPosition),
      drawId: 'd1',
    });
    expect(result.success).toEqual(true);
  };

  const hydrated = () =>
    tournamentEngine.allCompetitionMatchUps({
      matchUpFilters: { scheduledDate: DATE },
      nextMatchUps: true,
      inContext: true,
    }).matchUps;
  const issuesOf = (matchUps: any[]) => {
    const issues = Object.values(tournamentEngine.proConflicts({ matchUps }).rowIssues).flat() as any[];
    return (roundPosition: number) => issues.find((issue) => issue.matchUpId === idOf(roundPosition));
  };

  // a record that already shares a row: the engine moves a write to a held row, so the row is stored directly
  const storeRow = (roundPosition: number, court: number, row: number) =>
    storeCourtRow(idOf(roundPosition), { venueId, courtId: courtIds[court - 1], courtOrder: row, scheduledDate: DATE });

  return { idOf, setLive, hydrated, issuesOf, place, storeRow };
}

describe('proConflicts: two live matchUps on one court', () => {
  it('is a CONFLICT for each, naming the other, across rows', () => {
    const { idOf, setLive, hydrated, issuesOf } = setup();
    let issueOf = issuesOf(hydrated());
    expect([1, 2, 3, 4].map(issueOf)).toEqual([undefined, undefined, undefined, undefined]); // control

    setLive(1);
    setLive(2);
    setLive(3); // alone on court 2
    issueOf = issuesOf(hydrated());
    expect(issueOf(1)).toEqual({
      issueType: CONFLICT_COURT_IN_PLAY,
      issue: SCHEDULE_CONFLICT,
      issueIds: [idOf(2)],
      matchUpId: idOf(1),
    });
    expect(issueOf(2)).toMatchObject({ issueType: CONFLICT_COURT_IN_PLAY, issueIds: [idOf(1)] });
    expect(issueOf(3)).toBeUndefined();
    expect(issueOf(4)).toBeUndefined();
  });

  it('reads a scored matchUp with no winner as live, as TMX does', () => {
    const { setLive, hydrated, issuesOf } = setup();
    setLive(1);
    const matchUps = hydrated().map((matchUp: any) =>
      matchUp.roundNumber === 1 && matchUp.roundPosition === 2
        ? {
            ...matchUp,
            matchUpStatus: TO_BE_PLAYED,
            score: PARTIAL,
          }
        : matchUp,
    );
    expect(issuesOf(matchUps)(2)).toMatchObject({ issueType: CONFLICT_COURT_IN_PLAY });
  });

  it('is nothing when the other is suspended, incomplete or finished, its partial score notwithstanding', () => {
    const { setLive, hydrated, issuesOf } = setup();
    setLive(1);
    setLive(2);
    for (const status of [SUSPENDED, INCOMPLETE, COMPLETED]) {
      const matchUps = hydrated().map((matchUp: any) =>
        matchUp.roundNumber === 1 && matchUp.roundPosition === 2
          ? { ...matchUp, matchUpStatus: status, score: PARTIAL, ...(status === COMPLETED && { winningSide: 1 }) }
          : matchUp,
      );
      const issueOf = issuesOf(matchUps);
      expect(issueOf(1)).toBeUndefined();
      expect(issueOf(2)).toBeUndefined();
    }
  });

  it('stands in front of a row double booking on the same court', () => {
    const { idOf, setLive, hydrated, issuesOf, storeRow } = setup();
    storeRow(2, 1, 1); // R1 #2 onto court 1, row 1, beside R1 #1
    setLive(1);
    setLive(2);
    const issueOf = issuesOf(hydrated());
    expect(issueOf(1)).toMatchObject({ issueType: CONFLICT_COURT_IN_PLAY, issueIds: [idOf(2)] });
    expect(issueOf(2)).toMatchObject({ issueType: CONFLICT_COURT_IN_PLAY, issueIds: [idOf(1)] });

    // the control: not live, the same placement is a double booking
    const notLive = hydrated().map((matchUp: any) => ({ ...matchUp, matchUpStatus: TO_BE_PLAYED }));
    expect(issuesOf(notLive)(1)).toMatchObject({ issueType: CONFLICT_COURT_DOUBLE_BOOKING });
  });
});
