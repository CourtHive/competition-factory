import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { clearTeamLines, decideTeamByLines } from '@Tests/testHarness/teamByLines';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, test } from 'vitest';

// constants
import { SINGLES, TEAM } from '@Constants/matchUpTypes';

const drawId = 'line-results';

function draw(format: string) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, eventType: TEAM, drawSize: 4, tieFormat: resolveTieFormat(format) }],
    nonRandom: 4321,
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  return getDrawMatchUps(drawId).find((m) => !m.collectionId && m.roundNumber === 1 && m.roundPosition === 1);
}

test('four singles decide the college tie without spending two doubles on a single point', () => {
  const team = draw(tieFormatConstants.USTA_COLLEGE);
  const lineIds = decideTeamByLines({ drawId, matchUpId: team.matchUpId, winningSide: 2 });
  const all = getDrawMatchUps(drawId);
  const played = all.filter((match) => lineIds.includes(match.matchUpId));
  expect(played).toHaveLength(4);
  for (const line of played) expect(line).toMatchObject({ matchUpType: SINGLES, winningSide: 2 });
  expect(all.find((m) => m.matchUpId === team.matchUpId).winningSide).toBe(2);
});

function standingLine() {
  const team = draw(tieFormatConstants.DOMINANT_DUO);
  const matchUpId = team.tieMatchUps[0].matchUpId;
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
  return team;
}

function results() {
  return getDrawMatchUps(drawId).map(({ matchUpStatus, winningSide, score, sides }) => ({
    matchUpStatus,
    winningSide,
    score,
    participants: sides?.map((side: any) => side.participantId),
  }));
}

test('one standing line shortens the win and survives the clear', () => {
  const team = standingLine();
  const lineIds = decideTeamByLines({ drawId, matchUpId: team.matchUpId, winningSide: 1 });
  expect(lineIds).toHaveLength(1);
  const final = getDrawMatchUps(drawId).find((m) => !m.collectionId && m.roundNumber === 2);
  expect(final.sides[0].participantId).toBe(team.sides[0].participantId);
  clearTeamLines(drawId, lineIds);
  const cleared = results();
  standingLine();
  expect(cleared).toEqual(results());
});
