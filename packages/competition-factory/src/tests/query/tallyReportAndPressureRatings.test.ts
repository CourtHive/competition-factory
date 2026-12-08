import { tallyParticipantResults } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import { getTallyReport } from '@Query/matchUps/roundRobinTally/getTallyReport';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { ELO, WTN } from '@Constants/ratingConstants';

const RATINGS = { [ELO]: [1400, 1650, 1900, 2150], [WTN]: [8.5, 12, 16.25, 21] };

function groupMatchUps({ complete }: { complete: boolean }) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, drawType: ROUND_ROBIN }],
    completeAllMatchUps: complete,
    setState: true,
  });
  return tournamentEngine.allDrawMatchUps({ drawId, inContext: complete }).matchUps;
}

/** each participant rated on one scale only, so no conversion is needed to read an ELO rating */
function ratedMatchUps(ratingType: string) {
  const matchUps = groupMatchUps({ complete: true });
  const participantIds = [...new Set(matchUps.flatMap((matchUp) => matchUp.sides.map((side) => side.participantId)))];
  const rating = (participantId: string) => ({
    SINGLES: [{ scaleName: ratingType, scaleValue: RATINGS[ratingType][participantIds.indexOf(participantId)] }],
  });
  return matchUps.map((matchUp) => ({
    ...matchUp,
    sides: matchUp.sides.map((side) => ({
      ...side,
      participant: { ...side.participant, ratings: rating(side.participantId) },
    })),
  }));
}

describe('round robin pressure ratings', () => {
  // A rating already held on the ELO scale comes back from the converter as it is, with no convertedRating: every
  // rating variation computed from it was NaN.
  it.each([ELO, WTN])('%s ratings give a finite rating variation for every participant', (ratingType) => {
    const matchUps = ratedMatchUps(ratingType);

    const { participantResults } = tallyParticipantResults({ matchUps, pressureRating: true });
    const results = Object.values<any>(participantResults ?? {});
    expect(results.length).toEqual(4);
    for (const result of results) {
      expect(result.ratingVariation.length).toEqual(3);
      expect(result.ratingVariation.every((variation) => Number.isFinite(variation))).toEqual(true);
      expect(result.pressureScores.every((pressure) => Number.isFinite(pressure))).toEqual(true);
    }
    // the variations are opposite in each matchUp, so across the group they sum to zero
    const total = results.flatMap((result) => result.ratingVariation).reduce((sum, variation) => sum + variation, 0);
    expect(Math.abs(total)).toBeLessThan(0.0001);
  });

  it('a side with ratings and no participantId records nothing', () => {
    const matchUps = ratedMatchUps(ELO);
    const [first] = matchUps;
    const sides = first.sides.map((side) => (side.sideNumber === 1 ? { ...side, participantId: undefined } : side));
    const matchUp = { ...first, sides };
    expect(() => tallyParticipantResults({ matchUps: [matchUp], pressureRating: true })).not.toThrow();
  });
});

describe('the readable tally report', () => {
  // Stored matchUps that have not been played carry no sides, and building the readable report threw on them.
  it('is built from stored matchUps that have not been played', () => {
    const matchUps = groupMatchUps({ complete: false });
    expect(matchUps.some((matchUp) => !matchUp.sides)).toEqual(true);

    const result: any = tallyParticipantResults({ matchUps, generateReport: true });
    expect(typeof result.readableReport).toEqual('string');
    expect(result.readableReport).toContain('Final Order:');
  });

  // The count of excluded directives was the length of their joined names, and the note ended with a stray brace.
  it('counts excluded directives, not the characters in their names', () => {
    const report = (excludedDirectives) => [{ excludedDirectives }];
    let readable = getTallyReport({ matchUps: [], order: [], report: report([{ attribute: 'wins' }]) });
    expect(readable).toContain('1 directive was excluded due to participants limit\r\n');
    expect(readable).not.toContain('}');

    readable = getTallyReport({
      report: report([{ attribute: 'matchUpsPct' }, { attribute: 'gamesPct' }]),
      matchUps: [],
      order: [],
    });
    expect(readable).toContain('2 directives were excluded due to participants limit\r\n');
    expect(readable).toContain('Excluded: matchUpsPct, gamesPct');
  });
});
