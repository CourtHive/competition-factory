import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { MATCHUP_NOT_FOUND } from '@Constants/errorConditionConstants';
import { TEAM } from '@Constants/eventConstants';

const courtDayDate = '2024-01-01';

function scheduledDraw() {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4 }],
    venueProfiles: [{ courtsCount: 3 }],
    startDate: courtDayDate,
    setState: true,
  });
  const { tournamentId } = tournamentRecord;
  const courtIds = tournamentRecord.venues![0].courts!.map(({ courtId }) => courtId);
  const [first] = tournamentEngine
    .allTournamentMatchUps()
    .matchUps.filter(({ roundNumber }) => roundNumber === 1)
    .map(({ matchUpId }) => matchUpId);
  let result: any = tournamentEngine.assignMatchUpCourt({
    matchUpId: first,
    drawId,
    courtId: courtIds[0],
    courtDayDate,
  });
  expect(result.success).toEqual(true);
  return { tournamentId, drawId, courtIds, first };
}

const courtOf = (matchUpId: string) =>
  tournamentEngine.allTournamentMatchUps().matchUps.find((m) => m.matchUpId === matchUpId)?.schedule?.courtId;

describe('matchUpScheduleChange', () => {
  it('refuses to move an unknown matchUp instead of throwing', () => {
    const { tournamentId, drawId, courtIds } = scheduledDraw();
    const result: any = tournamentEngine.matchUpScheduleChange({
      sourceMatchUpContextIds: { tournamentId, drawId, matchUpId: 'unknown' },
      targetCourtId: courtIds[1],
      courtDayDate,
    });
    expect(result.error).toEqual(MATCHUP_NOT_FOUND);
  });

  it('refuses a swap with an unknown target before moving the source', () => {
    const { tournamentId, drawId, courtIds, first } = scheduledDraw();
    const result: any = tournamentEngine.matchUpScheduleChange({
      sourceMatchUpContextIds: { tournamentId, drawId, matchUpId: first },
      targetMatchUpContextIds: { tournamentId, drawId, matchUpId: 'unknown' },
      sourceCourtId: courtIds[0],
      targetCourtId: courtIds[1],
      courtDayDate,
    });
    expect(result.error).toEqual(MATCHUP_NOT_FOUND);
    expect(courtOf(first)).toEqual(courtIds[0]);
  });

  it('moves a TEAM matchUp that has no allocated courts yet', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 2, eventType: TEAM }],
      venueProfiles: [{ courtsCount: 2 }],
      startDate: courtDayDate,
      setState: true,
    });
    const { tournamentId } = tournamentRecord;
    const courtId = tournamentRecord.venues![0].courts![0].courtId;
    const teamMatchUp = tournamentEngine
      .allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM] } })
      .matchUps.find(({ schedule }) => !schedule?.allocatedCourts?.length)!;

    const result: any = tournamentEngine.matchUpScheduleChange({
      sourceMatchUpContextIds: { tournamentId, drawId, matchUpId: teamMatchUp.matchUpId },
      targetCourtId: courtId,
      courtDayDate,
    });
    expect(result.success).toEqual(true);
  });
});
