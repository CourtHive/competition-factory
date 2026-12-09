import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, describe, expect, it } from 'vitest';

// constants
import { CONTRADICTORY_POSITION_ACTION, MISSING_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { FIRST_ROUND_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

/**
 * `removeDrawPositionAssignment` names the seat to empty by its drawPosition or by the participant in it. Both name the
 * same seat, so both are asked the same refusals (a participant a standing result sent there, a seat a matchUp not
 * yet decided still owes), disable the same links and place the same BYE.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'd';
const played = {
  score: {
    sets: [1, 2].map((setNumber) => ({ side1Score: 6, side2Score: 2, winningSide: 1, setNumber })),
  },
  winningSide: 1,
};

const structureOf = (name: string) =>
  tournamentEngine.getEvent({ drawId }).drawDefinition.structures.find((s: any) => s.structureName === name);

// the draw as a removal leaves it: its seats and its matchUps, without the times a write stamps
const withoutTimes = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutTimes);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'updatedAt' && key !== 'createdAt')
      .map(([key, member]) => [key, withoutTimes(member)]),
  );
};
const drawState = () => withoutTimes(structuredClone(tournamentEngine.getEvent({ drawId }).drawDefinition.structures));

const answer = (result: any) => ({ success: result.success, error: result.error, context: result.context });

/** each form, from the same record: the answers and the draws they leave */
function removeBothWays({ structureName, drawPosition, ...params }: Record<string, any>) {
  const snapshot = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const { structureId, positionAssignments } = structureOf(structureName);
  const { participantId } = positionAssignments.find((assignment: any) => assignment.drawPosition === drawPosition);
  expect(participantId).toBeDefined();

  const outcomes = [{ drawPosition }, { participantId }].map((seat) => {
    tournamentEngine.setState(structuredClone(snapshot));
    const result = tournamentEngine.removeDrawPositionAssignment({ ...params, ...seat, structureId, drawId });
    return { answer: answer(result), draw: drawState() };
  });
  return { byDrawPosition: outcomes[0], byParticipant: outcomes[1] };
}

function generate(drawType: string, extra: Record<string, any> = {}) {
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, ...extra }],
    setState: true,
  });
}

describe('a removal by participantId is the removal of their seat', () => {
  it('replaces a participant with a BYE', () => {
    generate(SINGLE_ELIMINATION);
    const { byDrawPosition, byParticipant } = removeBothWays({
      structureName: 'Main',
      replaceWithBye: true,
      drawPosition: 3,
    });

    expect(byDrawPosition.answer.success).toEqual(true);
    const seat = (byDrawPosition.draw as any)[0].positionAssignments.find(
      (assignment: any) => assignment.drawPosition === 3,
    );
    expect(seat.bye).toEqual(true);
    expect(byParticipant).toEqual(byDrawPosition);
  });

  it('refuses a consolation participant a standing result sent there', () => {
    generate(FIRST_ROUND_LOSER_CONSOLATION);
    const main = structureOf('Main').structureId;
    const firstRound = tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.filter((matchUp: any) => matchUp.structureId === main && matchUp.roundNumber === 1);
    for (const { matchUpId } of firstRound)
      expect(tournamentEngine.setMatchUpStatus({ outcome: played, matchUpId, drawId }).success).toEqual(true);

    const before = drawState();
    const { byDrawPosition, byParticipant } = removeBothWays({ structureName: 'Consolation', drawPosition: 1 });

    expect(byDrawPosition.answer.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(byDrawPosition.draw).toEqual(before);
    expect(byParticipant).toEqual(byDrawPosition);
  });

  it("asks an alternate's consolation seat what it asks by drawPosition before it gives it a BYE", () => {
    generate(FIRST_ROUND_LOSER_CONSOLATION, { alternatesCount: 1 });
    const { participantId: alternateParticipantId } = tournamentEngine
      .getEvent({ drawId })
      .event.entries.find((entry: any) => entry.entryStatus === 'ALTERNATE');
    const consolation = structureOf('Consolation').structureId;
    expect(
      tournamentEngine.alternateDrawPositionAssignment({
        structureId: consolation,
        alternateParticipantId,
        drawPosition: 1,
        drawId,
      }).success,
    ).toEqual(true);

    const { byDrawPosition, byParticipant } = removeBothWays({
      structureName: 'Consolation',
      replaceWithBye: true,
      drawPosition: 1,
    });

    expect(byParticipant).toEqual(byDrawPosition);
  });

  it('disables the links of a consolation seat it empties', () => {
    generate(FIRST_ROUND_LOSER_CONSOLATION, { alternatesCount: 1 });
    const { participantId: alternateParticipantId } = tournamentEngine
      .getEvent({ drawId })
      .event.entries.find((entry: any) => entry.entryStatus === 'ALTERNATE');
    const consolation = structureOf('Consolation').structureId;
    expect(
      tournamentEngine.alternateDrawPositionAssignment({
        structureId: consolation,
        alternateParticipantId,
        drawPosition: 1,
        drawId,
      }).success,
    ).toEqual(true);

    const { byDrawPosition, byParticipant } = removeBothWays({ structureName: 'Consolation', drawPosition: 1 });

    expect(byDrawPosition.answer.success).toEqual(true);
    const seat = (byDrawPosition.draw as any)
      .find((structure: any) => structure.structureId === consolation)
      .positionAssignments.find((assignment: any) => assignment.drawPosition === 1);
    expect(seat.participantId).toBeUndefined();
    expect(seat.disableLinks).toEqual(true);
    expect(byParticipant).toEqual(byDrawPosition);
  });

  it('refuses a participant not positioned in the structure, writing nothing', () => {
    generate(SINGLE_ELIMINATION, { participantsCount: 6 });
    const before = drawState();
    const unplaced = tournamentEngine
      .getParticipants()
      .participants.find(
        (participant: any) =>
          !structureOf('Main').positionAssignments.some((a: any) => a.participantId === participant.participantId),
      );

    const result: any = tournamentEngine.removeDrawPositionAssignment({
      structureId: structureOf('Main').structureId,
      participantId: unplaced.participantId,
      replaceWithBye: true,
      drawId,
    });

    expect(result.error).toEqual(MISSING_DRAW_POSITION);
    expect(drawState()).toEqual(before);
  });
});
