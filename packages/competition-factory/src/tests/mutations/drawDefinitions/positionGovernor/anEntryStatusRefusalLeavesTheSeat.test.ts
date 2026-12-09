import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { CONSOLATION, FIRST_MATCH_LOSER_CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import { ALTERNATE, WITHDRAWN } from '@Constants/entryStatusConstants';
import { DOUBLES } from '@Constants/eventConstants';
import {
  EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT,
  INVALID_ENTRY_STATUS,
} from '@Constants/errorConditionConstants';

/**
 * A REMOVAL THAT ASKS FOR AN ENTRY STATUS THE ENTRY CANNOT TAKE IS REFUSED, AND LEAVES THE SEAT AS IT WAS.
 *
 * The seat was cleared and the entry's status change asked after it; a refused status change was dropped and the call
 * reported success, with the seat emptied (or given a BYE) and the entry not changed.
 */

it('refuses an ALTERNATE status for the individuals of a destroyed DOUBLES pair, leaving pair and seat', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, eventType: DOUBLES, participantsCount: 7 }],
    setState: true,
  });
  const before = tournamentEngine.getEvent({ drawId });
  const structure = before.drawDefinition.structures[0];
  const seat = structure.positionAssignments.find((assignment) => assignment.participantId);

  const result = tournamentEngine.removeDrawPositionAssignment({
    structureId: structure.structureId,
    drawPosition: seat.drawPosition,
    entryStatus: ALTERNATE,
    destroyPair: true,
    drawId,
  });
  expect(result.error).toEqual(INVALID_ENTRY_STATUS);

  const after = tournamentEngine.getEvent({ drawId });
  expect(after.drawDefinition).toEqual(before.drawDefinition);
  expect(after.event.entries).toEqual(before.event.entries);
});

it('refuses withdrawing a participant who declines the consolation while holding a MAIN seat', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 }],
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        drawSize: 8,
      },
    ],
    setState: true,
  });
  const before = tournamentEngine.getEvent({ drawId });
  const consolation = before.drawDefinition.structures.find(({ stage }) => stage === CONSOLATION);
  const main = before.drawDefinition.structures.find(({ stage }) => stage === MAIN);
  const seat = consolation.positionAssignments.find((assignment) => assignment.participantId);
  expect(main.positionAssignments.some(({ participantId }) => participantId === seat.participantId)).toEqual(true);

  const result = tournamentEngine.removeDrawPositionAssignment({
    structureId: consolation.structureId,
    drawPosition: seat.drawPosition,
    entryStatus: WITHDRAWN,
    replaceWithBye: true,
    drawId,
  });
  expect(result.error).toEqual(EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT);

  const after = tournamentEngine.getEvent({ drawId });
  expect(after.drawDefinition).toEqual(before.drawDefinition);
  expect(after.event.entries).toEqual(before.event.entries);
});

it('still withdraws the individuals of a destroyed DOUBLES pair', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, eventType: DOUBLES, participantsCount: 7 }],
    setState: true,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures[0];
  const seat = structure.positionAssignments.find((assignment) => assignment.participantId);
  const pair = tournamentEngine.getParticipants({ participantFilters: { participantIds: [seat.participantId] } })
    .participants[0];

  const result = tournamentEngine.removeDrawPositionAssignment({
    structureId: structure.structureId,
    drawPosition: seat.drawPosition,
    entryStatus: WITHDRAWN,
    destroyPair: true,
    drawId,
  });
  expect(result.success).toEqual(true);

  const { event } = tournamentEngine.getEvent({ drawId });
  const statuses = pair.individualParticipantIds.map(
    (participantId) => event.entries.find((entry) => entry.participantId === participantId)?.entryStatus,
  );
  expect(statuses).toEqual([WITHDRAWN, WITHDRAWN]);
});
