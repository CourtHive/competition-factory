import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ASSIGN_PARTICIPANT, MODIFY_PAIR_ASSIGNMENT, QUALIFYING_PARTICIPANT } from '@Constants/positionActionConstants';
import { DIRECT_ACCEPTANCE, UNPAIRED } from '@Constants/entryStatusConstants';
import { MAIN, QUALIFYING, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { DOUBLES } from '@Constants/eventConstants';

/**
 * Position actions read from records that were imported or edited outside the factory. Each case below stores a
 * record that is malformed in one way and checks that the offer stays within what the writer accepts.
 */

const findAction = (result: any, type: string) => result.validActions?.find((action: any) => action.type === type);

function qualifyingDraw(structureProfile: any) {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, qualifyingProfiles: [{ structureProfiles: [structureProfile] }] }],
    completeAllMatchUps: true,
  });
  const drawDefinition: any = tournamentRecord.events?.[0].drawDefinitions?.[0];
  const qualifying = drawDefinition.structures.find((structure: any) => structure.stage === QUALIFYING);
  const main = drawDefinition.structures.find((structure: any) => structure.stage === MAIN);
  const qualifierPosition = main.positionAssignments.find(
    (assignment: any) => assignment.qualifier && !assignment.participantId,
  ).drawPosition;
  return { tournamentRecord, drawId, qualifying, main, qualifierPosition };
}

describe('position actions on malformed records', () => {
  it('does not offer an entry without a participantId for assignment', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, automated: false }] });
    const drawDefinition: any = tournamentRecord.events?.[0].drawDefinitions?.[0];
    drawDefinition.entries.push({ entryStatus: DIRECT_ACCEPTANCE, entryStage: MAIN });
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.positionActions({
      structureId: drawDefinition.structures[0].structureId,
      drawPosition: 1,
      drawId,
    });
    const availableParticipantIds = findAction(result, ASSIGN_PARTICIPANT).availableParticipantIds;
    expect(availableParticipantIds).toHaveLength(4);
    expect(availableParticipantIds.every(Boolean)).toEqual(true);
  });

  it('does not offer to modify a pair that has no individuals', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, eventType: DOUBLES }] });
    tournamentEngine.setState(tournamentRecord);
    const eventId = tournamentRecord.events?.[0].eventId;
    const participant = {
      person: { standardFamilyName: 'Unpaired', standardGivenName: 'Player' },
      participantType: INDIVIDUAL,
      participantRole: COMPETITOR,
      participantId: 'unpaired',
    };
    let result: any = tournamentEngine.addParticipants({ participants: [participant] });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addEventEntries({ participantIds: ['unpaired'], entryStatus: UNPAIRED, eventId });
    expect(result.success).toEqual(true);

    const record: any = tournamentEngine.getTournament().tournamentRecord;
    const structure = record.events[0].drawDefinitions[0].structures[0];
    const structureId = structure.structureId;
    const pairParticipantId = structure.positionAssignments.find((pa: any) => pa.drawPosition === 1).participantId;

    // the well-formed pair is offered the modification
    result = tournamentEngine.positionActions({ drawId, structureId, drawPosition: 1, returnParticipants: true });
    expect(findAction(result, MODIFY_PAIR_ASSIGNMENT)).toBeDefined();

    const pair = record.participants.find((p: any) => p.participantId === pairParticipantId);
    delete pair.individualParticipantIds;
    tournamentEngine.setState(record);

    for (const returnParticipants of [true, false]) {
      result = tournamentEngine.positionActions({ drawId, structureId, drawPosition: 1, returnParticipants });
      expect(result.error).toBeUndefined();
      expect(findAction(result, MODIFY_PAIR_ASSIGNMENT)).toBeUndefined();
    }
  });

  it('qualifies the winners of the linked round when a qualifying structure omits qualifyingRoundNumber', () => {
    const { tournamentRecord, drawId, qualifying, main, qualifierPosition } = qualifyingDraw({
      qualifyingPositions: 2,
      drawSize: 8,
    });
    const roundWinnerIds = (roundNumber: number) =>
      qualifying.matchUps
        .filter((matchUp: any) => matchUp.roundNumber === roundNumber)
        .map((matchUp: any) => {
          const drawPosition = matchUp.drawPositions[matchUp.winningSide - 1];
          return qualifying.positionAssignments.find((pa: any) => pa.drawPosition === drawPosition)?.participantId;
        });
    expect(qualifying.qualifyingRoundNumber).toEqual(2);
    const qualifierIds = roundWinnerIds(2);
    expect(qualifierIds).toHaveLength(2);

    delete qualifying.qualifyingRoundNumber;
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.positionActions({
      structureId: main.structureId,
      drawPosition: qualifierPosition,
      drawId,
    });
    expect(findAction(result, QUALIFYING_PARTICIPANT).qualifyingParticipantIds.toSorted()).toEqual(
      qualifierIds.toSorted(),
    );

    // the writer places the same participants the action offers
    result = tournamentEngine.qualifierProgression({ drawId, eventId: tournamentRecord.events?.[0].eventId });
    expect(result.success).toEqual(true);
    const placedIds = result.assignedParticipants.map(({ participantId }: any) => participantId);
    expect(placedIds.toSorted()).toEqual(qualifierIds.toSorted());
  });

  it('does not offer a round robin tally that has no participantId as a qualifier', () => {
    const { tournamentRecord, drawId, qualifying, main, qualifierPosition } = qualifyingDraw({
      drawType: ROUND_ROBIN,
      qualifyingPositions: 2,
      drawSize: 8,
    });
    const groupWinner = qualifying.structures[0].positionAssignments.find(
      (assignment: any) => assignment.tally?.groupOrder === 1,
    );
    expect(groupWinner.participantId).toBeDefined();
    delete groupWinner.participantId;
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.positionActions({
      structureId: main.structureId,
      drawPosition: qualifierPosition,
      drawId,
    });
    const qualifyingParticipantIds = findAction(result, QUALIFYING_PARTICIPANT).qualifyingParticipantIds;
    expect(qualifyingParticipantIds).toHaveLength(1);
    expect(qualifyingParticipantIds.every(Boolean)).toEqual(true);
  });
});
