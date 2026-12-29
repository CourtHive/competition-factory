import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { tallyParticipantResults } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { getTournamentRecord } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN_WITH_PLAYOFF, MAIN } from '@Constants/drawDefinitionConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';

const drawId = 'd';
const draw = () => getTournamentRecord(tournamentEngine.getTournamentId())!.events![0].drawDefinitions![0];
const groups = () => draw().structures!.find((structure) => structure.stage === MAIN)!;
const placed = (structureName: string) =>
  draw()
    .structures!.find((structure) => structure.structureName === structureName)!
    .positionAssignments!.filter((assignment) => assignment.participantId).length;

// two groups of four; the entries that are missing leave BYEs in the groups
function playGroups(eventType: string, participantsCount: number) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawType: ROUND_ROBIN_WITH_PLAYOFF,
        participantsCount,
        drawSize: 8,
        eventType,
        drawId,
        ...(eventType === TEAM ? { tieFormat: resolveTieFormat('DOMINANT_DUO') } : {}),
        structureOptions: {
          groupSize: 4,
          playoffGroups: [
            { finishingPositions: [1, 2], structureName: 'Gold' },
            { finishingPositions: [3, 4], structureName: 'Silver' },
          ],
        },
      },
    ],
    nonRandom: 400101,
    setState: true,
  });
  if (eventType === TEAM) attachTeamLineUps(drawId);
  for (const group of groups().structures ?? []) {
    const byes = new Set(group.positionAssignments!.filter(({ bye }) => bye).map(({ drawPosition }) => drawPosition));
    for (const matchUp of matchUpsOf(group) ?? []) {
      if (matchUp.drawPositions?.some((drawPosition) => byes.has(drawPosition))) continue;
      const result = playFixtureResult({
        drawId,
        matchUpId: matchUp.matchUpId,
        outcome: { winningSide: 1 },
      });
      expect(result.success).toBe(true);
    }
  }
}

describe.each([
  [6, 4, 2],
  [7, 4, 3],
  [8, 4, 4],
])('a round robin of %i entries in two groups of four', (participantsCount, gold, silver) => {
  it.each([TEAM, SINGLES])('places every finisher of a %s event in its playoff', (eventType) => {
    playGroups(eventType, participantsCount);
    const result = tournamentEngine.automatedPlayoffPositioning({ drawId, structureId: groups().structureId });
    expect(result.success).toBe(true);
    expect([placed('Gold'), placed('Silver')]).toEqual([gold, silver]);
  });

  it.each([TEAM, SINGLES])(
    'gives every %s group its final order once its played matchUps are complete',
    (eventType) => {
      playGroups(eventType, participantsCount);
      for (const group of groups().structures ?? []) {
        const matchUps = tournamentEngine
          .allTournamentMatchUps()
          .matchUps.filter((matchUp) => matchUp.structureId === group.structureId);
        const { participantResults, bracketComplete } = tallyParticipantResults({ matchUps });
        const entrants = group.positionAssignments!.filter(({ participantId }) => participantId).length;
        const orders = Object.values(participantResults ?? {}).map(({ groupOrder }) => groupOrder);
        expect(bracketComplete).toBe(true);
        expect(orders.sort()).toEqual(Array.from({ length: entrants }, (_, index) => index + 1));
      }
    },
  );
});
