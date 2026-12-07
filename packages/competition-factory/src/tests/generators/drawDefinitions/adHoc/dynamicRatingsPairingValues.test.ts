import { getSideRatings } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/getSideRatings';
import { pairingHash } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/generateCandidate';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { AD_HOC } from '@Constants/drawDefinitionConstants';
import { DOUBLES } from '@Constants/eventConstants';
import { UTR, WTN } from '@Constants/ratingConstants';
import { RATING } from '@Constants/scaleConstants';

it.each([UTR, WTN])('pairs a %s dynamic-ratings DrawMatic round on finite rating differences', (ratingType) => {
  const drawId = 'drawId';
  mocksEngine.generateTournamentRecord({
    participantsProfile: { idPrefix: 'P', scaleAllParticipants: true },
    completeAllMatchUps: true,
    setState: true,
    drawProfiles: [
      {
        category: { ratingType, ratingMin: 7, ratingMax: 12 },
        scaleName: ratingType,
        drawType: AD_HOC,
        automated: true,
        roundsCount: 1,
        drawSize: 16,
        drawId,
      },
    ],
  });

  const result: any = tournamentEngine.drawMatic({ dynamicRatings: true, drawId });
  expect(result.success).toEqual(true);
  const [roundResult] = result.roundResults;
  // the round was paired on the dynamic ratings the completed round produced
  expect(Object.keys(roundResult.modifiedScaleValues).length).toEqual(16);
  expect(Number.isFinite(roundResult.maxDelta)).toEqual(true);
  expect(Number.isFinite(roundResult.maxDiff)).toEqual(true);
  expect(roundResult.maxDelta).toBeGreaterThan(0);
});

it('reads a ScaleItem rating by its scale accessor, and a pair as the sum of its individuals', () => {
  const scaleItem = (wtnRating: number) => ({
    scaleValue: { wtnRating, confidence: 80 },
    scaleType: RATING,
    scaleName: WTN,
  });
  const adHocRatings = { a: scaleItem(10), b: scaleItem(12.5), c: 7, d: 3 };

  expect(getSideRatings({ adHocRatings, scaleName: WTN, pairing: pairingHash('a', 'b') } as any)).toEqual([10, 12.5]);
  expect(getSideRatings({ adHocRatings, scaleName: WTN, pairing: pairingHash('c', 'd') } as any)).toEqual([7, 3]);

  const tournamentParticipants = [
    { participantId: 'ab', individualParticipantIds: ['a', 'b'] },
    { participantId: 'cd', individualParticipantIds: ['c', 'd'] },
  ];
  expect(
    getSideRatings({
      tournamentParticipants,
      adHocRatings,
      scaleName: WTN,
      eventType: DOUBLES,
      pairing: pairingHash('ab', 'cd'),
    }),
  ).toEqual([22.5, 10]);
});
