import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

/**
 * `getParticipants` with `withScheduleItems` lists each participant's scheduled matchUps, asked for on its own or with
 * other hydrations.
 */

const day = '2026-09-12';

it.each([{}, { withMatchUps: true }, { scheduleAnalysis: true }])(
  'withScheduleItems lists a scheduled matchUp for its players, with %o',
  (others) => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId: 'd', drawSize: 2 }],
      startDate: day,
      setState: true,
    });
    const [matchUp] = tournamentEngine.allTournamentMatchUps().matchUps as any[];
    const schedule = { scheduledDate: day, scheduledTime: '10:00' };
    const result = tournamentEngine.addMatchUpScheduleItems({ drawId: 'd', matchUpId: matchUp.matchUpId, schedule });
    expect(result.success).toBe(true);

    const { participants } = tournamentEngine.getParticipants({ withScheduleItems: true, ...others });
    for (const { participantId } of matchUp.sides) {
      const { scheduleItems } = participants.find((p) => p.participantId === participantId);
      expect(scheduleItems.map(({ matchUpId, scheduledTime }) => ({ matchUpId, scheduledTime }))).toEqual([
        { matchUpId: matchUp.matchUpId, scheduledTime: '10:00' },
      ]);
    }
  },
);
