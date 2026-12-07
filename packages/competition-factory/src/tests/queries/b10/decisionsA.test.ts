import { getParticipantIds } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/getParticipantIds';
import { participantScheduledMatchUps } from '@Query/matchUps/participantScheduledMatchUps';
import { calculateNewRatings } from '@Helpers/ratings/calculateNewRatings';
import { scheduledSortedMatchUps } from '@Functions/sorters/scheduledSortedMatchUps';
import { dehydrateMatchUp } from '@Mutate/tournaments/dehydrate';
import {
  buildFromSources,
  extractEventData,
  extractMatchUps,
  extractParticipants,
} from '@Generators/ingestion/buildFromSources/buildFromSources';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DUPLICATE_VALUE } from '@Constants/errorConditionConstants';
import { TEAM_PARTICIPANT } from '@Constants/participantConstants';

describe('participantScheduledMatchUps', () => {
  it('returns a matchUp scheduled by a bare time, with no date, in undatedMatchUps', () => {
    const matchUps: any[] = [
      { matchUpId: 'dated', schedule: { scheduledDate: '2026-12-07', scheduledTime: '10:00' } },
      { matchUpId: 'late', schedule: { scheduledTime: '14:00' } },
      { matchUpId: 'early', schedule: { scheduledTime: '09:30' } },
    ];
    const result: any = participantScheduledMatchUps({ matchUps });
    expect(Object.keys(result.scheduledMatchUps)).toEqual(['2026-12-07']);
    expect(result.undatedMatchUps.map(({ matchUpId }) => matchUpId)).toEqual(['early', 'late']);
  });
});

describe('drawMatic participant selection', () => {
  it('refuses a participant entered in more than one stage when no stage is targeted', () => {
    const drawDefinition = {
      entries: [
        { participantId: 'a', entryStage: 'MAIN' as const },
        { participantId: 'b', entryStage: 'MAIN' as const },
        { participantId: 'a', entryStage: 'VOLUNTARY_CONSOLATION' as const },
      ],
    };
    const refused: any = getParticipantIds({ drawDefinition });
    expect(refused.error).toEqual(DUPLICATE_VALUE);
    expect(refused.info.duplicateParticipantIds).toEqual(['a']);
    const targeted: any = getParticipantIds({ drawDefinition, targetStage: 'MAIN' });
    expect(targeted.participantIds).toEqual(['a', 'b']);
  });
});

describe('calculateNewRatings', () => {
  it('clamps a new rating to the scale instead of discarding the update', () => {
    // an upset at the top of the ELO scale [0, 3000] would carry the winner past the ceiling
    const atCeiling: any = calculateNewRatings({ ratingType: 'ELO', winnerRating: 2995, loserRating: 3000 });
    expect(atCeiling.newWinnerRating).toEqual(3000);
    expect(atCeiling.newLoserRating).toBeLessThan(3000);
    // and a loss at the floor stays at 0, never negative
    const atFloor: any = calculateNewRatings({ ratingType: 'ELO', winnerRating: 0, loserRating: 2 });
    expect(atFloor.newLoserRating).toEqual(0);
    expect(atFloor.newWinnerRating).toBeGreaterThan(0);
  });
});

describe('dehydrateMatchUp', () => {
  it("keeps a stored schedule's recorded end of play", () => {
    const schedule = { scheduledDate: '2026-12-07', endTime: '2026-12-08T00:20', endDate: '2026-12-08' };
    const stored: any = dehydrateMatchUp({ matchUpId: 'm1', schedule } as any);
    expect(stored.schedule).toEqual(schedule);
  });
});

