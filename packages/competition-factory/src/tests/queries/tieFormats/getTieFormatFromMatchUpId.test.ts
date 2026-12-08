import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { TEAM } from '@Constants/eventConstants';

const { COLLEGE_D3 } = tieFormatConstants;

it("getTieFormat given only a matchUpId resolves the matchUp's draw and structure", () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(COLLEGE_D3) }],
  });
  // a structure with its own tieFormat, so the structure's default is only found through the structure
  tournamentRecord.events![0].drawDefinitions![0].structures![0].tieFormat = resolveTieFormat(COLLEGE_D3);
  tournamentEngine.setState(tournamentRecord);

  const matchUp = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM] } }).matchUps![0];
  const byDraw = tournamentEngine.getTieFormat({ matchUpId: matchUp.matchUpId, drawId });
  const byMatchUp = tournamentEngine.getTieFormat({ matchUpId: matchUp.matchUpId });

  for (const result of [byDraw, byMatchUp]) {
    expect(result.matchUp?.matchUpId).toEqual(matchUp.matchUpId);
    expect(result.structure?.structureId).toEqual(matchUp.structureId);
    expect(result.structureDefaultTieFormat).toBeDefined();
  }
  expect(byMatchUp.drawDefaultTieFormat).toEqual(byDraw.drawDefaultTieFormat);
});
