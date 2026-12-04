import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { getMatchUpDependencies } from '@Query/matchUps/getMatchUpDependencies';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { MAIN, PLAY_OFF, QUALIFYING, ROUND_ROBIN_WITH_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { ANACHRONISM } from '@Constants/errorConditionConstants';
import { IN_PROGRESS } from '@Constants/matchUpStatusConstants';

/**
 * A MAIN seat a qualifier fills depends on the qualifying round that fills it (G2). Found by randomized testing:
 *
 * - the dependency stopped at the seat's own matchUp: it was taken after the seat's winner edge, so the rounds that
 *   follow never inherited the qualifying matchUps or their participants;
 * - a draw given alone (`getMatchUpDependencies({ drawDefinition })`, which is how the schedule writes, the recorded
 *   time check and `getMatchUpScheduleBounds` ask) had no qualifying dependency at all: links were read only from the
 *   tournament records, and the seat was recognised only by the `qualifier` flag of a side, which a matchUp read
 *   without context does not carry. A round robin's group to playoff links were missing there for the same reason;
 * - a qualifying structure added to a draw follows MAIN in its structures, and a draw given alone was processed in
 *   that order, so a seat inherited the qualifying final but not the rounds before it.
 */

const startDate = '2025-01-01';
const day2 = '2025-01-02';
const endDate = '2025-01-05';
const drawId = 'qualifierDependency';

const all = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const drawDefinitionOf = () => tournamentEngine.getEvent({ drawId }).drawDefinition;

function qualifyingDraw() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }],
        drawSize: 16,
        drawId,
      },
    ],
    nonRandom: 1,
    startDate,
    endDate,
    setState: true,
  });
  return seats();
}

function seats() {
  const matchUps = all();
  const qualifying = matchUps.filter(({ stage }) => stage === QUALIFYING);
  const qualifyingIds = qualifying.map(({ matchUpId }) => matchUpId).sort((a, b) => a.localeCompare(b));
  const qualifierSeats = matchUps.filter(
    ({ stage, roundNumber, sides }) => stage === MAIN && roundNumber === 1 && sides?.some((side) => side.qualifier),
  );
  const onward = qualifierSeats.map(({ winnerMatchUpId }) => matchUps.find((m) => m.matchUpId === winnerMatchUpId));
  const qualifyingFinals = qualifying.filter(({ finishingRound }) => finishingRound === 1);
  return { matchUps, qualifying, qualifyingIds, qualifierSeats, onward, qualifyingFinals };
}

const qualifyingOf = (dependencies: any, matchUpId: string, qualifyingIds: string[]) =>
  [...new Set<string>(dependencies[matchUpId]?.matchUpIds ?? [])]
    .filter((id) => qualifyingIds.includes(id))
    .sort((a, b) => a.localeCompare(b));

function playQualifyingAndPlaceQualifiers() {
  const { qualifying } = seats();
  for (const roundNumber of [1, 2]) {
    for (const { matchUpId, structureId } of all().filter(
      (m) => m.stage === QUALIFYING && m.roundNumber === roundNumber,
    )) {
      const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
      const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
      expect(result.success).toEqual(true);
      expect(structureId).toEqual(qualifying[0].structureId);
    }
  }
  const main = drawDefinitionOf().structures.find(({ stage }) => stage === MAIN);
  const winners = seats().qualifyingFinals.map(
    ({ sides, winningSide }) => sides.find(({ sideNumber }) => sideNumber === winningSide).participantId,
  );
  const qualifierPositions = main.positionAssignments.filter(({ qualifier }) => qualifier);
  expect(qualifierPositions.length).toEqual(2);
  qualifierPositions.forEach(({ drawPosition }, index) => {
    const result: any = tournamentEngine.qualifierDrawPositionAssignment({
      qualifyingParticipantId: winners[index],
      structureId: main.structureId,
      drawPosition,
      drawId,
    });
    expect(result.success).toEqual(true);
  });
  return winners;
}

