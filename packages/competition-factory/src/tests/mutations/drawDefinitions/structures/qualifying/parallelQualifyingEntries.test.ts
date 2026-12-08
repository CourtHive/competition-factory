import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import {
  offered,
  openSeat,
  partlyPositioned,
  positionedIn,
  seatOf,
  seatsOf,
  setupEvent,
} from './parallelQualifyingHarness';

// constants
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { WITHDRAWN } from '@Constants/entryStatusConstants';
import {
  EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT,
  PARTICIPANT_COUNT_EXCEEDS_DRAW_SIZE,
} from '@Constants/errorConditionConstants';

describe('entry changes after parallel qualifying structures are generated', () => {
  it('qualifying entries added to the draw join the shared pool, unplaced: either structure may take them', () => {
    const { eventId, qualifyingIds, spareIds } = setupEvent({ qualifying: 20, spare: 6 });
    const { drawId, a, b, inA, inB } = partlyPositioned(eventId, qualifyingIds);
    expect(offered(drawId, a)).toEqual([]);
    expect(offered(drawId, b)).toEqual([]);

    const added = spareIds.slice(0, 4);
    let result: any = tournamentEngine.addEventEntries({ eventId, participantIds: added, entryStage: QUALIFYING });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addDrawEntries({ drawId, participantIds: added, entryStage: QUALIFYING });
    expect(result.success).toEqual(true);

    // nobody is positioned by the entry, and nobody positioned is moved
    expect(positionedIn(drawId, a).toSorted()).toEqual(inA.toSorted());
    expect(positionedIn(drawId, b).toSorted()).toEqual(inB.toSorted());
    expect(offered(drawId, a)).toEqual(added.toSorted());
    expect(offered(drawId, b)).toEqual(added.toSorted());

    // placed in one structure, an added participant is no longer the other's candidate
    result = tournamentEngine.assignDrawPosition({
      drawPosition: openSeat(drawId, a),
      participantId: added[0],
      structureId: a,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(offered(drawId, b)).toEqual(added.slice(1).toSorted());

    // the rest of the pool positions the other structure
    result = tournamentEngine.automatedPositioning({ drawId, structureId: b, participantIds: added.slice(1, 3) });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, b).toSorted()).toEqual([...inB, ...added.slice(1, 3)].sort());
    expect(offered(drawId, a)).toEqual([added[3]]);
  });

  it('the pool holds no more entries than the structures together have positions', () => {
    const { eventId, qualifyingIds, spareIds } = setupEvent({ qualifying: 20, spare: 6 });
    const { drawId } = partlyPositioned(eventId, qualifyingIds);
    let result: any = tournamentEngine.addEventEntries({ eventId, participantIds: spareIds, entryStage: QUALIFYING });
    expect(result.success).toEqual(true);
    // 16 + 8 positions hold 20: 4 more are accepted, 6 are not
    result = tournamentEngine.addDrawEntries({ drawId, participantIds: spareIds, entryStage: QUALIFYING });
    expect(result.error).toEqual(PARTICIPANT_COUNT_EXCEEDS_DRAW_SIZE);
    const entered = () =>
      tournamentEngine
        .getEvent({ drawId })
        .drawDefinition.entries.filter((entry: any) => entry.entryStage === QUALIFYING).length;
    expect(entered()).toEqual(20);
    result = tournamentEngine.addDrawEntries({ drawId, participantIds: spareIds.slice(0, 4), entryStage: QUALIFYING });
    expect(result.success).toEqual(true);
    expect(entered()).toEqual(24);
  });

  it('withdrawing or removing an entry positioned in one structure leaves the other structure as it was', () => {
    const { eventId, qualifyingIds } = setupEvent({ qualifying: 22 });
    const { drawId, a, b, inA, inB, unplaced } = partlyPositioned(eventId, qualifyingIds);
    const seatsOfB = JSON.stringify(seatsOf(drawId, b));
    const unchangedB = () => expect(JSON.stringify(seatsOf(drawId, b))).toEqual(seatsOfB);
    expect(offered(drawId, b)).toEqual(unplaced.toSorted());

    // an entry positioned in a structure is not removed from the draw
    let result: any = tournamentEngine.removeDrawEntries({ drawId, eventId, participantIds: [inA[0]] });
    expect(result.error).toEqual(EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT);
    expect(positionedIn(drawId, a).toSorted()).toEqual(inA.toSorted());
    unchangedB();

    // withdrawn from its position: out of the pool, the other structure untouched
    result = tournamentEngine.removeDrawPositionAssignment({
      drawPosition: seatOf(drawId, a, inA[0]),
      entryStatus: WITHDRAWN,
      structureId: a,
      drawId,
    });
    expect(result.success).toEqual(true);
    unchangedB();
    expect(positionedIn(drawId, a).toSorted()).toEqual(inA.slice(1).toSorted());
    expect(offered(drawId, b)).toEqual(unplaced.toSorted());
    expect(offered(drawId, a)).toEqual(unplaced.toSorted());

    // removed from its position only: back in the shared pool, a candidate of both structures
    result = tournamentEngine.removeDrawPositionAssignment({
      drawPosition: seatOf(drawId, a, inA[1]),
      structureId: a,
      drawId,
    });
    expect(result.success).toEqual(true);
    unchangedB();
    expect(offered(drawId, b)).toEqual([...unplaced, inA[1]].sort());
    expect(offered(drawId, a)).toEqual([...unplaced, inA[1]].sort());

    // and, unplaced, its entry is removed from the draw
    result = tournamentEngine.removeDrawEntries({ drawId, eventId, participantIds: [inA[1]] });
    expect(result.success).toEqual(true);
    unchangedB();
    expect(positionedIn(drawId, a).toSorted()).toEqual(inA.slice(2).toSorted());
    expect(positionedIn(drawId, b).toSorted()).toEqual(inB.toSorted());
    expect(offered(drawId, b)).toEqual(unplaced.toSorted());
  });
});
