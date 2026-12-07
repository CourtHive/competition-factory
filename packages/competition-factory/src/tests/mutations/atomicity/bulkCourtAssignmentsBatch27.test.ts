import competitionEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import {
  MATCHUP_NOT_FOUND,
  MISSING_DRAW_DEFINITION,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';

const courtDayDate = '2024-01-01';

function twoTournaments() {
  const records = [1, 2].map(
    () =>
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4 }],
        venueProfiles: [{ courtsCount: 2 }],
        startDate: courtDayDate,
      }).tournamentRecord,
  );
  competitionEngine.setState(records);
  return records.map((tournamentRecord) => {
    const { tournamentId } = tournamentRecord;
    const drawId = tournamentRecord.events![0].drawDefinitions![0].drawId;
    const courtId = tournamentRecord.venues![0].courts![0].courtId;
    const matchUpId = competitionEngine
      .allCompetitionMatchUps()
      .matchUps.find((matchUp) => matchUp.tournamentId === tournamentId && matchUp.roundNumber === 1)!.matchUpId;
    return { tournamentId, drawId, courtId, matchUpId };
  });
}

const courtOf = (matchUpId: string) =>
  competitionEngine.allCompetitionMatchUps().matchUps.find((matchUp) => matchUp.matchUpId === matchUpId)?.schedule
    ?.courtId;

describe('bulkUpdateCourtAssignments', () => {
  it('assigns the courts of every tournament in the batch', () => {
    const assignments = twoTournaments();
    const result: any = competitionEngine.bulkUpdateCourtAssignments({ courtAssignments: assignments, courtDayDate });
    expect(result.success).toEqual(true);
    for (const { matchUpId, courtId } of assignments) expect(courtOf(matchUpId)).toEqual(courtId);
  });

  it('refuses a batch with a missing tournament, draw or matchUp before assigning any court', () => {
    for (const [corrupt, expected] of [
      [(a: any) => ({ ...a, tournamentId: 'unknown' }), MISSING_TOURNAMENT_RECORD],
      [(a: any) => ({ ...a, drawId: 'unknown' }), MISSING_DRAW_DEFINITION],
      [(a: any) => ({ ...a, matchUpId: 'unknown' }), MATCHUP_NOT_FOUND],
    ] as const) {
      const [first, second] = twoTournaments();
      const result: any = competitionEngine.bulkUpdateCourtAssignments({
        courtAssignments: [first, corrupt(second)],
        courtDayDate,
      });
      expect(result.error).toEqual(expected);
      expect(courtOf(first.matchUpId)).toBeUndefined();
    }
  });
});
