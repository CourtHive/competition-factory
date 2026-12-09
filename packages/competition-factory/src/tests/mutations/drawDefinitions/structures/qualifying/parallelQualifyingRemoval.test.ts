import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import {
  addParallelDraw,
  completeStructure,
  drawOf,
  mainStructure,
  offered,
  positionedIn,
  profile,
  qualifyingStructures,
  seatsOf,
  setupEvent,
  winnersOf,
} from './parallelQualifyingHarness';

// constants
import { QUALIFYING_CAPACITY_EXCEEDED, SCORES_PRESENT } from '@Constants/errorConditionConstants';
import { DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';

const qualifyingEntryStatuses = (drawId: string) =>
  drawOf(drawId)
    .entries.filter((entry: any) => entry.entryStage === QUALIFYING)
    .map((entry: any) => entry.entryStatus);

const roundOne = (drawId: string) =>
  tournamentEngine
    .getAvailableQualifyingTargets({ drawId, structureId: mainStructure(drawId).structureId })
    .targets.find(({ roundNumber }: any) => roundNumber === 1);

const attach = (drawId: string, qualifyingPositions: number, drawSize = 16) =>
  tournamentEngine.addQualifyingStructure({
    targetStructureId: mainStructure(drawId).structureId,
    qualifyingPositions,
    roundTarget: 1,
    drawSize,
    drawId,
  });

/** A draw with the qualifying profiles given, its ids, and what removing its first qualifying structure leaves. */
function scenario(qualifyingProfiles: any[], { played = false } = {}) {
  const qualifying = qualifyingProfiles.reduce((sum, { structureProfiles: [{ drawSize }] }) => sum + drawSize, 0);
  const { eventId } = setupEvent({ main: 32 - qualifyingProfiles.length * 4, qualifying });
  const { drawId } = addParallelDraw(eventId, { qualifyingProfiles });
  const [a, b] = qualifyingStructures(drawId).map((structure: any) => structure.structureId as string);
  const main: string = mainStructure(drawId).structureId;
  const wasInA = positionedIn(drawId, a);
  let qualified: string[] = [];
  if (played) {
    completeStructure(drawId, a);
    qualified = winnersOf(drawId, a, 2);
    const result: any = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
  }
  return { eventId, drawId, a, b, main, wasInA, qualified };
}

describe('removing a qualifying structure', () => {
  it('alone into its round: the structure and its link go; its entries and the qualifier positions of MAIN stay', () => {
    const { drawId, a, main } = scenario([profile(16, 4)]);
    const seatsOfMain = JSON.stringify(seatsOf(drawId, main));
    const result: any = tournamentEngine.removeStructure({ drawId, structureId: a });
    expect(result.success).toEqual(true);
    expect(result.removedStructureIds).toEqual([a]);
    expect(qualifyingStructures(drawId)).toEqual([]);
    expect(drawOf(drawId).links).toEqual([]);
    expect(qualifyingEntryStatuses(drawId)).toEqual(new Array(16).fill(DIRECT_ACCEPTANCE));
    expect(JSON.stringify(seatsOf(drawId, main))).toEqual(seatsOfMain);
    expect(seatsOf(drawId, main).filter((seat: any) => seat.qualifier).length).toEqual(4);
  });

  it('one of two parallel structures: its participants return to the shared pool, the other is untouched', () => {
    const { drawId, a, b, main, wasInA } = scenario([profile(16, 4), profile(8, 4)]);
    const [seatsOfMain, seatsOfB] = [main, b].map((structureId) => JSON.stringify(seatsOf(drawId, structureId)));
    const wasInB = positionedIn(drawId, b);

    let result: any = tournamentEngine.removeStructure({ drawId, structureId: a });
    expect(result.success).toEqual(true);
    expect(result.removedStructureIds).toEqual([a]);
    expect(qualifyingStructures(drawId).map((structure: any) => structure.structureId)).toEqual([b]);
    expect(drawOf(drawId).links.length).toEqual(1);
    expect(drawOf(drawId).links[0].source.structureId).toEqual(b);
    expect(JSON.stringify(seatsOf(drawId, b))).toEqual(seatsOfB);
    expect(JSON.stringify(seatsOf(drawId, main))).toEqual(seatsOfMain);
    expect(seatsOf(drawId, main).filter((seat: any) => seat.qualifier).length).toEqual(8);

    // every entry stays in the draw: those the removed structure held are unplaced, candidates of the other
    expect(qualifyingEntryStatuses(drawId)).toEqual(new Array(24).fill(DIRECT_ACCEPTANCE));
    const { drawPosition, participantId: vacatedId } = seatsOf(drawId, b)[0];
    result = tournamentEngine.removeDrawPositionAssignment({ drawId, structureId: b, drawPosition });
    expect(result.success).toEqual(true);
    expect(offered(drawId, b)).toEqual([...wasInA, vacatedId].sort());

    // the round has the removed structure's 4 qualifier positions to give: another structure takes them, and the pool
    expect(roundOne(drawId).availableQualifiersCount).toEqual(4);
    result = attach(drawId, 8);
    expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
    result = attach(drawId, 4);
    expect(result.success).toEqual(true);
    const added = qualifyingStructures(drawId).find((structure: any) => structure.structureId !== b).structureId;
    result = tournamentEngine.automatedPositioning({ drawId, structureId: added, participantIds: wasInA });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, added).toSorted()).toEqual(wasInA.toSorted());
    expect(positionedIn(drawId, b).toSorted()).toEqual(wasInB.filter((id) => id !== vacatedId).sort());
  });

  it('whose qualifiers are placed in MAIN: they stay, as with one qualifying structure, and the round stays closed', () => {
    for (const profiles of [[profile(16, 4)], [profile(16, 4), profile(8, 4)]]) {
      const { eventId, drawId, a, b, main, qualified } = scenario(profiles, { played: true });
      expect(qualified.length).toEqual(4);
      const seatsOfMain = JSON.stringify(seatsOf(drawId, main));
      const seatsOfB = b && JSON.stringify(seatsOf(drawId, b));

      let result: any = tournamentEngine.removeStructure({ drawId, structureId: a });
      expect(result.error).toEqual(SCORES_PRESENT);
      result = tournamentEngine.removeStructure({ drawId, structureId: a, force: true });
      expect(result.success).toEqual(true);

      // the qualifiers already placed keep their positions in MAIN
      expect(JSON.stringify(seatsOf(drawId, main))).toEqual(seatsOfMain);
      expect(qualified.every((id) => positionedIn(drawId, main).includes(id))).toEqual(true);
      if (!b) continue;

      expect(JSON.stringify(seatsOf(drawId, b))).toEqual(seatsOfB);
      // 8 qualifier positions: 4 hold the removed structure's qualifiers, the other structure produces the rest
      expect(roundOne(drawId).availableQualifiersCount).toEqual(0);
      result = attach(drawId, 4);
      expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);

      completeStructure(drawId, b);
      result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
      expect(result.success).toEqual(true);
      expect(result.assignedParticipants.map((assigned: any) => assigned.participantId).sort()).toEqual(
        winnersOf(drawId, b, 1).toSorted(),
      );
      expect(new Set(positionedIn(drawId, main)).size).toEqual(32);
    }
  });
});