describe('a qualifier seat and the rounds after it depend on the qualifying round', () => {
  it('the round after a qualifier seat inherits the qualifying matchUps and their participants', () => {
    const { qualifyingIds, qualifierSeats, onward, qualifying } = qualifyingDraw();
    expect(qualifyingIds.length).toEqual(6);
    const { matchUpDependencies } = tournamentEngine.getMatchUpDependencies({ includeParticipantDependencies: true });

    // CONTROL: the seat itself always had them
    for (const { matchUpId } of qualifierSeats)
      expect(qualifyingOf(matchUpDependencies, matchUpId, qualifyingIds)).toEqual(qualifyingIds);
    // the round that follows had none
    for (const { matchUpId } of onward)
      expect(qualifyingOf(matchUpDependencies, matchUpId, qualifyingIds)).toEqual(qualifyingIds);

    const qualifyingParticipantIds = qualifying.flatMap(({ sides }) => sides.map(({ participantId }) => participantId));
    const final = all().find(({ stage, finishingRound }) => stage === MAIN && finishingRound === 1);
    for (const participantId of qualifyingParticipantIds.filter(Boolean))
      expect(matchUpDependencies[final.matchUpId].participantIds).toContain(participantId);
  });

  it('holds with qualifying played and the qualifiers placed, with and without matchUps in context, by drawIds', () => {
    qualifyingDraw();
    playQualifyingAndPlaceQualifiers();
    const { qualifyingIds, qualifierSeats, onward, matchUps } = seats();
    expect(qualifierSeats.every(({ sides }) => sides.every(({ participantId }) => participantId))).toEqual(true);

    const variants = {
      default: tournamentEngine.getMatchUpDependencies(),
      drawIds: tournamentEngine.getMatchUpDependencies({ drawIds: [drawId] }),
      inContext: tournamentEngine.getMatchUpDependencies({ matchUps, drawIds: [drawId] }),
      drawDefinition: getMatchUpDependencies({ drawDefinition: drawDefinitionOf() }),
    };
    for (const { matchUpDependencies } of Object.values(variants)) {
      for (const { matchUpId } of [...qualifierSeats, ...onward])
        expect(qualifyingOf(matchUpDependencies, matchUpId, qualifyingIds)).toEqual(qualifyingIds);
    }
  });

  it('a qualifying structure added after MAIN gives the seat the whole qualifying structure', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 16, qualifiersCount: 2, drawId }],
      nonRandom: 1,
      setState: true,
    });
    const main = drawDefinitionOf().structures.find(({ stage }) => stage === MAIN);
    const result: any = tournamentEngine.addQualifyingStructure({
      targetStructureId: main.structureId,
      qualifyingPositions: 2,
      drawSize: 8,
      drawId,
    });
    expect(result.success).toEqual(true);
    // the qualifying structure follows MAIN
    expect(drawDefinitionOf().structures.map(({ stage }) => stage)).toEqual([MAIN, QUALIFYING]);

    const { qualifyingIds, qualifierSeats } = seats();
    expect(qualifyingIds.length).toEqual(6);
    expect(qualifierSeats.length).toEqual(2);
    const { matchUpDependencies } = getMatchUpDependencies({ drawDefinition: drawDefinitionOf() });
    for (const { matchUpId } of qualifierSeats)
      expect(qualifyingOf(matchUpDependencies, matchUpId, qualifyingIds)).toEqual(qualifyingIds);
  });
});

describe('the schedule checks see the qualifying round', () => {
  const write = (matchUpId: string, schedule: any) =>
    tournamentEngine.addMatchUpScheduleItems({ scheduleCompletedMatchUps: true, matchUpId, drawId, schedule });

  it('a qualifier seat may not be placed before a qualifying final', () => {
    const { qualifierSeats, onward, qualifyingFinals } = qualifyingDraw();
    expect(write(qualifyingFinals[0].matchUpId, { scheduledDate: day2, scheduledTime: '10:00' }).success).toEqual(true);

    for (const { matchUpId } of [...qualifierSeats, ...onward]) {
      const result: any = write(matchUpId, { scheduledDate: startDate, scheduledTime: '10:00' });
      expect(result.error).toEqual(ANACHRONISM);
      const { bounds } = tournamentEngine.getMatchUpScheduleBounds({ drawId, matchUpId });
      expect(bounds.earliestDate).toEqual(day2);
      expect(bounds.orderedBy).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ matchUpId: qualifyingFinals[0].matchUpId, relation: 'source' }),
        ]),
      );
    }
    // CONTROL: on the day after, it is accepted
    expect(write(qualifierSeats[0].matchUpId, { scheduledDate: '2025-01-03', scheduledTime: '10:00' }).success).toEqual(
      true,
    );
  });

  it('a qualifier seat may not record a start before a qualifying final ended', () => {
    const { qualifierSeats, qualifyingFinals } = qualifyingDraw();
    const [final] = qualifyingFinals;
    const [seat] = qualifierSeats;
    expect(write(final.matchUpId, { scheduledDate: day2, scheduledTime: '10:00' }).success).toEqual(true);
    expect(write(seat.matchUpId, { scheduledDate: day2, scheduledTime: '14:00' }).success).toEqual(true);
    expect(write(final.matchUpId, { startTime: '10:00', endTime: '12:00' }).success).toEqual(true);

    const result: any = write(seat.matchUpId, { startTime: '11:00' });
    expect(result.error).toEqual(ANACHRONISM);
    expect(result.context.blockingMatchUps).toEqual([
      expect.objectContaining({ matchUpId: final.matchUpId, relation: 'source', endTime: '12:00' }),
    ]);
    expect(write(seat.matchUpId, { startTime: '12:00' }).success).toEqual(true);
  });

  it('a playoff matchUp may not be placed before a round robin matchUp', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          structureOptions: { groupSize: 4, playoffGroups: [{ finishingPositions: [1, 2], structureName: 'Gold' }] },
          drawType: ROUND_ROBIN_WITH_PLAYOFF,
          drawSize: 16,
          drawId,
        },
      ],
      nonRandom: 1,
      startDate,
      endDate,
      setState: true,
    });
    const groupMatchUp = all().find(({ stage }) => stage === MAIN);
    const playoff = all().find(({ stage, roundNumber }) => stage === PLAY_OFF && roundNumber === 1);
    expect(write(groupMatchUp.matchUpId, { scheduledDate: day2, scheduledTime: '10:00' }).success).toEqual(true);

    const result: any = write(playoff.matchUpId, { scheduledDate: startDate, scheduledTime: '10:00' });
    expect(result.error).toEqual(ANACHRONISM);
    expect(
      tournamentEngine.getMatchUpScheduleBounds({ drawId, matchUpId: playoff.matchUpId }).bounds.earliestDate,
    ).toEqual(day2);
  });
});

