import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import {
  addParallelDraw,
  completeStructure,
  mainStructure,
  openSeat,
  partlyPositioned,
  positionedIn,
  qualifyingStructures,
  seatOf,
  seatsOf,
  setupEvent,
  winnersOf,
} from './parallelQualifyingHarness';

// constants
import { PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE } from '@Constants/errorConditionConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { ALTERNATE } from '@Constants/entryStatusConstants';
import { ALTERNATE_PARTICIPANT, ASSIGN_PARTICIPANT, SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';

const actionAt = (drawId: string, structureId: string, drawPosition: number, type: string) =>
  tournamentEngine
    .positionActions({ drawId, structureId, drawPosition })
    .validActions.find((action: any) => action.type === type);

describe('position actions in a parallel qualifying structure', () => {
  it('offer and place alternates not positioned in a sibling structure', () => {
    const { eventId, qualifyingIds, spareIds } = setupEvent({ qualifying: 22, spare: 3 });
    const { drawId, a, b, inA, inB, unplaced } = partlyPositioned(eventId, qualifyingIds);
    const entry = { participantIds: spareIds, entryStage: QUALIFYING, entryStatus: ALTERNATE };
    let result: any = tournamentEngine.addEventEntries({ eventId, ...entry });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addDrawEntries({ drawId, ...entry });
    expect(result.success).toEqual(true);

    const alternatesOffered = (structureId: string, drawPosition = openSeat(drawId, structureId)): string[] =>
      actionAt(drawId, structureId, drawPosition, ALTERNATE_PARTICIPANT)?.availableAlternatesParticipantIds ?? [];
    const assignable = (structureId: string): string[] =>
      actionAt(drawId, structureId, openSeat(drawId, structureId), ASSIGN_PARTICIPANT)?.availableParticipantIds ?? [];

    // an open position of either structure: the unplaced pool to assign, the alternates as alternates
    for (const structureId of [a, b]) {
      expect(assignable(structureId).toSorted()).toEqual(unplaced.toSorted());
      expect(alternatesOffered(structureId).toSorted()).toEqual(spareIds.toSorted());
    }
    // a position held in one structure is offered nobody positioned in either
    const everyonePositioned = [...inA, ...inB];
    const heldInB = seatOf(drawId, b, inB[0]);
    expect(alternatesOffered(b, heldInB).filter((id) => everyonePositioned.includes(id))).toEqual([]);

    // an alternate placed in one structure is no longer offered in the other
    result = tournamentEngine.alternateDrawPositionAssignment({
      alternateParticipantId: spareIds[0],
      drawPosition: openSeat(drawId, a),
      structureId: a,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, a).toSorted()).toEqual([...inA, spareIds[0]].sort());
    expect(alternatesOffered(b).toSorted()).toEqual(spareIds.slice(1).toSorted());
    expect(assignable(b).toSorted()).toEqual(unplaced.toSorted());

    // and is refused there, as is anyone else positioned in the sibling: nothing is written
    const seatsOfB = JSON.stringify(seatsOf(drawId, b));
    for (const alternateParticipantId of [spareIds[0], inA[0]]) {
      result = tournamentEngine.alternateDrawPositionAssignment({
        drawPosition: openSeat(drawId, b),
        alternateParticipantId,
        structureId: b,
        drawId,
      });
      expect(result.error).toEqual(PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE);
    }
    expect(JSON.stringify(seatsOf(drawId, b))).toEqual(seatsOfB);
    expect(positionedIn(drawId, a).toSorted()).toEqual([...inA, spareIds[0]].sort());
  });

  it('offer swaps within the structure only: a swap is two positions of one structure', () => {
    const { eventId, qualifyingIds } = setupEvent({ qualifying: 22 });
    const { drawId, a, b, inA, inB } = partlyPositioned(eventId, qualifyingIds);
    const seatsOfA = JSON.stringify(seatsOf(drawId, a));
    const from = seatOf(drawId, b, inB[0]);

    const swap = actionAt(drawId, b, from, SWAP_PARTICIPANTS);
    expect(swap.payload).toEqual({ drawId, structureId: b, drawPositions: [from] });
    const partners: string[] = swap.availableAssignments.map((assignment: any) => assignment.participantId);
    expect(partners.filter(Boolean).toSorted()).toEqual(inB.slice(1).toSorted());
    expect(partners.filter((id) => inA.includes(id))).toEqual([]);

    const to = seatOf(drawId, b, inB[1]);
    const result: any = tournamentEngine.swapDrawPositionAssignments({
      drawPositions: [from, to],
      structureId: b,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(seatOf(drawId, b, inB[0])).toEqual(to);
    expect(seatOf(drawId, b, inB[1])).toEqual(from);
    expect(positionedIn(drawId, b).toSorted()).toEqual(inB.toSorted());
    expect(JSON.stringify(seatsOf(drawId, a))).toEqual(seatsOfA);
  });

  it("qualifiers from different structures swap positions in MAIN like any two of MAIN's participants", () => {
    const { eventId } = setupEvent();
    const { drawId } = addParallelDraw(eventId);
    const [a, b] = qualifyingStructures(drawId).map((structure: any) => structure.structureId as string);
    const main: string = mainStructure(drawId).structureId;
    completeStructure(drawId, a);
    completeStructure(drawId, b);
    let result: any = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    const [fromA] = winnersOf(drawId, a, 2);
    const [fromB] = winnersOf(drawId, b, 1);
    const [seatA, seatB] = [seatOf(drawId, main, fromA), seatOf(drawId, main, fromB)];

    const swap = actionAt(drawId, main, seatA, SWAP_PARTICIPANTS);
    expect(swap.availableAssignments.map((assignment: any) => assignment.drawPosition)).toContain(seatB);
    result = tournamentEngine.swapDrawPositionAssignments({
      drawPositions: [seatA, seatB],
      structureId: main,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(seatOf(drawId, main, fromA)).toEqual(seatB);
    expect(seatOf(drawId, main, fromB)).toEqual(seatA);
    expect(new Set(positionedIn(drawId, main)).size).toEqual(32);
  });
});
