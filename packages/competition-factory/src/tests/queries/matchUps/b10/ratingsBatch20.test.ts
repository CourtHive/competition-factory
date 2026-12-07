import { getRatingConvertedToELO } from '@Helpers/ratings/eloConversions';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import scaleEngine from '@Engines/scaleEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import { ELO, WTN } from '@Constants/ratingConstants';
import { RATING } from '@Constants/scaleConstants';

// one completed singles matchUp won by side 1, hydrated, with the given WTN scale values on each side
const completedMatchUp = (side1Value: any, side2Value: any) => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawSize: 2, outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 }] },
    ],
    setState: true,
  });
  const matchUp: any = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps[0];
  const values = { 1: side1Value, 2: side2Value };
  for (const side of matchUp.sides) {
    side.participant.ratings = { [SINGLES]: [{ scaleName: WTN, scaleValue: values[side.sideNumber] }] };
  }
  return matchUp;
};

describe('getPredictiveAccuracy', () => {
  it('does not reorder the sides of the matchUps it is given', () => {
    const matchUp = completedMatchUp({ wtnRating: 10 }, { wtnRating: 20 });
    matchUp.sides.reverse();
    const before = matchUp.sides.map(({ sideNumber }) => sideNumber);
    expect(before).toEqual([2, 1]);

    const result: any = tournamentEngine.getPredictiveAccuracy({ matchUps: [matchUp], scaleName: WTN });
    expect(result.success).toEqual(true);
    expect(matchUp.sides.map(({ sideNumber }) => sideNumber)).toEqual(before);
  });

  it('excludes a nonnumeric rating as a missing value rather than a wrong prediction', () => {
    const matchUp = completedMatchUp({ wtnRating: 'unrated' }, { wtnRating: 20 });
    const result: any = tournamentEngine.getPredictiveAccuracy({ matchUps: [matchUp], scaleName: WTN });
    expect(result.accuracy.negative).toEqual([]);
    expect(result.accuracy.affirmative).toEqual([]);
    expect(result.accuracy.excluded).toHaveLength(1);
    expect(result.accuracy.excluded[0].missingValues).toEqual(true);
  });

  it('returns a numeric-string rating as a number', () => {
    const matchUp = completedMatchUp({ wtnRating: '10.5' }, { wtnRating: 20 });
    const result: any = tournamentEngine.getPredictiveAccuracy({ matchUps: [matchUp], scaleName: WTN });
    expect(result.accuracy.affirmative).toHaveLength(1);
    expect(result.accuracy.affirmative[0].sideValues.map(({ value }) => value)).toEqual([10.5, 20]);
    expect(result.accuracy.affirmative[0].valuesGap).toEqual(-9.5);
  });

  it('returns a numeric-string exclusion value as a number', () => {
    const matchUp = completedMatchUp({ wtnRating: 10, confidence: '70' }, { wtnRating: 20, confidence: 90 });
    const result: any = tournamentEngine.getPredictiveAccuracy({
      exclusionRule: { valueAccessor: 'confidence', range: [60, 80] },
      matchUps: [matchUp],
      scaleName: WTN,
    });
    expect(result.accuracy.excluded).toHaveLength(1);
    expect(result.accuracy.excluded[0].exclusionValues).toEqual([70]);
  });

  it('excludes a side without a participant as missing values, not as an exclusion-rule match', () => {
    const matchUp = completedMatchUp({ wtnRating: 10, confidence: 90 }, { wtnRating: 20, confidence: 90 });
    delete matchUp.sides.find(({ sideNumber }) => sideNumber === 2).participant;
    const result: any = tournamentEngine.getPredictiveAccuracy({
      exclusionRule: { valueAccessor: 'confidence', range: [60, 80] },
      matchUps: [matchUp],
      scaleName: WTN,
    });
    expect(result.accuracy.excluded).toHaveLength(1);
    const [excluded] = result.accuracy.excluded;
    expect(excluded.exclusionValues).toBeUndefined();
    expect(excluded.missingValues).toEqual(true);
  });

  it('judges doubles by the individuals singles ratings when singlesForDoubles is set', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawSize: 2,
          eventType: DOUBLES,
          outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 }],
        },
      ],
      setState: true,
    });
    const matchUp: any = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps[0];
    for (const side of matchUp.sides) {
      for (const individual of side.participant.individualParticipants) {
        individual.ratings = { [SINGLES]: [{ scaleName: WTN, scaleValue: { wtnRating: side.sideNumber * 10 } }] };
      }
    }

    const result: any = tournamentEngine.getPredictiveAccuracy({
      singlesForDoubles: true,
      matchUps: [matchUp],
      matchUpType: DOUBLES,
      scaleName: WTN,
      zoneMargin: 50,
    });
    expect(result.zoneData).toHaveLength(1);
    expect(result.accuracy.excluded).toEqual([]);
    expect(result.accuracy.affirmative).toHaveLength(1);
    expect(result.accuracy.affirmative[0].sideValues.map(({ value }) => value)).toEqual([20, 40]);
  });
});

describe('ELO zero is a rating', () => {
  it('calculates a match from a zero ELO rather than the default', () => {
    const result: any = scaleEngine.calculateNewRatings({ ratingType: ELO, winnerRating: 0, loserRating: 1500 });
    // a 0-rated winner over a 1500 gains close to the full K; read as 1500 it would gain half of it
    expect(result.newWinnerRating).toBeLessThan(100);
    expect(result.newLoserRating).toBeLessThan(1500);
  });

  it('starts a dynamic rating from a stored zero ELO', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { drawSize: 2, outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-0 6-0', winningSide: 1 }] },
      ],
      setState: true,
    });
    const matchUp: any = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps[0];
    const idOf = (sideNumber: number) => matchUp.sides.find((side) => side.sideNumber === sideNumber).participantId;
    const rating = (scaleValue: number) => ({ scaleType: RATING, scaleName: ELO, eventType: SINGLES, scaleValue });
    const set: any = tournamentEngine.setParticipantScaleItems({
      scaleItemsWithParticipantIds: [
        { participantId: idOf(1), scaleItems: [rating(0)] },
        { participantId: idOf(2), scaleItems: [rating(1500)] },
      ],
    });
    expect(set.error).toBeUndefined();

    const result: any = scaleEngine.generateDynamicRatings({ matchUpIds: [matchUp.matchUpId] });
    expect(result.success).toEqual(true);
    expect(result.modifiedScaleValues[idOf(1)].scaleValue).toBeLessThan(200);
  });
});

describe('ELO conversion', () => {
  it('holds a converted rating at the ELO floor rather than below it', () => {
    const converted = getRatingConvertedToELO({ sourceRatingType: WTN, sourceRating: 40 });
    expect(converted).toEqual(0);
  });
});
