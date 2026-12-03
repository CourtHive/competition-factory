import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';
import { expect, it } from 'vitest';

// constants
import { CONSOLATION, FIRST_MATCH_LOSER_CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

const { DOMINANT_DUO } = tieFormatConstants;

const expectedRanges = [
  { finishingPositions: [5, 6, 7, 8], finishingPositionRange: '5-8', roundNumber: 2 },
  { finishingPositions: [3, 4], finishingPositionRange: '3-4', roundNumber: 3 },
];

function generate({ completeAllMatchUps }) {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        eventType: TEAM_EVENT,
        tieFormat: resolveTieFormat(DOMINANT_DUO),
        drawSize: 16,
      },
    ],
    completeAllMatchUps,
  });
  const drawDefinition = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0];
  const structureId = defined(
    defined(drawDefinition.structures, 'structures').find(({ stage }) => stage === MAIN),
    'value',
  ).structureId;
  return { tournamentRecord, drawDefinition, structureId, drawId };
}

// the FIRST_MATCHUP target round of a TEAM draw holds TEAM matchUps AND their tieMatchUps;
// only the TEAM matchUps decide whether the round's losers can still be played off
it('offers 5-8 from round 2 of an unplayed TEAM FIRST_MATCH_LOSER_CONSOLATION draw', () => {
  const { tournamentRecord, structureId, drawId } = generate({ completeAllMatchUps: false });
  tournamentEngine.setState(tournamentRecord);

  const { playoffRounds, playoffRoundsRanges } = tournamentEngine.getAvailablePlayoffProfiles({ structureId, drawId });
  expect(playoffRounds).toEqual([2, 3]);
  expect(playoffRoundsRanges).toEqual(expectedRanges);
});

// Completing a 16-team DOMINANT_DUO draw takes ~2.8s alone and took 30.2s in a Node 22 coverage
// shard, past the 30s default, which failed #5377's CI. Generous rather than tuned, like the suite's
// other heavy generators.
it('offers 5-8 from round 2 of a completed TEAM FIRST_MATCH_LOSER_CONSOLATION draw', { timeout: 180_000 }, () => {
  const { tournamentRecord, drawDefinition, structureId, drawId } = generate({ completeAllMatchUps: true });

  // a completed draw with no byes feeds nobody into consolation round 2: 4 TEAM matchUps, 12 tieMatchUps
  const consolation = defined(drawDefinition.structures, 'structures').find(({ stage }) => stage === CONSOLATION);
  const consolationR2 = defined(matchUpsOf(defined(consolation, 'consolation')), 'matchUps').filter(
    ({ roundNumber }) => roundNumber === 2,
  );
  expect(consolationR2.length).toEqual(4);

  tournamentEngine.setState(structuredClone(tournamentRecord));
  let result: any = tournamentEngine.getAvailablePlayoffProfiles({ structureId, drawId });
  expect(result.playoffRounds).toEqual([2, 3]);
  expect(result.playoffRoundsRanges).toEqual(expectedRanges); // was 5-20: 16 matchUps counted, tieMatchUps included

  // a lineUp left on the fed side populates the tieMatchUps' fed side but not the TEAM matchUp's;
  // this was the shape of the reported record, where round 2 was not offered at all
  const { lineUp } = defined(
    defined(
      defined(
        matchUpsOf(
          defined(
            defined(drawDefinition.structures, 'structures').find(({ stage }) => stage === MAIN),
            'value',
          ),
        ),
        'matchUps',
      ).find(({ roundNumber }) => roundNumber === 1),
      'value',
    ).sides,
    'sides',
  )[0];
  expect(defined(lineUp, 'lineUp').length).toBeGreaterThan(0);
  for (const matchUp of consolationR2) {
    matchUp.sides = [
      { sideNumber: 1, lineUp },
      ...defined(matchUp.sides, 'sides').filter(({ sideNumber }) => sideNumber !== 1),
    ];
  }
  tournamentEngine.setState(tournamentRecord);
  result = tournamentEngine.getAvailablePlayoffProfiles({ structureId, drawId });
  expect(result.playoffRounds).toEqual([2, 3]);
  expect(result.playoffRoundsRanges).toEqual(expectedRanges);

  result = tournamentEngine.generateAndPopulatePlayoffStructures({ roundProfiles: [{ 2: 1 }], structureId, drawId });
  expect(result.success).toEqual(true);
});
