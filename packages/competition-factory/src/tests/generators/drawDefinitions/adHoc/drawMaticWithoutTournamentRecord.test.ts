import * as governors from '@Assemblies/governors';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { AD_HOC } from '@Constants/drawDefinitionConstants';

// drawMatic declared a tournamentRecord as required although it pairs a round from the draw's entries; with dynamic
// ratings and no record it was refused while reading the prior round's ratings
function standaloneFirstRound() {
  const result: any = mocksEngine.generateEventWithDraw({
    drawProfile: { drawType: AD_HOC, automated: true, roundsCount: 1, drawSize: 8 },
    completeAllMatchUps: true,
  });
  expect(result.error).toBeUndefined();
  return { drawDefinition: result.drawDefinition, event: result.event };
}

describe('drawMatic without a tournamentRecord', () => {
  it('generates a second round', () => {
    const { drawDefinition, event } = standaloneFirstRound();
    const result: any = governors.drawsGovernor.drawMatic({ generateMatchUps: true, drawDefinition, event });
    expect(result.error).toBeUndefined();
    expect(result.matchUps.length).toEqual(4);
    expect(result.matchUps.every((matchUp) => matchUp.roundNumber === 2)).toEqual(true);
  });

  it('generates a second round with dynamic ratings, reading no ratings', () => {
    const { drawDefinition, event } = standaloneFirstRound();
    const result: any = governors.drawsGovernor.drawMatic({
      generateMatchUps: true,
      dynamicRatings: true,
      scaleName: 'WTN',
      drawDefinition,
      event,
    });
    expect(result.error).toBeUndefined();
    expect(result.matchUps.length).toEqual(4);
    expect(result.matchUps.every((matchUp) => matchUp.roundNumber === 2)).toEqual(true);
  });
});
