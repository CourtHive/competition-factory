import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getParticipantId } from '@Functions/global/extractors';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import {
  PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE,
  QUALIFYING_CAPACITY_EXCEEDED,
} from '@Constants/errorConditionConstants';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';

// the participants positioned in a structure
const positioned = (structure) =>
  [structure, ...(structuresOf(structure) ?? [])]
    .flatMap((s) => positionAssignmentsOf(s) ?? [])
    .map(({ participantId }) => participantId)
    .filter(Boolean);

const qualifyingStructures = (drawDefinition) => drawDefinition.structures.filter(({ stage }) => stage === QUALIFYING);

describe('a qualifying structure attached to a MAIN round already fed', () => {
  const winnersOf = (drawId: string, structureId: string, roundNumber: number) =>
    tournamentEngine
      .allTournamentMatchUps({
        matchUpFilters: { drawIds: [drawId], structureIds: [structureId], roundNumbers: [roundNumber] },
      })
      .matchUps.filter((m) => m.winningSide)
      .map((m) => m.sides.find((s) => s.sideNumber === m.winningSide).participantId);

  function completeStructure(drawId: string, structureId: string) {
    const outcome = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
    for (let pass = 0; pass < 4; pass++) {
      const { matchUps } = tournamentEngine.allTournamentMatchUps({
        matchUpFilters: { drawIds: [drawId], structureIds: [structureId] },
      });
      for (const m of matchUps) {
        if (m.winningSide || !m.sides?.every((side) => side.participantId)) continue;
        const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: m.matchUpId, outcome });
        expect(result.success).toEqual(true);
      }
    }
  }

  it("is refused when the round's qualifying structures already fill MAIN's qualifier positions", () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 100 },
      drawProfiles: [
        {
          drawSize: 32,
          qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] }],
        },
      ],
      setState: true,
    });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const main = drawDefinition.structures.find((s) => s.stage === MAIN);

    const targets: any = tournamentEngine.getAvailableQualifyingTargets({ drawId, structureId: main.structureId });
    const roundOne = targets.targets.find(({ roundNumber }) => roundNumber === 1);
    expect(roundOne.availableQualifiersCount).toEqual(0);

    const added: any = tournamentEngine.addQualifyingStructure({
      targetStructureId: main.structureId,
      qualifyingPositions: 4,
      roundTarget: 1,
      drawSize: 16,
      drawId,
    });
    expect(added.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
    expect(added.context).toEqual(
      expect.objectContaining({ roundNumber: 1, qualifierPositionsCount: 4, promisedQualifiers: 4 }),
    );
    expect(qualifyingStructures(tournamentEngine.getEvent({ drawId }).drawDefinition).length).toEqual(1);
  });

  it('takes its share of the qualifier positions: distinct names, disjoint participants, every winner progresses', () => {
    const {
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 100 },
      drawProfiles: [{ drawSize: 32, participantsCount: 24, qualifyingPlaceholder: true, qualifiersCount: 8 }],
      setState: true,
    });
    let drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
    const main = drawDefinition.structures.find((s) => s.stage === MAIN);
    const used = new Set(tournamentEngine.getEvent({ eventId }).event.entries.map(getParticipantId));
    const pool = tournamentEngine
      .getParticipants()
      .participants.map(getParticipantId)
      .filter((id) => !used.has(id));
    const addQualifyingEntries = (participantIds: string[]) => {
      let result: any = tournamentEngine.addEventEntries({ eventId, participantIds, entryStage: QUALIFYING });
      expect(result.success).toEqual(true);
      result = tournamentEngine.addDrawEntries({ drawId, participantIds, entryStage: QUALIFYING });
      expect(result.success).toEqual(true);
    };
    const attach = (qualifyingPositions: number) =>
      tournamentEngine.addQualifyingStructure({
        targetStructureId: main.structureId,
        qualifyingPositions,
        roundTarget: 1,
        drawSize: 16,
        drawId,
      });
    const availableInRoundOne = () =>
      tournamentEngine
        .getAvailableQualifyingTargets({ drawId, structureId: main.structureId })
        .targets.find(({ roundNumber }) => roundNumber === 1).availableQualifiersCount;

    let result: any = attach(4);
    expect(result.success).toEqual(true);
    const firstIds = pool.slice(0, 16);
    addQualifyingEntries(firstIds);
    let [first] = qualifyingStructures(tournamentEngine.getEvent({ drawId }).drawDefinition).filter(
      (s) => s.matchUps?.length,
    );
    result = tournamentEngine.automatedPositioning({ drawId, structureId: first.structureId });
    expect(result.success).toEqual(true);

    // what getAvailableQualifyingTargets offers is what addQualifyingStructure accepts
    expect(availableInRoundOne()).toEqual(4);
    result = attach(8);
    expect(result.error).toEqual(QUALIFYING_CAPACITY_EXCEEDED);
    result = attach(4);
    expect(result.success).toEqual(true);
    expect(availableInRoundOne()).toEqual(0);

    const freshIds = pool.slice(16, 32);
    addQualifyingEntries(freshIds);
    drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
    const real = qualifyingStructures(drawDefinition).filter((s) => s.matchUps?.length);
    expect(real.length).toEqual(2);
    [first] = real;
    const second = real[1];
    expect(first.structureName).not.toEqual(second.structureName);

    // a participant placed in one is not placed in the other
    result = tournamentEngine.assignDrawPosition({
      structureId: second.structureId,
      participantId: firstIds[0],
      drawPosition: 1,
      drawId,
    });
    expect(result.error).toEqual(PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE);

    result = tournamentEngine.automatedPositioning({ drawId, structureId: second.structureId });
    expect(result.success).toEqual(true);
    drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
    const [a, b] = [first, second].map(({ structureId }) =>
      positioned(drawDefinition.structures.find((s) => s.structureId === structureId)),
    );
    expect(a.toSorted()).toEqual(firstIds.toSorted());
    expect(b.toSorted()).toEqual(freshIds.toSorted());

    completeStructure(drawId, first.structureId);
    completeStructure(drawId, second.structureId);
    const winners = [...winnersOf(drawId, first.structureId, 2), ...winnersOf(drawId, second.structureId, 2)];
    expect(winners.length).toEqual(8);

    const randomList = tournamentEngine.getRandomQualifierList({
      drawDefinition: tournamentEngine.getEvent({ drawId }).drawDefinition,
    });
    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1, randomList });
    expect(result.success).toEqual(true);
    const mainIds = positioned(
      tournamentEngine.getEvent({ drawId }).drawDefinition.structures.find((s) => s.stage === MAIN),
    );
    expect(winners.filter((id) => mainIds.includes(id)).length).toEqual(8);
  });
});
