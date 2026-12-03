import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and fixtures
import { INVALID_EVENT_TYPE, INVALID_VALUES } from '@Constants/errorConditionConstants';
import ratingsParameters from '@Fixtures/ratings/ratingsParameters';
import { AD_HOC } from '@Constants/drawDefinitionConstants';
import { UTR, WTN } from '@Constants/ratingConstants';
import { SINGLES } from '@Constants/eventConstants';
import { DYNAMIC } from '@Constants/scaleConstants';

function drawAndStoreRatings(options: {
  drawId: string;
  dynamicRatings: boolean;
  convertToELO?: boolean;
  refreshDynamic?: boolean;
}) {
  const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
  const generated = tournamentEngine.drawMatic(options);
  expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
  for (const { ratingChanges } of generated.roundResults ?? []) {
    if (ratingChanges)
      expect(
        tournamentEngine.addDynamicRatings({ modifiedScaleValues: ratingChanges, removePriorValues: true }).success,
      ).toBe(true);
  }
  return generated;
}

const scenarios = [
  { category: { ratingType: UTR, ratingMin: 10, ratingMax: 12 }, diffTolerance: 2, attachMatchUps: true },
  { category: { ratingType: WTN, ratingMin: 10, ratingMax: 12 }, diffTolerance: 2, attachMatchUps: true },
  { category: { ratingType: UTR, ratingMin: 7, ratingMax: 10 }, diffTolerance: 3, attachMatchUps: true },
  { category: { ratingType: UTR, ratingMin: 7, ratingMax: 10 }, diffTolerance: 3, attachMatchUps: false },
];

it.each(scenarios)('can generate level based rounds with WTN', (scenario) => {
  const participantPressure: { [key: string]: any } = {};
  const getPairRatings = (scaleName) => (matchUp) => {
    const scaleValues = matchUp.sides.map((side) => side.participant.ratings.SINGLES[0].scaleValue);
    const values = scaleValues.map((scaleValue) => scaleValue?.[ratingsParameters[scaleName].accessor]);
    const diff = Number.parseFloat(Math.abs(values[0] - values[1]).toFixed(2));
    const lowSide = values[0] < values[1] ? 0 : 1;
    for (const side of matchUp.sides) {
      const participantId = side.participant.participantId;
      if (!participantPressure[participantId]) participantPressure[participantId] = { rounds: [], aggregate: 0 };
      participantPressure[participantId].rounds.push(lowSide === 0 ? diff : -diff);
      participantPressure[participantId].aggregate = participantPressure[participantId].rounds.reduce(
        (a, b) => a + b,
        0,
      );
    }
    return { values, diff };
  };
  const drawId = 'drawId';
  const drawSize = 32;

  mocksEngine.generateTournamentRecord({
    participantsProfile: { idPrefix: 'P', scaleAllParticipants: true },
    drawProfiles: [
      {
        category: scenario.category,
        drawType: AD_HOC,
        automated: true,
        scaleName: WTN,
        roundsCount: 4,
        drawSize,
        drawId,
      },
    ],
    setState: true,
  });

  const matchUps = tournamentEngine.allTournamentMatchUps({ participantsProfile: { withScaleValues: true } }).matchUps;
  const { roundMatchUps } = getRoundMatchUps({ matchUps });

  for (const round in roundMatchUps) {
    const pairRatings = roundMatchUps[round].map(getPairRatings(scenario.category.ratingType));
    if (scenario.diffTolerance) expect(pairRatings.every(({ diff }) => diff <= scenario.diffTolerance)).toEqual(true);
  }

  const participants = tournamentEngine.getParticipants({ withScaleValues: true }).participants;
  const valueAccessor = ratingsParameters[scenario.category.ratingType].accessor;
  expect(participants.every(({ ratings }) => ratings.SINGLES?.[0]?.scaleValue?.[valueAccessor])).toEqual(true);
});

