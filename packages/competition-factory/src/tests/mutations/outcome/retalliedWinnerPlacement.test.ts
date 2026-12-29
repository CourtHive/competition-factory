import { previouslyDeclaredWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat as namedTieFormat } from '@courthive/competition-catalogue';
import { getTournamentRecords } from '@Global/state/globalState';

import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import type { Tournament, MatchUpStatusUnion } from '@Types/tournamentTypes';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

const drawId = 'retally';
const draw = () => (Object.values(getTournamentRecords())[0] as Tournament).events![0].drawDefinitions![0];
const matches = () => matchUpsOf(draw().structures![0])!;

for (const prior of [
  'double exit',
  'opposite winner',
  'decided line',
  'occupied destination',
  'missing source positions',
  'repeated double default',
  'reported dual',
] as const) {
  it('resolves the dual winner and finalist seats after a line update over ' + prior, () => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, eventType: 'TEAM', tieFormat: namedTieFormat('DOMINANT_DUO') }],
      nonRandom: 1,
      setState: true,
    });
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const [semi, other] = matches();
    const [fresh, ...singles] = semi.tieMatchUps!;
    const award = (matchUpId: string, matchUpStatus: MatchUpStatusUnion, winningSide?: number) =>
      previouslyDeclaredWinner({
        drawId,
        matchUpId,
        outcome: { matchUpStatus, winningSide },
        allowChangePropagation: true,
      });
    if (prior === 'decided line') expect(award(fresh.matchUpId, 'WALKOVER', 2).success).toBe(true);
    for (const line of singles) expect(award(line.matchUpId, 'WALKOVER', 1).success).toBe(true);
    if (prior !== 'double exit') expect(award(other.matchUpId, 'COMPLETED', 2).success).toBe(true);
    expect(award(semi.matchUpId, 'DOUBLE_WALKOVER').success).toBe(true);
    if (prior !== 'double exit') expect(award(semi.matchUpId, 'COMPLETED', 2).success).toBe(true);
    if (prior === 'repeated double default') fresh.matchUpStatus = 'DOUBLE_DEFAULT';
    if (prior === 'reported dual') {
      const event = (Object.values(getTournamentRecords())[0] as Tournament).events![0];
      const { tieFormat } = resolveTieFormat({
        event,
        drawDefinition: draw(),
        structure: draw().structures![0],
        matchUp: semi,
      });
      semi.tieFormat = { ...tieFormat!, scoreSource: 'REPORTED' };
    }
    const keepsDeclaredWinner = prior === 'repeated double default' || prior === 'reported dual';
    // These held seats refuse a real reversal. A replay or reported score keeps the declared winner.
    if (prior === 'occupied destination' || keepsDeclaredWinner) matches()[2].drawPositions = [3, 4];
    if (prior === 'missing source positions') delete semi.drawPositions;
    const semiExit = structuredClone(matches()[2].sideExitProvenance);
    const seats = structuredClone(matches()[2].drawPositions);
    const initial = structuredClone(Object.values(getTournamentRecords())[0] as Tournament);
    // the older writer still takes a call the planner leaves, so it is asked for the same answers
    for (const route of ['direct', 'queueOff', 'queueOn', 'older writer']) {
      engine.setState(structuredClone(initial));

      const params = {
        drawId,
        matchUpId: fresh.matchUpId,
        outcome: {
          matchUpStatus:
            prior !== 'double exit' && prior !== 'decided line'
              ? ('DOUBLE_DEFAULT' as const)
              : ('TO_BE_PLAYED' as const),
        },
      };
      if (keepsDeclaredWinner) expect(matches()[2].drawPositions).toEqual([3, 4]);
      const before = JSON.stringify(getTournamentRecords());
      const planner = route === 'older writer' ? vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({}) : undefined;
      const result =
        route === 'direct' || planner
          ? engine.setMatchUpStatus(params)
          : engine.executionQueue([{ method: 'setMatchUpStatus', params }], route === 'queueOn');
      planner?.mockRestore();
      if (prior === 'occupied destination' || prior === 'missing source positions') {
        expect(result.error?.code).toBe(
          // a dual stored without drawPositions holds no team: its sides show no lineUp, so the line names nobody and
          // is refused as a result for nobody (`aSideWithNoTeamShowsNoLineUp`)
          prior === 'occupied destination' ? 'ERR_EXISTING_POSITION_ASSIGNMENT' : 'ERR_INVALID_MATCHUP_STATUS',
        );
        expect(JSON.stringify(getTournamentRecords())).toBe(before);
        continue;
      }
      expect(result.success).toBe(true);
      const [updated, , final] = matches();
      // A clear leaves the entered team decision in force. The old writer
      // instead used the other lines to declare a winner.
      if (prior === 'double exit' && route !== 'older writer') {
        expect(updated.matchUpStatus).toBe('DOUBLE_WALKOVER');
        expect(updated.winningSide).toBeUndefined();
        expect(final.matchUpStatus).toBe('WALKOVER');
        expect(final.sideExitProvenance).toStrictEqual(semiExit);
        expect(final.drawPositions).toStrictEqual(seats);
        continue;
      }
      if (keepsDeclaredWinner) {
        expect(updated.tieMatchUps![0].matchUpStatus).toBe('DOUBLE_DEFAULT');
        expect(updated.tieMatchUps![0].winningSide).toBeUndefined();
        expect(updated.winningSide).toBe(2);
        expect(final.drawPositions).toEqual([3, 4]);
        continue;
      }
      expect(updated.winningSide).toBe(1);
      expect(final.drawPositions).toEqual(prior !== 'double exit' ? [1, 4] : [1]);
      expect(engine.getDrawInconsistencies({ drawId }).inconsistencies).toEqual([]);
    }
  });
}
