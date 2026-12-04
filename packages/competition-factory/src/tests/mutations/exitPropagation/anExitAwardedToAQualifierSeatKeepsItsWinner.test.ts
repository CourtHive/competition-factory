import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MAIN } from '@Constants/drawDefinitionConstants';

/**
 * A WALKOVER or DEFAULTED facing an empty side is stored with no `winningSide` and waits for its opponent. The one
 * exception is a seat held for a qualifier not yet placed: a director's exit awarded to that seat is stored with its
 * `winningSide`, with or without `propagateExitStatus`. Nobody advances until the qualifier is placed, and the draw
 * is `valid`. `qualifierArrivesIntoStandingExit` pins what happens when the qualifier arrives.
 */

function setUp(drawId: string) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [
          { structureProfiles: [{ stageSequence: 1, drawSize: 8, qualifyingPositions: 2 }], roundTarget: 1 },
        ],
        participantsCount: 14,
        drawSize: 16,
        drawId,
      },
    ],
    nonRandom: 400101,
    setState: true,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const main = drawDefinition.structures.find((structure: any) => structure.stage === MAIN);
  const qualifierSeat = main.positionAssignments.find((assignment: any) => assignment.qualifier).drawPosition;
  const matchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const seatMatchUp = matchUps().find(
    (matchUp: any) =>
      matchUp.structureId === main.structureId &&
      matchUp.roundNumber === 1 &&
      matchUp.drawPositions?.includes(qualifierSeat),
  );
  const qualifierSide = seatMatchUp.sides.find((side: any) => side.drawPosition === qualifierSeat);
  const otherSide = seatMatchUp.sides.find((side: any) => side.drawPosition !== qualifierSeat);
  // CONTROL: a participant faces a seat held for a qualifier not yet placed
  expect(qualifierSide.qualifier).toEqual(true);
  expect(qualifierSide.participantId).toBeUndefined();
  expect(otherSide.participantId).toBeDefined();
  return {
    winnerMatchUpId: seatMatchUp.winnerMatchUpId,
    matchUpId: seatMatchUp.matchUpId,
    qualifierSide,
    otherSide,
    matchUps,
  };
}

describe('an exit awarded to a seat held for an unplaced qualifier', () => {
  it.each([
    [WALKOVER, true],
    [WALKOVER, false],
    [DEFAULTED, true],
    [DEFAULTED, false],
  ])('%s (propagateExitStatus: %s) is stored with its winningSide', (matchUpStatus, propagateExitStatus) => {
    const drawId = `qualifier-seat-${matchUpStatus}-${propagateExitStatus}`;
    const { matchUpId, winnerMatchUpId, qualifierSide, otherSide, matchUps } = setUp(drawId);
    const winningSide = qualifierSide.sideNumber;

    const result: any = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus, winningSide },
      propagateExitStatus,
      matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);

    const stored = tournamentEngine.findMatchUp({ drawId, matchUpId }).matchUp;
    expect(stored.matchUpStatus).toEqual(matchUpStatus);
    expect(stored.winningSide).toEqual(winningSide);

    // nobody advances until the qualifier is placed
    const next = matchUps().find((matchUp: any) => matchUp.matchUpId === winnerMatchUpId);
    const seated = (next.drawPositions ?? []).filter(Boolean);
    expect(seated).not.toContain(qualifierSide.drawPosition);
    expect(seated).not.toContain(otherSide.drawPosition);
    expect(next.sides.some((side: any) => side.qualifier)).toEqual(false);

    const inconsistencies: any = tournamentEngine.getDrawInconsistencies({ drawId });
    expect(inconsistencies.valid).toEqual(true);
  });
});
