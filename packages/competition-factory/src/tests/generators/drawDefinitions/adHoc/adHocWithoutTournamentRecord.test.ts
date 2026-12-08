import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { AD_HOC } from '@Constants/drawDefinitionConstants';

// An automated AD_HOC draw generated without a tournamentRecord looked up its participants' ratings in the absent
// record and threw a TypeError before generating any round.
describe('automated AD_HOC draw without a tournamentRecord', () => {
  it('generates and completes every requested round', () => {
    const drawSize = 8;
    const roundsCount = 2;
    const result: any = mocksEngine.generateEventWithDraw({
      drawProfile: { drawType: AD_HOC, automated: true, roundsCount, drawSize },
      completeAllMatchUps: true,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);

    const matchUps = result.drawDefinition.structures[0].matchUps;
    expect(matchUps.length).toEqual((drawSize / 2) * roundsCount);
    const roundNumbers = [...new Set(matchUps.map((matchUp) => matchUp.roundNumber))].sort();
    expect(roundNumbers).toEqual([1, 2]);
  });

  it('generates every round with a scaleName, rating none', () => {
    const drawSize = 8;
    const roundsCount = 2;
    const result: any = mocksEngine.generateEventWithDraw({
      drawProfile: { drawType: AD_HOC, automated: true, roundsCount, drawSize, scaleName: 'WTN' },
      completeAllMatchUps: true,
    });
    expect(result.error).toBeUndefined();
    expect(result.drawDefinition.structures[0].matchUps.length).toEqual((drawSize / 2) * roundsCount);
  });

  it('generates the same rounds when the draw is generated within a tournamentRecord', () => {
    const drawSize = 8;
    const roundsCount = 2;
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: AD_HOC, automated: true, roundsCount, drawSize }],
      completeAllMatchUps: true,
    });
    const structure: any = tournamentRecord.events?.[0].drawDefinitions?.[0].structures?.[0];
    const matchUps = structure?.matchUps ?? [];
    expect(matchUps.length).toEqual((drawSize / 2) * roundsCount);
  });
});