describe('ingestion extractors', () => {
  it('return a list only, while buildFromSources refuses the same source and names the field', () => {
    const single = { tournamentMatchUps: { matchUps: { matchUpId: 'only' } } };
    expect(extractMatchUps(single)).toEqual([]);
    expect(extractParticipants({ tournamentParticipants: { participants: { participantId: 'p' } } })).toEqual([]);
    expect(extractEventData({ eventData: { drawsData: { drawId: 'd' }, participants: {} } }).drawsData).toEqual([]);
    expect(extractMatchUps({ tournamentMatchUps: { matchUps: [{ matchUpId: 'a' }] } })).toEqual([{ matchUpId: 'a' }]);
    const refused: any = buildFromSources([single]);
    expect(refused.error).toBeDefined();
    expect(refused.info).toContain('matchUps');
  });
});

describe('entryStatusReport', () => {
  it('counts an entry without a status apart, so the counts reconcile with the entries', () => {
    mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
    const { tournamentRecord } = tournamentEngine.getTournament();
    const event = tournamentRecord.events[0];
    delete event.drawDefinitions[0].entries[0].entryStatus;
    tournamentEngine.setState(tournamentRecord);

    const result: any = tournamentEngine.getEntryStatusReports();
    const report = result.eventReports.find(({ eventId }) => eventId === event.eventId);
    const statusReport = result.entryStatusReports.find(({ eventId }) => eventId === event.eventId);
    expect(statusReport.withoutStatus_count).toEqual(1);
    const counted = Object.values(report.entryStatuses).reduce((sum: number, { count }: any) => sum + count, 0);
    expect(report.withoutStatusCount).toEqual(1);
    expect(counted + report.withoutStatusCount).toEqual(report.entries.length);
    expect(Object.keys(report.entryStatuses)).not.toContain('undefined');
  });
});

describe('createTeamsFromParticipantAttributes', () => {
  it('finds a generated team by its stored value when no member identifies it, forming no second team', () => {
    mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 8, nationalityCodesCount: 2 },
      setState: true,
    });
    let result: any = tournamentEngine.createTeamsFromParticipantAttributes({ personAttribute: 'nationalityCode' });
    expect(result.success).toEqual(true);
    const teams = () =>
      tournamentEngine.getParticipants({ participantFilters: { participantTypes: [TEAM_PARTICIPANT] } }).participants;
    const before = teams();
    expect(before.length).toEqual(2);

    // the first team loses every member (as a stored record or an edit could leave it)
    const { tournamentRecord } = tournamentEngine.getTournament();
    tournamentRecord.participants.find(
      ({ participantId }) => participantId === before[0].participantId,
    ).individualParticipantIds = [];
    tournamentEngine.setState(tournamentRecord);

    result = tournamentEngine.createTeamsFromParticipantAttributes({ personAttribute: 'nationalityCode' });
    expect(result.success).toEqual(true);
    const after = teams();
    expect(after.length).toEqual(2);
    const restored = after.find(({ participantId }) => participantId === before[0].participantId);
    expect(restored.individualParticipantIds.length).toEqual(before[0].individualParticipantIds.length);
  });
});

describe('scheduledSortedMatchUps', () => {
  it('sorts a round the scheduling profile does not list after every profiled round', () => {
    const at = (matchUpId: string, structureId: string, roundNumber: number) => ({
      schedule: { scheduledDate: '2026-12-07', scheduledTime: '10:00' },
      eventId: 'e',
      drawId: 'd',
      structureId,
      roundNumber,
      matchUpId,
    });
    const schedulingProfile: any = [
      {
        scheduleDate: '2026-12-07',
        venues: [
          {
            venueId: 'v',
            rounds: [
              { eventId: 'e', drawId: 'd', structureId: 's', roundNumber: 1, sortOrder: 1 },
              { eventId: 'e', drawId: 'd', structureId: 's', roundNumber: 2, sortOrder: 2 },
            ],
          },
        ],
      },
    ];
    const matchUps: any[] = [at('unprofiled', 'other', 1), at('second', 's', 2), at('first', 's', 1)];
    const sorted = scheduledSortedMatchUps({ schedulingProfile, matchUps });
    expect(sorted.map(({ matchUpId }) => matchUpId)).toEqual(['first', 'second', 'unprofiled']);
  });
});