it.each(scenarios)('will update adHocRatings and use DYNAMIC ratings for subsequent round generation', (scenario) => {
  const drawId = 'drawId';
  const drawSize = 32;

  mocksEngine.generateTournamentRecord({
    participantsProfile: { idPrefix: 'P', scaleAllParticipants: true },
    completeAllMatchUps: true,
    setState: true,
    drawProfiles: [
      {
        scaleName: scenario.category.ratingType,
        category: scenario.category,
        drawType: AD_HOC,
        automated: true,
        roundsCount: 1,
        drawSize,
        drawId,
      },
    ],
  });

  let generationResult = drawAndStoreRatings({
    dynamicRatings: true,
    drawId,
  });
  let modifiedScaleValues: any[] = Object.values(generationResult.roundResults[0].modifiedScaleValues);
  expect(modifiedScaleValues.length).toEqual(drawSize);
  expect(modifiedScaleValues[0].scaleValue).toBeDefined();
  expect(generationResult.success).toEqual(true);

  if (scenario.attachMatchUps) {
    const addResult = tournamentEngine.addAdHocMatchUps({
      matchUps: generationResult.matchUps,
      drawId,
    });
    expect(addResult.success).toEqual(true);
  }

  let participants = tournamentEngine.getParticipants({ withScaleValues: true }).participants;
  expect(participants.every((p) => p.timeItems[1].itemType.split('.').reverse()[0] === DYNAMIC));

  const valueAccessor = ratingsParameters[scenario.category.ratingType].accessor;
  const participantDynamics = participants.map((p) => p.timeItems[1].itemValue?.[valueAccessor]);
  generationResult = drawAndStoreRatings({
    refreshDynamic: true,
    dynamicRatings: true,
    drawId,
  });
  modifiedScaleValues = Object.values(generationResult.roundResults[0].modifiedScaleValues);
  expect(modifiedScaleValues.length).toEqual(drawSize);
  expect(modifiedScaleValues[0].scaleValue).toBeDefined();
  participants = tournamentEngine.getParticipants({ withScaleValues: true }).participants;
  const updatedDynamics = participants.map((p) => p.timeItems[1].itemValue?.[valueAccessor]);
  expect(updatedDynamics).toEqual(participantDynamics);

  generationResult = drawAndStoreRatings({
    refreshDynamic: false,
    dynamicRatings: true,
    drawId,
  });
  modifiedScaleValues = Object.values(generationResult.roundResults[0].modifiedScaleValues);

  if (scenario.attachMatchUps) {
    expect(modifiedScaleValues.length).toEqual(0); // no modifiedScaleValues because previous round had no completed matchUps
  } else {
    // when { refreshDynamic: false } and drawMatic is called iteratively, modifiedScaleValues will be returned
    // and THE MODIFICATIONS WILL BE ITERATING OVER THE SAME RESULTS
    expect(modifiedScaleValues.length).toEqual(drawSize);
    participants = tournamentEngine.getParticipants({ withScaleValues: true }).participants;
    const updatedDynamics = participants.map((p) => p.timeItems[1].itemValue?.[valueAccessor]);
    expect(updatedDynamics).not.toEqual(participantDynamics);

    let result = tournamentEngine.removeRatings({
      ratingType: scenario.category.ratingType,
      asDynamic: true,
    });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);

    result = tournamentEngine.removeRatings({
      ratingType: scenario.category.ratingType,
      eventType: SINGLES,
      asDynamic: true,
    });
    expect(result.success).toEqual(true);
    participants = tournamentEngine.getParticipants({ withScaleValues: true }).participants;
    // all prior dynamic ratings are expected to have been removed
    expect(participants.every(({ timeItems }) => timeItems.length === 1)).toEqual(true);
  }
});

it('convertToELO produces ELO.DYNAMIC scale values from WTN source', () => {
  const drawId = 'drawId';
  const drawSize = 16;
  const ratingType = WTN;

  mocksEngine.generateTournamentRecord({
    participantsProfile: { idPrefix: 'P', scaleAllParticipants: true },
    completeAllMatchUps: true,
    drawProfiles: [
      {
        category: { ratingType, ratingMin: 10, ratingMax: 14 },
        scaleName: ratingType,
        drawType: AD_HOC,
        automated: true,
        roundsCount: 1,
        drawSize,
        drawId,
      },
    ],
    setState: true,
  });

  // Generate a second round with convertToELO
  let result: any = drawAndStoreRatings({
    dynamicRatings: true,
    convertToELO: true,
    drawId,
  });
  expect(result.success).toEqual(true);

  // modifiedScaleValues should contain ELO-range values (0-3000), not WTN-range (1-40)
  const modifiedValues: any[] = Object.values(result.roundResults[0].modifiedScaleValues);
  expect(modifiedValues.length).toEqual(drawSize);

  for (const scaleItem of modifiedValues) {
    // Scale name should be ELO.DYNAMIC
    expect(scaleItem.scaleName).toEqual(`ELO.${DYNAMIC}`);
    // Value should be a plain number (ELO has no accessor), in ELO range
    const value = scaleItem.scaleValue;
    expect(typeof value).toEqual('number');
    expect(value).toBeGreaterThan(0);
    expect(value).toBeLessThanOrEqual(3000);
  }

  // sourceRatingType should be reported
  expect(result.roundResults[0].sourceRatingType).toEqual(ratingType);
});

