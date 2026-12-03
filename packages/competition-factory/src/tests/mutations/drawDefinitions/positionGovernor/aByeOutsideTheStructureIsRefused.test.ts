import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_DRAW_POSITION } from '@Constants/errorConditionConstants';
import {
  COMPASS,
  CONSOLATION,
  CURTIS_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
} from '@Constants/drawDefinitionConstants';

/**
 * A BYE is placed only on a seat its structure has. Both public BYE placements (`assignDrawPositionBye`, and
 * `assignDrawPosition` with `bye: true`) accepted any drawPosition and added an assignment for it: a COMPASS Southwest
 * of two seats took a BYE on 4, and a feed-in consolation one past its last seat. Each is refused with
 * INVALID_DRAW_POSITION and writes nothing, as a participant, qualifier, alternate or lucky loser placed there already
 * was. A seat a matchUp of the structure lists still takes a BYE when its assignment is missing.
 */

const SOUTHWEST = 'Southwest';

function generate(drawType: string) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, drawType, participantsCount: 14 }],
    setState: true,
  });
  return drawId;
}

function structureOf(drawId: string, find: (structure: any) => boolean) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return drawDefinition.structures.find(find);
}

function seatsOf(drawId: string, structureId: string) {
  const structure = structureOf(drawId, (item) => item.structureId === structureId);
  return structure.positionAssignments;
}

function placements(drawId: string, structureId: string, drawPosition: number) {
  return [
    () => tournamentEngine.assignDrawPositionBye({ drawId, structureId, drawPosition }),
    () => tournamentEngine.assignDrawPosition({ drawId, structureId, drawPosition, bye: true }),
  ];
}

describe('a BYE on a drawPosition its structure does not have is refused', () => {
  it('COMPASS Southwest, which has two seats', () => {
    const drawId = generate(COMPASS);
    const { structureId, positionAssignments } = structureOf(drawId, (item) => item.structureName === SOUTHWEST);
    expect(positionAssignments.map(({ drawPosition }) => drawPosition)).toEqual([1, 2]);

    for (const drawPosition of [3, 4, 99, -1]) {
      for (const place of placements(drawId, structureId, drawPosition)) {
        const result = place();
        expect(result.error).toEqual(INVALID_DRAW_POSITION);
        expect(seatsOf(drawId, structureId)).toEqual(positionAssignments);
      }
    }

    // `assignDrawPosition` reads 0 as a missing drawPosition; `assignDrawPositionBye` placed a BYE on it
    const result = tournamentEngine.assignDrawPositionBye({ drawId, structureId, drawPosition: 0 });
    expect(result.error).toEqual(INVALID_DRAW_POSITION);
    expect(seatsOf(drawId, structureId)).toEqual(positionAssignments);
  });

  it.each([FEED_IN_CHAMPIONSHIP, CURTIS_CONSOLATION, FIRST_MATCH_LOSER_CONSOLATION])(
    '%s consolation, refused one past its last seat',
    (drawType) => {
      const drawId = generate(drawType);
      const { structureId, positionAssignments } = structureOf(drawId, (item) => item.stage === CONSOLATION);
      const lastSeat = Math.max(...positionAssignments.map(({ drawPosition }) => drawPosition));

      for (const place of placements(drawId, structureId, lastSeat + 1)) {
        const result = place();
        expect(result.error).toEqual(INVALID_DRAW_POSITION);
        expect(seatsOf(drawId, structureId)).toEqual(positionAssignments);
      }
    },
  );

  it('a seat a matchUp lists still takes a BYE when its assignment is missing', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 16, drawType: COMPASS, participantsCount: 14 }],
    });
    // the stored record, edited before it is loaded
    const drawDefinition: any = tournamentRecord.events?.[0].drawDefinitions?.[0];
    const structure = drawDefinition.structures.find((item) => item.stage === MAIN);
    const { drawPosition } = structure.positionAssignments.find(({ bye }) => bye);
    structure.positionAssignments = structure.positionAssignments.filter((seat) => seat.drawPosition !== drawPosition);
    tournamentEngine.setState(tournamentRecord);

    const { structureId } = structure;
    const result = tournamentEngine.assignDrawPositionBye({ drawId, structureId, drawPosition });
    expect(result.success).toEqual(true);
    const seat = seatsOf(drawId, structureId).find((item) => item.drawPosition === drawPosition);
    expect(seat.bye).toEqual(true);
  });
});
