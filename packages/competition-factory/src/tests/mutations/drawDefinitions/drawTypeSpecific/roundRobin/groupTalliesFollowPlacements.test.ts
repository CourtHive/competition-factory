import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

// A round robin group's stored tallies are what a fresh tally of its matchUps gives, after a placement as after a
// score. A placement that seats a participant where a BYE was, or a BYE where a participant was, changes whether the
// group is complete: a complete group's tallies carry `groupOrder`, an incomplete one's `provisionalOrder`. Before, a
// placement left the tallies as the last score wrote them, and the next score or clear rewrote them (found by
// randomized testing).

function generate({ drawSize, participantsCount, groupSize }) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: drawSize + 4 },
    drawProfiles: [
      { drawType: ROUND_ROBIN, structureOptions: { groupSize }, alternatesCount: 2, participantsCount, drawSize },
    ],
    setState: true,
    nonRandom: 1,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const container = drawDefinition.structures[0];
  return { drawId, structureId: container.structureId };
}

function groups(drawId: string) {
  return tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structures;
}

function groupMatchUps(drawId: string, groupIndex: number) {
  const group = groups(drawId)[groupIndex];
  return tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter((matchUp) => matchUp.structureId === group.structureId);
}

function score(drawId: string, matchUpId: string) {
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide: 1 });
  const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
  expect(result.success).toEqual(true);
}

function tallies(drawId: string) {
  return groups(drawId).map((group) =>
    group.positionAssignments.map(({ drawPosition, participantId, tally }) => ({ drawPosition, participantId, tally })),
  );
}

/** the stored tallies, and the tallies a fresh tally of the same matchUps writes */
function storedAndFresh(drawId: string, structureId: string) {
  const stored = tallies(drawId);
  const refreshed = tournamentEngine.updateParticipantResults({ drawId, structureId });
  expect(refreshed.success).toEqual(true);
  return { stored, fresh: tallies(drawId) };
}

function bye(drawId: string, groupIndex: number) {
  return groups(drawId)[groupIndex].positionAssignments.find((assignment) => assignment.bye);
}

describe('round robin group tallies follow placements', () => {
  it('an alternate seated at the BYE of a completed group withdraws its groupOrder', () => {
    const { drawId, structureId } = generate({ drawSize: 4, participantsCount: 3, groupSize: 4 });
    for (const matchUp of groupMatchUps(drawId, 0).filter((matchUp) => matchUp.matchUpStatus !== BYE))
      score(drawId, matchUp.matchUpId);
    expect(tallies(drawId)[0].some(({ tally }) => tally?.groupOrder)).toEqual(true);

    const { drawPosition } = bye(drawId, 0);
    const action = tournamentEngine
      .positionActions({ drawId, structureId: groups(drawId)[0].structureId, drawPosition })
      .validActions.find(({ type }) => type === 'ALTERNATE');
    const result = tournamentEngine.alternateDrawPositionAssignment({
      ...action.payload,
      alternateParticipantId: action.availableAlternatesParticipantIds[0],
    });
    expect(result.success).toEqual(true);
    expect(groupMatchUps(drawId, 0).some(({ matchUpStatus }) => matchUpStatus === TO_BE_PLAYED)).toEqual(true);

    const { stored, fresh } = storedAndFresh(drawId, structureId);
    expect(stored[0].some(({ tally }) => tally?.groupOrder)).toEqual(false);
    expect(stored).toEqual(fresh);
  });

  it('a BYE swapped out of a completed group withdraws its groupOrder and completes the other group', () => {
    // two groups of four, six participants: a BYE in each, and a second BYE given to the first group
    const { drawId, structureId } = generate({ drawSize: 8, participantsCount: 6, groupSize: 4 });
    const full = 0;
    const other = 1;
    const leaving = groups(drawId)[full].positionAssignments.find(({ participantId }) => participantId).drawPosition;
    const removed = tournamentEngine.removeDrawPositionAssignment({
      structureId,
      drawPosition: leaving,
      drawId,
    });
    expect(removed.success).toEqual(true);
    const byed = tournamentEngine.assignDrawPositionBye({
      structureId,
      drawPosition: leaving,
      drawId,
    });
    expect(byed.success).toEqual(true);
    const byes = (index: number) => groups(drawId)[index].positionAssignments.filter(({ bye }) => bye).length;
    expect([byes(full), byes(other)]).toEqual([2, 1]);
    const real = (index: number) => groupMatchUps(drawId, index).filter((matchUp) => matchUp.matchUpStatus !== BYE);
    // the group of two BYEs has one matchUp: played, the group is complete
    expect(real(full).length).toEqual(1);
    score(drawId, real(full)[0].matchUpId);
    // in the other group the matchUp not involving one participant is played; that participant moves out
    const mover = groups(drawId)[other].positionAssignments.find(({ participantId }) => participantId);
    const played = real(other).filter((matchUp) => !matchUp.drawPositions.includes(mover.drawPosition));
    expect(played.length).toEqual(1);
    score(drawId, played[0].matchUpId);
    expect(tallies(drawId)[full].some(({ tally }) => tally?.groupOrder)).toEqual(true);
    expect(tallies(drawId)[other].some(({ tally }) => tally?.groupOrder)).toEqual(false);

    const result = tournamentEngine.swapDrawPositionAssignments({
      drawPositions: [bye(drawId, full).drawPosition, mover.drawPosition],
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);

    // the mover now has two matchUps to play in the first group; the second group's one matchUp is played
    const { stored, fresh } = storedAndFresh(drawId, structureId);
    expect(stored[full].some(({ tally }) => tally?.groupOrder)).toEqual(false);
    expect(stored[other].some(({ tally }) => tally?.groupOrder)).toEqual(true);
    expect(stored).toEqual(fresh);
  });

  it('a participant replaced with a BYE completes the group and writes its groupOrder', () => {
    const { drawId, structureId } = generate({ drawSize: 4, participantsCount: 4, groupSize: 4 });
    const leaver = groups(drawId)[0].positionAssignments[3];
    for (const matchUp of groupMatchUps(drawId, 0).filter(
      (matchUp) => !matchUp.drawPositions.includes(leaver.drawPosition),
    ))
      score(drawId, matchUp.matchUpId);
    expect(tallies(drawId)[0].some(({ tally }) => tally?.groupOrder)).toEqual(false);

    const result = tournamentEngine.removeDrawPositionAssignment({
      structureId,
      drawPosition: leaver.drawPosition,
      replaceWithBye: true,
      drawId,
    });
    expect(result.success).toEqual(true);

    const { stored, fresh } = storedAndFresh(drawId, structureId);
    expect(stored[0].some(({ tally }) => tally?.groupOrder)).toEqual(true);
    expect(stored).toEqual(fresh);
  });

  it('a refused placement leaves the record byte-identical', () => {
    const { drawId, structureId } = generate({ drawSize: 4, participantsCount: 3, groupSize: 4 });
    for (const matchUp of groupMatchUps(drawId, 0).filter((matchUp) => matchUp.matchUpStatus !== BYE))
      score(drawId, matchUp.matchUpId);
    const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    const scored = groups(drawId)[0].positionAssignments.find(({ participantId }) => participantId);
    // a participant with results cannot be replaced with a BYE
    const result = tournamentEngine.removeDrawPositionAssignment({
      structureId,
      drawPosition: scored.drawPosition,
      replaceWithBye: true,
      drawId,
    });
    expect(result.error).toBeDefined();
    expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
  });
});
