/**
 * A TEAM round robin group's lines are named as their dual: the group's `structureId` and `structureName`, inside the container's
 * `containerStructureId`, in every hydrated read.
 */
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

function generateTeamRoundRobin() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN, eventType: TEAM_EVENT }],
    setState: true,
  });
  return drawId;
}

function expectLinesNamedAsTheirDual(matchUps: any[]) {
  const byId = new Map(matchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));
  const lines = matchUps.filter((matchUp) => matchUp.matchUpTieId);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    const dual = byId.get(line.matchUpTieId);
    expect(dual.containerStructureId).toBeDefined();
    expect(dual.containerStructureId).not.toEqual(dual.structureId);
    expect(line.structureId).toEqual(dual.structureId);
    expect(line.structureName).toEqual(dual.structureName);
    expect(line.containerStructureId).toEqual(dual.containerStructureId);
  }
  for (const dual of matchUps.filter((matchUp) => matchUp.tieMatchUps?.length)) {
    for (const line of dual.tieMatchUps) {
      expect(line.structureId).toEqual(dual.structureId);
      expect(line.containerStructureId).toEqual(dual.containerStructureId);
    }
  }
}

describe('TEAM round robin: lines are named as their dual', () => {
  it('allTournamentMatchUps', () => {
    generateTeamRoundRobin();
    expectLinesNamedAsTheirDual(tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps);
  });

  it('allDrawMatchUps', () => {
    const drawId = generateTeamRoundRobin();
    expectLinesNamedAsTheirDual(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
  });

  it('findMatchUp of a line', () => {
    generateTeamRoundRobin();
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
    const line = matchUps.find((matchUp: any) => matchUp.matchUpTieId);
    const dual = matchUps.find((matchUp: any) => matchUp.matchUpId === line.matchUpTieId);
    const { matchUp } = tournamentEngine.findMatchUp({ matchUpId: line.matchUpId, inContext: true });
    expect(matchUp?.structureId).toEqual(dual.structureId);
    expect(matchUp?.containerStructureId).toEqual(dual.containerStructureId);
  });
});
