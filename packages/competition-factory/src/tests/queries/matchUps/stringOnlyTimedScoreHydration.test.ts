import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { COMPLETED } from '@Constants/matchUpStatusConstants';

const scoreStrings = { scoreStringSide1: '6-3', scoreStringSide2: '3-6' };

// A score can carry only its strings: an imported result, or one entered without sets. Hydration annotates the sets
// of a timed or tiebreak-only format, and a score with no sets array made every hydrated read throw.
describe('a score with strings and no sets hydrates under every annotated format', () => {
  it.each(['SET1-S:T20', 'SET3-S:TB10', 'SET3XA-S:T10'])('%s', (matchUpFormat) => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, matchUpFormat }],
      setState: true,
    });

    const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } });
    const matchUpId = matchUps[0].matchUpId;

    let result: any = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: COMPLETED, winningSide: 1, score: scoreStrings },
      matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);

    result = tournamentEngine.findMatchUp({ drawId, matchUpId, inContext: true });
    expect(result.matchUp.matchUpFormat).toEqual(matchUpFormat);
    expect(result.matchUp.score.scoreStringSide1).toEqual(scoreStrings.scoreStringSide1);
    expect(result.matchUp.score.sets).toBeUndefined();
    expect(result.matchUp.winningSide).toEqual(1);

    result = tournamentEngine.allTournamentMatchUps();
    const hydrated = result.matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
    expect(hydrated.score.scoreStringSide2).toEqual(scoreStrings.scoreStringSide2);
  });
});
