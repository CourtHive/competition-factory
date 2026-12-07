import { positionUnseededParticipants } from '@Mutate/matchUps/drawPositions/positionUnseededParticipants';
import { positionQualifiers } from '@Mutate/matchUps/drawPositions/positionQualifiers';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { AD_HOC, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';

// a stored record edited the way an import or an earlier write could leave it
const editRecord = (edit: (tournamentRecord: any) => void) => {
  const { tournamentRecord } = tournamentEngine.getTournament();
  edit(tournamentRecord);
  tournamentEngine.setState(tournamentRecord);
};

const drawOf = (tournamentRecord: any, drawId: string) =>
  tournamentRecord.events.flatMap(({ drawDefinitions }) => drawDefinitions).find((draw) => draw.drawId === drawId);

describe('adHocPositionSwap', () => {
  it('swaps two participants of a round without a matchUpId', () => {
    const eventProfiles = [{ drawProfiles: [{ drawSize: 4, drawType: AD_HOC, automated: true, roundsCount: 1 }] }];
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ eventProfiles, setState: true });
    const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
    const [first, second] = tournamentEngine.allTournamentMatchUps().matchUps;
    const participantIds = [first.sides[0].participantId, second.sides[0].participantId];

    const result: any = tournamentEngine.adHocPositionSwap({ participantIds, roundNumber: 1, structureId, drawId });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);

    const after = tournamentEngine.allTournamentMatchUps().matchUps;
    const sideOne = (matchUpId: string) =>
      after.find((matchUp) => matchUp.matchUpId === matchUpId).sides[0].participantId;
    expect(sideOne(first.matchUpId)).toEqual(participantIds[1]);
    expect(sideOne(second.matchUpId)).toEqual(participantIds[0]);
  });
});

describe('swapDrawPositionAssignments with missing positionAssignments', () => {
  it('treats a missing elimination assignments array as empty', () => {
    const swapEmptySeats = (assignments: 'missing' | 'empty') => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4, automated: false }],
        setState: true,
      });
      let structureId = '';
      editRecord((record) => {
        const [structure] = drawOf(record, drawId).structures;
        structureId = structure.structureId;
        if (assignments === 'missing') delete structure.positionAssignments;
        else structure.positionAssignments = [];
      });
      return tournamentEngine.swapDrawPositionAssignments({ drawPositions: [1, 2], structureId, drawId });
    };

    const empty: any = swapEmptySeats('empty');
    const missing: any = swapEmptySeats('missing');
    expect(empty.success).toEqual(true);
    expect(missing.error).toBeUndefined();
    expect(missing.success).toEqual(true);
  });

  it('swaps in a populated round robin group when another group has no assignments array', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN }],
      setState: true,
    });
    let structureId = '';
    let drawPositions: number[] = [];
    let participantIds: string[] = [];
    editRecord((record) => {
      const [container] = drawOf(record, drawId).structures;
      structureId = container.structureId;
      const [populated, unrelated] = container.structures;
      delete unrelated.positionAssignments;
      const seats = populated.positionAssignments.filter(({ participantId }) => participantId).slice(0, 2);
      drawPositions = seats.map(({ drawPosition }) => drawPosition);
      participantIds = seats.map(({ participantId }) => participantId);
    });

    const result: any = tournamentEngine.swapDrawPositionAssignments({ drawPositions, structureId, drawId });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const assignments = drawDefinition.structures[0].structures[0].positionAssignments;
    const occupant = (drawPosition: number) =>
      assignments.find((assignment) => assignment.drawPosition === drawPosition).participantId;
    expect(drawPositions.map(occupant)).toEqual(participantIds.slice().reverse());
  });
});

describe('placement helpers with an unknown structureId', () => {
  const drawDefinition = () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    return tournamentEngine.getEvent({ drawId }).drawDefinition;
  };

  it('positionQualifiers returns STRUCTURE_NOT_FOUND', () => {
    let result: any = positionQualifiers({ drawDefinition: drawDefinition(), structureId: 'unknown' });
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
  });

  it('positionUnseededParticipants returns STRUCTURE_NOT_FOUND', () => {
    let result: any = positionUnseededParticipants({ drawDefinition: drawDefinition(), structureId: 'unknown' });
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
  });
});
