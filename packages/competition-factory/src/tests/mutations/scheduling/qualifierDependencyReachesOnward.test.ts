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
 *
 * An unfilled seat can be filled from ANY matchUp of the qualifying round. A filled seat depends only on the matchUp of
 * that round its occupant won, and the matchUps before it: read as any, a recorded start in MAIN was refused because an
 * unrelated qualifying final had not ended.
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

/** a qualifying final and the matchUps before it: the path of the participant who won it */
function sectionOf(final: any, qualifying: any[]) {
  return qualifying
    .filter(({ matchUpId, winnerMatchUpId }) => matchUpId === final.matchUpId || winnerMatchUpId === final.matchUpId)
    .map(({ matchUpId }) => matchUpId)
    .sort((a, b) => a.localeCompare(b));
}

function playQualifyingAndPlaceQualifiers({ placed = 2 }: { placed?: number } = {}) {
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
  qualifierPositions.slice(0, placed).forEach(({ drawPosition }, index) => {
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

  it('a filled seat depends on the path of its own qualifier, with and without matchUps in context, by drawIds', () => {
    qualifyingDraw();
    playQualifyingAndPlaceQualifiers();
    const { qualifyingIds, qualifierSeats, onward, matchUps, qualifying, qualifyingFinals } = seats();
    expect(qualifierSeats.every(({ sides }) => sides.every(({ participantId }) => participantId))).toEqual(true);
    // the section each qualifier came through, by the qualifier
    const sectionByWinner = new Map(
      qualifyingFinals.map((final) => [
        final.sides.find(({ sideNumber }) => sideNumber === final.winningSide).participantId,
        sectionOf(final, qualifying),
      ]),
    );
    const expected = (seat: any) =>
      [
        ...new Set<string>(
          seat.sides
            .filter(({ qualifier }) => qualifier)
            .flatMap(({ participantId }) => sectionByWinner.get(participantId)),
        ),
      ].sort((a, b) => a.localeCompare(b));

    const variants = {
      default: tournamentEngine.getMatchUpDependencies(),
      drawIds: tournamentEngine.getMatchUpDependencies({ drawIds: [drawId] }),
      inContext: tournamentEngine.getMatchUpDependencies({ matchUps, drawIds: [drawId] }),
      drawDefinition: getMatchUpDependencies({ drawDefinition: drawDefinitionOf() }),
    };
    for (const { matchUpDependencies } of Object.values(variants)) {
      qualifierSeats.forEach((seat, index) => {
        expect(expected(seat).length).toEqual(3);
        expect(qualifyingOf(matchUpDependencies, seat.matchUpId, qualifyingIds)).toEqual(expected(seat));
        // the round after inherits the seat's path
        expect(qualifyingOf(matchUpDependencies, onward[index].matchUpId, qualifyingIds)).toEqual(
          expect.arrayContaining(expected(seat)),
        );
      });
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

describe('a filled qualifier seat is ordered by its own qualifying path', () => {
  const write = (matchUpId: string, schedule: any) =>
    tournamentEngine.addMatchUpScheduleItems({ scheduleCompletedMatchUps: true, matchUpId, drawId, schedule });

  /** both sections played; the first qualifier placed, the other seat left unfilled; both finals timed on day 2 */
  function oneQualifierPlaced() {
    qualifyingDraw();
    const [placedId] = playQualifyingAndPlaceQualifiers({ placed: 1 });
    const { qualifierSeats, qualifyingFinals, qualifying, qualifyingIds } = seats();
    const own = qualifyingFinals.find((final) =>
      final.sides.some(
        ({ sideNumber, participantId }) => sideNumber === final.winningSide && participantId === placedId,
      ),
    );
    const other = qualifyingFinals.find(({ matchUpId }) => matchUpId !== own.matchUpId);
    const filled = qualifierSeats.find(({ sides }) => sides.some(({ participantId }) => participantId === placedId));
    const unfilled = qualifierSeats.find(({ sides }) =>
      sides.some(({ qualifier, participantId }) => qualifier && !participantId),
    );
    expect(filled).toBeDefined();
    expect(unfilled).toBeDefined();
    expect(filled.matchUpId).not.toEqual(unfilled.matchUpId);

    for (const { matchUpId } of [own, other])
      expect(write(matchUpId, { scheduledDate: day2, scheduledTime: '10:00' }).success).toEqual(true);
    expect(write(filled.matchUpId, { scheduledDate: day2, scheduledTime: '14:00' }).success).toEqual(true);
    expect(write(own.matchUpId, { startTime: '10:00', endTime: '12:00' }).success).toEqual(true);
    expect(write(other.matchUpId, { startTime: '10:00', endTime: '13:00' }).success).toEqual(true);
    return { own, other, filled, unfilled, qualifying, qualifyingIds };
  }

  it('a start recorded before the final of the OTHER section ended is accepted', () => {
    const { filled } = oneQualifierPlaced();
    // the other final ends at 13:00; read as any qualifying matchUp, this was refused
    expect(write(filled.matchUpId, { startTime: '12:30' }).success).toEqual(true);
  });

  it('a start recorded before their OWN qualifying final ended is refused', () => {
    const { filled, own } = oneQualifierPlaced();
    const result: any = write(filled.matchUpId, { startTime: '11:00' });
    expect(result.error).toEqual(ANACHRONISM);
    expect(result.context.blockingMatchUps).toEqual([
      expect.objectContaining({ matchUpId: own.matchUpId, relation: 'source', endTime: '12:00' }),
    ]);
  });

  it('an unfilled seat still depends on both sections, a filled one on its own', () => {
    const { filled, unfilled, own, other, qualifying, qualifyingIds } = oneQualifierPlaced();
    const { matchUpDependencies } = getMatchUpDependencies({ drawDefinition: drawDefinitionOf() });
    expect(qualifyingOf(matchUpDependencies, unfilled.matchUpId, qualifyingIds)).toEqual(qualifyingIds);
    expect(qualifyingOf(matchUpDependencies, filled.matchUpId, qualifyingIds)).toEqual(sectionOf(own, qualifying));
    expect(sectionOf(own, qualifying)).not.toEqual(expect.arrayContaining([other.matchUpId]));
    // CONTROL: the unfilled seat is still refused a start before either final ended
    expect(write(unfilled.matchUpId, { scheduledDate: day2, scheduledTime: '14:00' }).success).toEqual(true);
    const result: any = write(unfilled.matchUpId, { startTime: '12:30' });
    expect(result.error).toEqual(ANACHRONISM);
  });

  it('a seat filled by a participant who won nothing in that round keeps the whole round', () => {
    qualifyingDraw();
    const { qualifyingIds, qualifying } = seats();
    // a qualifying round 1 loser placed by hand: no win recorded in the final round
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    const [first] = qualifying.filter(({ roundNumber }) => roundNumber === 1);
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: first.matchUpId, outcome }).success).toEqual(true);
    const loserId = first.sides.find(({ sideNumber }) => sideNumber === 2).participantId;
    const main = drawDefinitionOf().structures.find(({ stage }) => stage === MAIN);
    const { drawPosition } = main.positionAssignments.find(({ qualifier }) => qualifier);
    const result: any = tournamentEngine.assignDrawPosition({
      structureId: main.structureId,
      participantId: loserId,
      drawPosition,
      drawId,
    });
    expect(result.success).toEqual(true);
    const seat = all().find((m) => m.stage === MAIN && m.roundNumber === 1 && m.drawPositions.includes(drawPosition));
    // CONTROL: the seat is still a qualifier seat, now filled
    expect(drawDefinitionOf().structures.find(({ stage }) => stage === MAIN).positionAssignments).toEqual(
      expect.arrayContaining([expect.objectContaining({ drawPosition, participantId: loserId, qualifier: true })]),
    );
    const { matchUpDependencies } = getMatchUpDependencies({ drawDefinition: drawDefinitionOf() });
    expect(qualifyingOf(matchUpDependencies, seat.matchUpId, qualifyingIds)).toEqual(qualifyingIds);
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
