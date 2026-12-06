import { analyzeSet } from '@Query/matchUp/analyzeSet';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_SCORE } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { IN_PROGRESS } from '@Constants/matchUpStatusConstants';

function firstMatchUp(policyDefinitions?: any) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], policyDefinitions, setState: true });
  const matchUp = tournamentEngine
    .allTournamentMatchUps()
    .matchUps.find(({ roundNumber, readyToScore }) => roundNumber === 1 && readyToScore)!;
  return { drawId, matchUpId: matchUp.matchUpId };
}

const inProgress = (side1Score: number, side2Score: number) => ({
  matchUpStatus: IN_PROGRESS,
  score: { sets: [{ setNumber: 1, side1Score, side2Score }] },
});

const storedSets = (drawId: string, matchUpId: string) =>
  tournamentEngine.findMatchUp({ drawId, matchUpId }).matchUp.score?.sets ?? [];

describe('score domain', () => {
  it('refuses a negative or fractional game score by default, writing nothing', () => {
    const { drawId, matchUpId } = firstMatchUp();
    for (const outcome of [inProgress(-1, 2), inProgress(2.5, 1)]) {
      const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
      expect(result.error).toEqual(INVALID_SCORE);
      expect(storedSets(drawId, matchUpId)).toEqual([]);
    }
  });

  it('accepts what a scoring policy scoreDomain allows', () => {
    const scoreDomain = { min: -5, integer: false };
    const { drawId, matchUpId } = firstMatchUp({ [POLICY_TYPE_SCORING]: { scoreDomain } });
    const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: inProgress(-1, 2.5) });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
  });

  it("gives a draw's competitionProfile scoreDomain precedence over the policy", () => {
    const { drawId, matchUpId } = firstMatchUp({ [POLICY_TYPE_SCORING]: { scoreDomain: { min: -5 } } });
    const { tournamentRecord } = tournamentEngine.getTournament();
    const drawDefinition = tournamentRecord.events[0].drawDefinitions[0];
    drawDefinition.competitionProfile = { version: 1, format: 'LADDER', scoreDomain: { min: 0, integer: true } };
    tournamentEngine.setState(tournamentRecord);
    const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: inProgress(-1, 2) });
    expect(result.error).toEqual(INVALID_SCORE);
  });

  it('reports a completed set with a negative game score as an invalid outcome', () => {
    const matchUpScoringFormat = parse('SET3-S:6/TB7');
    const setObject = { setNumber: 1, side1Score: 6, side2Score: -1, winningSide: 1 };
    const { isValidSetOutcome } = analyzeSet({ setObject, matchUpScoringFormat } as any);
    expect(isValidSetOutcome).toEqual(false);
  });
});