describe('a position profile does not follow the qualifying link', () => {
  it('a qualifier playing in MAIN does not hold the seats of the qualifying matchUps still to play', () => {
    const { qualifying } = qualifyingDraw();
    // one qualifying section is played and its qualifier placed; the other is not played
    const final = qualifying.find(({ finishingRound }) => finishingRound === 1);
    const section = qualifying.filter(
      ({ matchUpId, winnerMatchUpId }) => matchUpId === final.matchUpId || winnerMatchUpId === final.matchUpId,
    );
    const unplayed = qualifying.filter(({ matchUpId }) => !section.some((m) => m.matchUpId === matchUpId));
    expect(section.length).toEqual(3);
    for (const { matchUpId } of section.sort((a, b) => a.roundNumber - b.roundNumber)) {
      const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
      expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toEqual(true);
    }
    const played = all().find(({ matchUpId }) => matchUpId === final.matchUpId);
    const qualifierId = played.sides.find(({ sideNumber }) => sideNumber === played.winningSide).participantId;
    const main = drawDefinitionOf().structures.find(({ stage }) => stage === MAIN);
    const { drawPosition } = main.positionAssignments.find(({ qualifier }) => qualifier);
    let result: any = tournamentEngine.qualifierDrawPositionAssignment({
      qualifyingParticipantId: qualifierId,
      structureId: main.structureId,
      drawPosition,
      drawId,
    });
    expect(result.success).toEqual(true);
    const seat = all().find(
      ({ stage, roundNumber, drawPositions }) =>
        stage === MAIN && roundNumber === 1 && drawPositions.includes(drawPosition),
    );
    // the qualifier's MAIN matchUp is under way: a score is recorded
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1', matchUpStatus: IN_PROGRESS });
    result = tournamentEngine.setMatchUpStatus({ matchUpId: seat.matchUpId, outcome, drawId });
    expect(result.success).toEqual(true);
    // CONTROL: the profile reads the seat's matchUp as active
    const { activeMatchUps } = getStructureDrawPositionProfiles({
      structureId: main.structureId,
      drawDefinition: drawDefinitionOf(),
    });
    expect(activeMatchUps.map(({ matchUpId }) => matchUpId)).toContain(seat.matchUpId);

    const { activeDependentMatchUpIds, playedDrawPositions } = getStructureDrawPositionProfiles({
      drawDefinition: drawDefinitionOf(),
      structureId: final.structureId,
    });
    // CONTROL: the played section is active
    expect(activeDependentMatchUpIds).toEqual(expect.arrayContaining(section.map(({ matchUpId }) => matchUpId)));
    // a seat may be filled from ANY qualifying matchUp: following the link would hold the unplayed section too
    expect(activeDependentMatchUpIds.filter((id) => unplayed.some((m) => m.matchUpId === id))).toEqual([]);
    const unplayedPositions = unplayed.filter(({ roundNumber }) => roundNumber === 1).flatMap((m) => m.drawPositions);
    expect(playedDrawPositions.filter((position) => unplayedPositions.includes(position))).toEqual([]);
  });
});
