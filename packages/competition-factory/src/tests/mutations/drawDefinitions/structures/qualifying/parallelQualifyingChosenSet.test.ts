import { operatorDraw, positionedIn, qualifyingStructures, setupEvent } from './parallelQualifyingHarness';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { SINGLES } from '@Constants/eventConstants';
import { SEEDING } from '@Constants/scaleConstants';
import {
  INSUFFICIENT_DRAW_POSITIONS,
  INVALID_PARTICIPANT_IDS,
  INVALID_VALUES,
  PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE,
} from '@Constants/errorConditionConstants';

const SEEDING_SCALE = 'CHOSEN_SET_SEEDING';

describe('automatedPositioning positions a chosen set of participants', () => {
  it('positions exactly the participantIds given, in each parallel qualifying structure', () => {
    const { eventId, qualifyingIds } = setupEvent();
    const { drawId } = operatorDraw(eventId);
    const [a, b] = qualifyingStructures(drawId);
    const forB = qualifyingIds.slice(3, 11);
    const forA = qualifyingIds.filter((id) => !forB.includes(id));

    let result: any = tournamentEngine.automatedPositioning({
      structureId: b.structureId,
      participantIds: forB,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, b.structureId).toSorted()).toEqual(forB.toSorted());
    expect(positionedIn(drawId, a.structureId)).toEqual([]);

    // computed without applying (how a client positions), then replayed
    result = tournamentEngine.automatedPositioning({
      structureId: a.structureId,
      applyPositioning: false,
      participantIds: forA,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(
      result.positionAssignments
        .map((assignment: any) => assignment.participantId)
        .filter(Boolean)
        .sort(),
    ).toEqual(forA.toSorted());
    expect(positionedIn(drawId, a.structureId)).toEqual([]);
    const { positionAssignments, seedAssignments } = result;
    result = tournamentEngine.setPositionAssignments({
      structurePositionAssignments: [{ structureId: a.structureId, positionAssignments, seedAssignments }],
      structureId: a.structureId,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, a.structureId).toSorted()).toEqual(forA.toSorted());
    expect(positionedIn(drawId, b.structureId).toSorted()).toEqual(forB.toSorted());
  });

  it('a set smaller than the structure leaves the rest of the pool unplaced; a later set joins it', () => {
    const { eventId, qualifyingIds } = setupEvent();
    const { drawId } = operatorDraw(eventId);
    const [a] = qualifyingStructures(drawId);
    const first = qualifyingIds.slice(0, 6);
    const second = qualifyingIds.slice(6, 16);

    let result: any = tournamentEngine.automatedPositioning({
      structureId: a.structureId,
      participantIds: first,
      placeByes: false,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, a.structureId).toSorted()).toEqual(first.toSorted());

    result = tournamentEngine.automatedPositioning({ structureId: a.structureId, participantIds: second, drawId });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, a.structureId).toSorted()).toEqual([...first, ...second].sort());
  });

  it('refuses, writing nothing, a set that is empty, not the pool, positioned in a sibling, or too large', () => {
    const { eventId, qualifyingIds, mainIds } = setupEvent();
    const { drawId } = operatorDraw(eventId);
    const [a, b] = qualifyingStructures(drawId);
    const position = (structureId: string, participantIds: any) =>
      tournamentEngine.automatedPositioning({ structureId, participantIds, drawId });

    let result: any = position(b.structureId, []);
    expect(result.error).toEqual(INVALID_VALUES);
    result = position(b.structureId, 'everyone');
    expect(result.error).toEqual(INVALID_VALUES);

    result = position(b.structureId, [qualifyingIds[0], mainIds[0], 'unknown']);
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(result.context.participantIds).toEqual([mainIds[0], 'unknown']);

    result = position(b.structureId, [qualifyingIds[0], qualifyingIds[0]]);
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(result.context.participantIds).toEqual([qualifyingIds[0]]);

    result = position(b.structureId, qualifyingIds.slice(0, 9));
    expect(result.error).toEqual(INSUFFICIENT_DRAW_POSITIONS);
    expect(result.context).toEqual(expect.objectContaining({ participantsCount: 9, drawPositionsCount: 8 }));

    result = position(a.structureId, qualifyingIds.slice(0, 4));
    expect(result.success).toEqual(true);
    result = position(b.structureId, qualifyingIds.slice(2, 8));
    expect(result.error).toEqual(PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE);
    expect(result.context.participantIds).toEqual(qualifyingIds.slice(2, 4));

    // already positioned in the structure itself: not a candidate
    result = position(a.structureId, qualifyingIds.slice(3, 6));
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(result.context.participantIds).toEqual([qualifyingIds[3]]);

    expect(positionedIn(drawId, b.structureId)).toEqual([]);
    expect(positionedIn(drawId, a.structureId).toSorted()).toEqual(qualifyingIds.slice(0, 4).sort());
  });

  it('seeds within the set given: the best-seeded of the chosen participants, within the seeding policy', () => {
    const { eventId, qualifyingIds } = setupEvent();
    // every qualifying entry carries a seeding value; 1 is the best
    const scaleItemsWithParticipantIds = qualifyingIds.map((participantId, index) => ({
      scaleItems: [{ scaleType: SEEDING, eventType: SINGLES, scaleName: SEEDING_SCALE, scaleValue: index + 1 }],
      participantId,
    }));
    expect(tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds }).success).toEqual(true);
    const { drawId } = operatorDraw(eventId);
    const [, b] = qualifyingStructures(drawId);
    const forB = qualifyingIds.slice(10, 18);

    const result: any = tournamentEngine.automatedPositioning({
      seedingScaleName: SEEDING_SCALE,
      structureId: b.structureId,
      participantIds: forB,
      seedsCount: 2,
      drawId,
    });
    expect(result.success).toEqual(true);
    const seeded = tournamentEngine
      .getStructureSeedAssignments({ drawId, structureId: b.structureId })
      .seedAssignments.filter((assignment: any) => assignment.participantId);
    expect(seeded.map((assignment: any) => assignment.participantId)).toEqual(forB.slice(0, 2));
    // the seeds are placed apart: each in its own section of the qualifying structure
    const seats = tournamentEngine.getPositionAssignments({ drawId, structureId: b.structureId }).positionAssignments;
    const seatOf = (participantId: string) =>
      seats.find((assignment: any) => assignment.participantId === participantId).drawPosition;
    expect(Math.ceil(seatOf(forB[0]) / 2)).not.toEqual(Math.ceil(seatOf(forB[1]) / 2));
  });

  it('without participantIds a sibling whose unplaced pool is larger than its positions is still refused', () => {
    const { eventId } = setupEvent();
    const { drawId } = operatorDraw(eventId);
    const [, b] = qualifyingStructures(drawId);
    const result: any = tournamentEngine.automatedPositioning({ structureId: b.structureId, drawId });
    expect(result.error).toEqual(INSUFFICIENT_DRAW_POSITIONS);
  });
});
