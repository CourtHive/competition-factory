import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import {
  addParallelDraw,
  completeStructure,
  mainStructure,
  positionedIn,
  profile,
  qualifyingStructures,
  setupEvent,
  winnersOf,
} from './parallelQualifyingHarness';

// constants
import { NO_DRAW_POSITIONS_AVAILABLE_FOR_QUALIFIERS } from '@Constants/errorConditionConstants';
import { QUALIFYING_PARTICIPANT } from '@Constants/positionActionConstants';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';

/** The qualifiers offered for a qualifier position of MAIN. */
function offeredQualifiers(drawId: string): string[] {
  const main = mainStructure(drawId);
  const seat = tournamentEngine
    .getPositionAssignments({ drawId, structureId: main.structureId })
    .positionAssignments.find((assignment: any) => assignment.qualifier);
  if (!seat) return [];
  const { validActions } = tournamentEngine.positionActions({
    structureId: main.structureId,
    drawPosition: seat.drawPosition,
    drawId,
  });
  return validActions.find((action: any) => action.type === QUALIFYING_PARTICIPANT)?.qualifyingParticipantIds ?? [];
}

describe('the qualifiers of a MAIN round fed by parallel qualifying structures', () => {
  it("are every structure's winners: offered once each, placed once each, as each structure completes", () => {
    const { eventId } = setupEvent();
    // 16 -> 4 qualifies the winners of round 2; 8 -> 4 the winners of round 1
    const { drawId } = addParallelDraw(eventId);
    const [a, b] = qualifyingStructures(drawId).map((structure: any) => structure.structureId as string);
    const main = mainStructure(drawId).structureId;
    const progress = () => tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(offeredQualifiers(drawId)).toEqual([]);

    completeStructure(drawId, a);
    const winnersOfA = winnersOf(drawId, a, 2);
    expect(winnersOfA.length).toEqual(4);
    expect(offeredQualifiers(drawId).toSorted()).toEqual(winnersOfA.toSorted());

    let result: any = progress();
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.map((assigned: any) => assigned.participantId).sort()).toEqual(
      winnersOfA.toSorted(),
    );
    // placed, they are no longer offered
    expect(offeredQualifiers(drawId)).toEqual([]);

    completeStructure(drawId, b);
    const winnersOfB = winnersOf(drawId, b, 1);
    expect(winnersOfB.length).toEqual(4);
    expect(winnersOfB.filter((id) => winnersOfA.includes(id))).toEqual([]);
    expect(offeredQualifiers(drawId).toSorted()).toEqual(winnersOfB.toSorted());

    result = progress();
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.map((assigned: any) => assigned.participantId).sort()).toEqual(
      winnersOfB.toSorted(),
    );

    // no qualifier position is left, and nobody is placed twice
    result = progress();
    expect(result.error).toEqual(NO_DRAW_POSITIONS_AVAILABLE_FOR_QUALIFIERS);
    const inMain = positionedIn(drawId, main);
    expect(inMain.length).toEqual(32);
    expect(new Set(inMain).size).toEqual(32);
    expect([...winnersOfA, ...winnersOfB].every((id) => inMain.includes(id))).toEqual(true);
    expect(
      tournamentEngine
        .getPositionAssignments({ drawId, structureId: main })
        .positionAssignments.filter((assignment: any) => assignment.qualifier && !assignment.participantId),
    ).toEqual([]);
  });

  it('with both structures complete, one progression places every winner', () => {
    const { eventId } = setupEvent({ main: 24, qualifying: 32 });
    const { drawId } = addParallelDraw(eventId, { qualifyingProfiles: [profile(16, 4), profile(16, 4)] });
    const [a, b] = qualifyingStructures(drawId).map((structure: any) => structure.structureId as string);
    completeStructure(drawId, a);
    completeStructure(drawId, b);
    const winners = [...winnersOf(drawId, a, 2), ...winnersOf(drawId, b, 2)];
    expect(new Set(winners).size).toEqual(8);
    expect(offeredQualifiers(drawId).toSorted()).toEqual(winners.toSorted());

    const result: any = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.length).toEqual(8);
    const inMain = positionedIn(drawId, mainStructure(drawId).structureId);
    expect(new Set(inMain).size).toEqual(32);
    expect(winners.every((id) => inMain.includes(id))).toEqual(true);
  });
});

describe('fitting a draw composed with parallel qualifying structures', () => {
  it('getDrawFit reports each structure; getDrawFitProposals proposes no Qualify re-composition of them', () => {
    const { eventId } = setupEvent({ main: 40, qualifying: 24 });
    const qualifyingProfiles = [profile(16, 4), profile(8, 4)];
    const fit: any = tournamentEngine.getDrawFit({ eventId, drawSize: 32, qualifyingProfiles });
    expect(fit.structures.map(({ stage, positions, status }: any) => [stage, positions, status])).toEqual([
      [QUALIFYING, 16, 'FITS'],
      [QUALIFYING, 8, 'FITS'],
      [MAIN, 32, 'OVER'],
    ]);

    // the Qualify proposal re-sizes ONE qualifying structure; how it would re-size or re-fill several is not defined
    const { proposals }: any = tournamentEngine.getDrawFitProposals({ eventId, drawSize: 32, qualifyingProfiles });
    expect(proposals.map(({ kind }: any) => kind)).toEqual(['Cut', 'Grow', 'Feed-in']);
  });
});