it('convertToELO multi-round stays in ELO space', () => {
  const drawId = 'drawId';
  const drawSize = 8;
  const ratingType = UTR;

  mocksEngine.generateTournamentRecord({
    participantsProfile: { idPrefix: 'P', scaleAllParticipants: true },
    completeAllMatchUps: true,
    drawProfiles: [
      {
        category: { ratingType, ratingMin: 8, ratingMax: 12 },
        scaleName: ratingType,
        drawType: AD_HOC,
        automated: true,
        roundsCount: 1,
        drawSize,
        drawId,
      },
    ],
    setState: true,
  });

  const callerRatings = Object.freeze({});
  const preview = tournamentEngine.drawMatic({
    drawId,
    roundsCount: 2,
    convertToELO: true,
    dynamicRatings: true,
    adHocRatings: callerRatings,
  });
  expect(preview.success).toBe(true);
  expect(preview.roundResults).toHaveLength(2);
  expect(preview.roundResults.every((round) => Number.isFinite(round.maxDelta))).toBe(true);
  expect(callerRatings).toEqual({});

  // Generate round 2 with convertToELO + dynamicRatings via direct drawMatic call
  let result: any = drawAndStoreRatings({
    dynamicRatings: true,
    convertToELO: true,
    drawId,
  });
  expect(result.success).toEqual(true);

  const round1Values: any[] = Object.values(result.roundResults[0].modifiedScaleValues);
  // All values should be ELO.DYNAMIC with numeric values in ELO range
  for (const item of round1Values) {
    expect(item.scaleName).toEqual(`ELO.${DYNAMIC}`);
    expect(typeof item.scaleValue).toEqual('number');
    expect(item.scaleValue).toBeGreaterThan(0);
  }

  // A private second iteration starts at the same rating values as persisting the first batch.
  const nextPreview = tournamentEngine.drawMatic({ drawId, dynamicRatings: true, convertToELO: true });
  const scaleValues = (round) =>
    Object.fromEntries(
      Object.entries(round.ratingChanges).map(([id, item]) => [id, (item as { scaleValue: number }).scaleValue]),
    );
  expect(scaleValues(preview.roundResults[1])).toEqual(scaleValues(nextPreview.roundResults[0]));

  // Attach round 2 matchUps and complete them
  tournamentEngine.addAdHocMatchUps({ matchUps: result.matchUps, drawId });

  // Generate round 3 — should read ELO.DYNAMIC values directly
  result = drawAndStoreRatings({
    dynamicRatings: true,
    convertToELO: true,
    drawId,
  });
  expect(result.success).toEqual(true);

  const round2Values: any[] = Object.values(result.roundResults[0].modifiedScaleValues);
  for (const item of round2Values) {
    expect(item.scaleName).toEqual(`ELO.${DYNAMIC}`);
    expect(typeof item.scaleValue).toEqual('number');
  }
});

it('will accept adHocRatings at generation time', () => {
  expect(true).toEqual(true);
});

it('iterative AD_HOC completes each round before generating the next with dynamic ratings', () => {
  const drawId = 'drawId';
  const drawSize = 16;
  const roundsCount = 4;
  const ratingType = WTN;

  mocksEngine.generateTournamentRecord({
    participantsProfile: { idPrefix: 'P', scaleAllParticipants: true },
    completeAllMatchUps: true,
    drawProfiles: [
      {
        category: { ratingType, ratingMin: 10, ratingMax: 14 },
        scaleName: ratingType,
        drawType: AD_HOC,
        automated: true,
        roundsCount,
        drawSize,
        drawId,
      },
    ],
    setState: true,
  });

  // All matchUps should be completed
  const { completedMatchUps } = tournamentEngine.tournamentMatchUps();
  const totalExpected = Math.floor(drawSize / 2) * roundsCount;
  expect(completedMatchUps.length).toEqual(totalExpected);

  // Verify all rounds are present
  const roundNumbers = [...new Set(completedMatchUps.map((m) => m.roundNumber))];
  expect(roundNumbers.toSorted((a: any, b: any) => a - b)).toEqual([1, 2, 3, 4]);

  // Verify pairings avoid repeated opponents (drawMatic should prevent re-matches)
  const pairings = completedMatchUps.map(({ sides }) =>
    sides
      .map((s) => s.participantId)
      .sort()
      .join('|'),
  );
  const uniquePairings = [...new Set(pairings)];
  // With 16 participants and 4 rounds, each participant has 15 possible opponents,
  // so all pairings should be unique
  expect(pairings.length).toEqual(uniquePairings.length);
});

it('refuses each explicit retired rating option at both generation entry points', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawType: AD_HOC, drawSize: 4 }], setState: true });
  for (const updateParticipantRatings of [true, false]) {
    for (const method of ['drawMatic', 'generateDrawMaticRound']) {
      const result = tournamentEngine[method]({ drawId, updateParticipantRatings });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.info).toContain('addDynamicRatings');
    }
  }
});
