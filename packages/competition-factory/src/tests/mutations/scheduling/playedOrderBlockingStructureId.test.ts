import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN_WITH_PLAYOFF, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { ANACHRONISM } from '@Constants/errorConditionConstants';
import { TEAM } from '@Constants/eventConstants';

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
      expect(blocking.containerStructureId).toEqual(source!.containerStructureId);
      expect(single.context.blockingMatchUps).toEqual(bulk.context.blockingMatchUps);
    });
  }

  describe('TEAM round robin with playoff', () => {
    const generate = () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN_WITH_PLAYOFF, eventType: TEAM }],
        startDate: '2026-01-01',
        endDate: '2026-01-05',
        setState: true,
      });
      const { matchUpDependencies } = tournamentEngine.getMatchUpDependencies({ drawIds: [drawId] });
      const matchUps: any[] = tournamentEngine.allTournamentMatchUps().matchUps ?? [];
      const byId = new Map(matchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));
      const groupDuals = matchUps.filter(
        ({ matchUpType, containerStructureId }) => matchUpType === TEAM && containerStructureId,
      );
      const playoffDual = matchUps.find(
        ({ matchUpId, matchUpType, containerStructureId }) =>
          matchUpType === TEAM &&
          !containerStructureId &&
          matchUpDependencies?.[matchUpId]?.matchUpIds.some((id) => byId.get(id)?.containerStructureId),
      );
      return { drawId, matchUpDependencies, byId, groupDuals, playoffDual };
    };

    it('a group dual blocking a playoff dual is named by its group', () => {
      const { drawId, matchUpDependencies, byId, playoffDual } = generate();
      const sourceId = matchUpDependencies![playoffDual!.matchUpId].matchUpIds.find(
        (id) => byId.get(id)?.matchUpType === TEAM && byId.get(id)?.containerStructureId,
      );
      const source = byId.get(sourceId!);
      expect(source.structureId).not.toEqual(source.containerStructureId);

      const placed = tournamentEngine.addMatchUpScheduleItems({
        schedule: { scheduledDate: '2026-01-03' },
        matchUpId: source.matchUpId,
        drawId,
      });
      expect(placed.success).toEqual(true);

      const schedule = { scheduledDate: '2026-01-02' };
      const matchUpId = playoffDual!.matchUpId;
      const single: any = tournamentEngine.addMatchUpScheduleItems({ matchUpId, schedule, drawId });
      const bulk: any = tournamentEngine.bulkScheduleTournamentMatchUps({ matchUpDetails: [{ matchUpId, schedule }] });
      expect(single.error).toEqual(ANACHRONISM);
      const blocking = single.context.blockingMatchUps.find((blocker) => blocker.matchUpId === source.matchUpId);
      expect(blocking.structureId).toEqual(source.structureId);
      expect(blocking.containerStructureId).toEqual(source.containerStructureId);
      expect(single.context.blockingMatchUps).toEqual(bulk.context.blockingMatchUps);
    });

    // a group's tie lines block nothing today; were they ever to, they would be named as their dual is (the group, in
    // its round robin), though hydration names a line by the round robin alone: this case should fail to raise that
    it("a group dual's tie line dated after a dependent playoff dual blocks nothing", () => {
      const { drawId, matchUpDependencies, byId, playoffDual } = generate();
      const line = [...byId.values()].find(
        ({ matchUpTieId, matchUpId }) =>
          byId.get(matchUpTieId)?.containerStructureId &&
          matchUpDependencies?.[playoffDual!.matchUpId]?.matchUpIds.includes(matchUpId),
      );
      expect(line).toBeDefined();

      const placed = tournamentEngine.addMatchUpScheduleItems({
        schedule: { scheduledDate: '2026-01-03' },
        matchUpId: line.matchUpId,
        drawId,
      });
      expect(placed.success).toEqual(true);

      const schedule = { scheduledDate: '2026-01-02' };
      const matchUpId = playoffDual!.matchUpId;
      const single: any = tournamentEngine.addMatchUpScheduleItems({ matchUpId, schedule, drawId });
      const bulk: any = tournamentEngine.bulkScheduleTournamentMatchUps({ matchUpDetails: [{ matchUpId, schedule }] });
      expect(single.success).toEqual(true);
      expect(bulk.success).toEqual(true);
    });
  });
});
