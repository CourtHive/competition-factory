import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import {
  addParallelDraw,
  completeStructure,
  drawOf,
  mainStructure,
  positionedIn,
  profile,
  qualifyingStructures,
  seatsOf,
  setupEvent,
  winnersOf,
} from './parallelQualifyingHarness';

// constants
import { QUALIFYING_CAPACITY_EXCEEDED } from '@Constants/errorConditionConstants';
import { FEED_IN, MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { QUALIFYING_PARTICIPANT } from '@Constants/positionActionConstants';

const targetOf = (drawId: string, roundNumber = 1) =>
  tournamentEngine
    .getAvailableQualifyingTargets({ drawId, structureId: mainStructure(drawId).structureId })
    .targets.find((target: any) => target.roundNumber === roundNumber);

const available = (drawId: string, roundNumber = 1): number => targetOf(drawId, roundNumber).availableQualifiersCount;

const attach = (drawId: string, qualifyingPositions: number, roundTarget = 1, drawSize = 16) =>
  tournamentEngine.addQualifyingStructure({
    targetStructureId: mainStructure(drawId).structureId,
    qualifyingPositions,
    roundTarget,
    drawSize,
    drawId,
  });

const isVacant = (seat: any) => !seat.participantId && !seat.bye && !seat.qualifier;
const vacantSeats = (drawId: string, structureId: string): number[] =>
  seatsOf(drawId, structureId)
    .filter(isVacant)
    .map((seat: any) => seat.drawPosition);

/** Withdraws the participants at `count` positions of MAIN that hold one; returns the positions vacated. */
function withdraw(drawId: string, count: number, among?: number[]): number[] {
  const main: string = mainStructure(drawId).structureId;
  const drawPositions: number[] = seatsOf(drawId, main)
    .filter((seat: any) => seat.participantId && (!among || among.includes(seat.drawPosition)))
    .slice(0, count)
    .map((seat: any) => seat.drawPosition);
  expect(drawPositions.length).toEqual(count);
  for (const drawPosition of drawPositions) {
    const result: any = tournamentEngine.withdrawParticipantAtDrawPosition({ drawId, structureId: main, drawPosition });
    expect(result.success).toEqual(true);
  }
  return drawPositions;
}

/**
 * A 32 MAIN holding 28 participants and 4 qualifier positions, fed by a positioned 16 qualifying structure sending 4;
 * `withdrawn` of MAIN's participants then withdraw. `spareIds` are in no entry.
 */
function scenario({ withdrawn = 8, automated = true } = {}) {
  const { eventId, spareIds } = setupEvent({ main: 28, qualifying: 16, spare: 32 });
  const { drawId } = addParallelDraw(eventId, { qualifyingProfiles: [profile(16, 4)], automated });
  const main: string = mainStructure(drawId).structureId;
  const first: string = qualifyingStructures(drawId)[0].structureId;
  const vacated = withdrawn ? withdraw(drawId, withdrawn) : [];
  return { eventId, drawId, main, first, vacated, spareIds };
}

/** Adds `participantIds` to the qualifying pool and positions the structure most recently attached. */
function positionAttached(eventId: string, drawId: string, known: string[], participantIds: string[]) {
  const entry = { participantIds, entryStage: QUALIFYING };
  let result: any = tournamentEngine.addEventEntries({ eventId, ...entry });
  expect(result.success).toEqual(true);
  result = tournamentEngine.addDrawEntries({ drawId, ...entry });
  expect(result.success).toEqual(true);
  const attached: string = qualifyingStructures(drawId).find(
    (structure: any) => !known.includes(structure.structureId),
  ).structureId;
  result = tournamentEngine.automatedPositioning({ drawId, structureId: attached });
  expect(result.success).toEqual(true);
  return attached;
}

describe('positions vacated in a placed MAIN are room for another qualifying structure', () => {
  it('counts the vacated positions of the round, and refuses one qualifier more before writing anything', () => {
    for (const qualifyingPositions of [4, 8]) {
      const { drawId, main, vacated } = scenario();
      expect(vacated.length).toEqual(8);
      expect(vacantSeats(drawId, main).toSorted()).toEqual(vacated.toSorted());
      const target = targetOf(drawId);
      expect(target.promisedQualifiers).toEqual(4);
      expect(target.qualifierPositionsCount).toEqual(4);
      expect(target.unfilledPositionsCount).toEqual(12);
      expect(target.availableQualifiersCount).toEqual(8);

      const before = JSON.stringify(drawOf(drawId));
      let result: any = attach(drawId, 9, 1, 32);
      expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
      expect(result.context).toEqual(expect.objectContaining({ availableQualifiersCount: 8, qualifiersCount: 9 }));
      expect(JSON.stringify(drawOf(drawId))).toEqual(before);

      result = attach(drawId, qualifyingPositions);
      expect(result.success).toEqual(true);
      expect(qualifyingStructures(drawId).length).toEqual(2);
      expect(available(drawId)).toEqual(8 - qualifyingPositions);
    }
  });

  it('the attached structure takes only participants not positioned in the first; qualifierProgression places both', () => {
    const { eventId, drawId, main, first, spareIds } = scenario();
    const inFirst = positionedIn(drawId, first);
    expect(inFirst.length).toEqual(16);
    let result: any = attach(drawId, 4);
    expect(result.success).toEqual(true);
    const freshIds = spareIds.slice(0, 16);
    const second = positionAttached(eventId, drawId, [first], freshIds);
    expect(positionedIn(drawId, second).toSorted()).toEqual(freshIds.toSorted());
    expect(positionedIn(drawId, first).toSorted()).toEqual(inFirst.toSorted());

    completeStructure(drawId, first);
    completeStructure(drawId, second);
    const winners = [...winnersOf(drawId, first, 2), ...winnersOf(drawId, second, 2)];
    expect(winners.length).toEqual(8);
    const vacantBefore = vacantSeats(drawId, main);
    expect(vacantBefore.length).toEqual(8);

    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.map((assigned: any) => assigned.participantId).sort()).toEqual(
      winners.toSorted(),
    );
    const seats = seatsOf(drawId, main);
    expect(winners.every((id) => seats.some((seat: any) => seat.participantId === id))).toEqual(true);
    // the 4 qualifier positions are filled first; the other 4 qualifiers take vacated positions, 4 of which remain
    expect(seats.filter((seat: any) => seat.qualifier && !seat.participantId).length).toEqual(0);
    const vacantAfter = vacantSeats(drawId, main);
    expect(vacantAfter.length).toEqual(4);
    expect(vacantAfter.every((drawPosition) => vacantBefore.includes(drawPosition))).toEqual(true);
    expect(new Set(positionedIn(drawId, main)).size).toEqual(28);
    expect(available(drawId)).toEqual(4);
  });

  it('a director places an owed qualifier at a vacated position with the QUALIFIER position action', () => {
    const { eventId, drawId, main, first, vacated, spareIds } = scenario();
    let result: any = attach(drawId, 4);
    expect(result.success).toEqual(true);
    const second = positionAttached(eventId, drawId, [first], spareIds.slice(0, 16));
    completeStructure(drawId, second);
    const winners = winnersOf(drawId, second, 2);
    expect(winners.length).toEqual(4);

    for (const [index, drawPosition] of vacated.slice(0, 4).entries()) {
      const action = tournamentEngine
        .positionActions({ drawId, structureId: main, drawPosition })
        .validActions.find(({ type }: any) => type === QUALIFYING_PARTICIPANT);
      expect(action.qualifyingParticipantIds.toSorted()).toEqual(winners.slice(index).toSorted());
      result = tournamentEngine[action.method]({ ...action.payload, qualifyingParticipantId: winners[index] });
      expect(result.success).toEqual(true);
    }
    const seats = seatsOf(drawId, main);
    expect(vacated.slice(0, 4).map((dp) => seats.find((seat: any) => seat.drawPosition === dp).participantId)).toEqual(
      winners,
    );
    // the first structure's qualifier positions are still open, and still its own
    expect(seats.filter((seat: any) => seat.qualifier && !seat.participantId).length).toEqual(4);
    expect(available(drawId)).toEqual(4);

    completeStructure(drawId, first);
    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.map((assigned: any) => assigned.participantId).sort()).toEqual(
      winnersOf(drawId, first, 2).toSorted(),
    );
    expect(vacantSeats(drawId, main).length).toEqual(4);
  });

  it('with no vacated position and every qualifier position fed, the round is closed', () => {
    const { drawId } = scenario({ withdrawn: 0 });
    expect(targetOf(drawId).unfilledPositionsCount).toEqual(4);
    expect(available(drawId)).toEqual(0);
    const before = JSON.stringify(drawOf(drawId));
    const result: any = attach(drawId, 1, 1, 2);
    expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
    expect(JSON.stringify(drawOf(drawId))).toEqual(before);
  });

  it('with nobody placed in MAIN, the positions entering the round remain the limit', () => {
    const { drawId, main } = scenario({ withdrawn: 0, automated: false });
    expect(positionedIn(drawId, main)).toEqual([]);
    const target = targetOf(drawId);
    expect(target.structuralCapacity).toEqual(28);
    expect(target.availableQualifiersCount).toEqual(28);
    let result: any = attach(drawId, 16, 1, 32);
    expect(result.success).toEqual(true);
    expect(available(drawId)).toEqual(12);
    result = attach(drawId, 13, 1, 32);
    expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
  });

  it('a later round: the vacated positions entering it are room for a second qualifying structure', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: FEED_IN, drawSize: 12 }],
      participantsProfile: { participantsCount: 24 },
      setState: true,
    });
    const main: string = mainStructure(drawId).structureId;
    expect(drawOf(drawId).structures.filter(({ stage }: any) => stage === MAIN).length).toEqual(1);
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { structureIds: [main] } });
    const positionsOf = (roundNumber: number): number[] =>
      matchUps.filter((matchUp: any) => matchUp.roundNumber === roundNumber).flatMap((m: any) => m.drawPositions);
    const fed = positionsOf(2).filter((drawPosition) => drawPosition && !positionsOf(1).includes(drawPosition));
    expect(fed.length).toEqual(4);

    // one qualifier is promised to round 2; every position entering it is held, so the round is closed
    let result: any = attach(drawId, 1, 2, 2);
    expect(result.success).toEqual(true);
    expect(targetOf(drawId, 2).promisedQualifiers).toEqual(1);
    expect(available(drawId, 2)).toEqual(0);

    // 3 withdraw from positions entering round 2: one is owed to the first structure, two are room
    const vacated = withdraw(drawId, 3, fed);
    expect(targetOf(drawId, 2).unfilledPositionsCount).toEqual(3);
    expect(available(drawId, 2)).toEqual(2);
    // round 1 is not fed and is unchanged
    expect(available(drawId, 1)).toEqual(targetOf(drawId, 1).structuralCapacity);

    result = attach(drawId, 3, 2, 8);
    expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
    result = attach(drawId, 2, 2, 4);
    expect(result.success).toEqual(true);
    expect(available(drawId, 2)).toEqual(0);
    expect(qualifyingStructures(drawId).length).toEqual(2);

    // the qualifiers of both take the positions vacated in round 2, and no position of round 1
    const eventId: string = tournamentEngine.getEvent({ drawId }).event.eventId;
    const [a, b] = qualifyingStructures(drawId).map((structure: any) => structure.structureId as string);
    const used = new Set(drawOf(drawId).entries.map((entry: any) => entry.participantId));
    const freshIds: string[] = tournamentEngine
      .getParticipants()
      .participants.map((participant: any) => participant.participantId)
      .filter((participantId: string) => !used.has(participantId))
      .slice(0, 6);
    expect(freshIds.length).toEqual(6);
    const entry = { participantIds: freshIds, entryStage: QUALIFYING };
    result = tournamentEngine.addEventEntries({ eventId, ...entry });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addDrawEntries({ drawId, ...entry });
    expect(result.success).toEqual(true);
    for (const [structureId, participantIds] of [
      [a, freshIds.slice(0, 2)],
      [b, freshIds.slice(2)],
    ] as [string, string[]][]) {
      result = tournamentEngine.automatedPositioning({ drawId, structureId, participantIds });
      expect(result).toEqual(expect.objectContaining({ success: true }));
      completeStructure(drawId, structureId);
    }
    const winners = [...winnersOf(drawId, a, 1), ...winnersOf(drawId, b, 1)];
    expect(winners.length).toEqual(3);
    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 2 });
    expect(result.success).toEqual(true);
    const placed = seatsOf(drawId, main).filter((seat: any) => winners.includes(seat.participantId));
    expect(placed.map((seat: any) => seat.drawPosition).sort()).toEqual(vacated.toSorted());
  });

  it('what a structure has yet to send is held for it; what it has sent is no longer vacated', () => {
    const { eventId, drawId, main, first, spareIds } = scenario();
    expect(available(drawId)).toEqual(8);
    let result: any = attach(drawId, 4);
    expect(result.success).toEqual(true);
    expect(available(drawId)).toEqual(4);
    const second = positionAttached(eventId, drawId, [first], spareIds.slice(0, 16));

    // the second structure sends its 4: 4 fewer open positions, 4 fewer owed
    completeStructure(drawId, second);
    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.length).toEqual(4);
    expect(targetOf(drawId).unfilledPositionsCount).toEqual(8);
    expect(available(drawId)).toEqual(4);

    // a third takes the rest, and the round is closed
    result = attach(drawId, 5);
    expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
    result = attach(drawId, 4);
    expect(result.success).toEqual(true);
    expect(available(drawId)).toEqual(0);
    result = attach(drawId, 1, 1, 2);
    expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);

    // one more withdrawal reopens it by one
    withdraw(drawId, 1);
    expect(available(drawId)).toEqual(1);
    // the second structure's qualifiers took qualifier positions: every position vacated is still open
    expect(seatsOf(drawId, main).filter(isVacant).length).toEqual(9);
  });

  it('removing the attached structure gives its share back', () => {
    const { eventId, drawId, first, spareIds } = scenario();
    let result: any = attach(drawId, 8);
    expect(result.success).toEqual(true);
    expect(available(drawId)).toEqual(0);
    const second = positionAttached(eventId, drawId, [first], spareIds.slice(0, 16));

    result = tournamentEngine.removeStructure({ drawId, structureId: second });
    expect(result.success).toEqual(true);
    expect(qualifyingStructures(drawId).map((structure: any) => structure.structureId)).toEqual([first]);
    expect(available(drawId)).toEqual(8);
    result = attach(drawId, 8);
    expect(result.success).toEqual(true);
    expect(available(drawId)).toEqual(0);
  });
});
