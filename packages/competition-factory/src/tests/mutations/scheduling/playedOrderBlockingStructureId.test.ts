import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN_WITH_PLAYOFF, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { ANACHRONISM } from '@Constants/errorConditionConstants';

/**
 * A refused placement names each blocking matchUp's structure, whichever route refused it: a single write reads the
 * draw's stored matchUps, a bulk write the hydrated ones, and the two reported different blocking matchUps.
 */
describe('a played-order refusal names the structure of each blocking matchUp', () => {
  for (const drawType of [SINGLE_ELIMINATION, ROUND_ROBIN_WITH_PLAYOFF]) {
    it(drawType, () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, drawType }],
        startDate: '2026-01-01',
        endDate: '2026-01-05',
        setState: true,
      });

      const { matchUpDependencies } = tournamentEngine.getMatchUpDependencies({ drawIds: [drawId] });
      const matchUps = tournamentEngine.allTournamentMatchUps().matchUps ?? [];
      const dependent = matchUps.find(({ matchUpId }) => matchUpDependencies?.[matchUpId]?.matchUpIds.length);
      const source = matchUps.find(
        ({ matchUpId }) => matchUpDependencies?.[dependent!.matchUpId]?.matchUpIds[0] === matchUpId,
      );
      expect(source && dependent).toBeTruthy();

      const placed = tournamentEngine.addMatchUpScheduleItems({
        matchUpId: source!.matchUpId,
        schedule: { scheduledDate: '2026-01-03' },
        drawId,
      });
      expect(placed.success).toEqual(true);

      const schedule = { scheduledDate: '2026-01-02' };
      const single: any = tournamentEngine.addMatchUpScheduleItems({
        matchUpId: dependent!.matchUpId,
        schedule,
        drawId,
      });
      const bulk: any = tournamentEngine.bulkScheduleTournamentMatchUps({
        matchUpDetails: [{ matchUpId: dependent!.matchUpId, schedule }],
      });
      expect(single.error).toEqual(ANACHRONISM);

      const blocking = single.context.blockingMatchUps.find(({ matchUpId }) => matchUpId === source!.matchUpId);
      expect(blocking.structureId).toEqual(source!.structureId);
      expect(single.context.blockingMatchUps).toEqual(bulk.context.blockingMatchUps);
    });
  }
});
