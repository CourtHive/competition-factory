import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { ARRIVED_FROM_RESULT, PARTICIPANT_DUE } from '@Query/drawDefinition/positionActionRefusal';
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { ALTERNATE } from '@Constants/entryStatusConstants';
import {
  ALTERNATE_PARTICIPANT,
  ASSIGN_BYE,
  REMOVE_ASSIGNMENT,
  WITHDRAW_PARTICIPANT,
} from '@Constants/positionActionConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  PLAYOFF,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

// REMOVE and WITHDRAW are offered only where `removeDrawPositionAssignment` accepts them: in a structure links feed, a
// participant who arrived from a result that still stands is not removed or withdrawn until it is cleared
// (`arrivedRemovalRefusal`), though a replacement with a BYE (a declined consolation) is accepted. ALTERNATE lists only
// the participants `alternateDrawPositionAssignment` accepts: not one still playing in a linked structure
// (`dueParticipantRefusal`, PARTICIPANT_DUE). Found by a documentation check.

const drawId = 'd';
// every structure and every action enabled, as a director's override policy would
const policyDefinitions = {
  positionActions: { policyName: 'open', enabledStructures: [], activePositionOverrides: [] },
};

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const played = (winningSide: 1 | 2) => ({
  score: {
    sets: [1, 2].map((setNumber) => ({
      side1Score: winningSide === 1 ? 6 : 2,
      side2Score: winningSide === 1 ? 2 : 6,
      winningSide,
      setNumber,
    })),
  },
  winningSide,
});

/** a draw of eight with four more participants entered as alternates */
function generate(drawType: string) {
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, participantsCount: 8 }],
    participantsProfile: { participantsCount: 12 },
    setState: true,
  });
  const { event } = tournamentEngine.getEvent({ drawId });
  const entered = new Set(event.entries.map(({ participantId }) => participantId));
  const alternates = tournamentEngine
    .getParticipants()
    .participants.map(({ participantId }) => participantId)
    .filter((participantId) => !entered.has(participantId));
  const result = tournamentEngine.addEventEntries({
    participantIds: alternates,
    eventId: event.eventId,
    entryStatus: ALTERNATE,
  });
  expect(result.success).toEqual(true);
  return { alternates };
}

const structureOf = (index: number) => tournamentEngine.getEvent({ drawId }).drawDefinition.structures[index];
const mainMatchUps = (roundNumber: number) =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter(
      (matchUp) => matchUp.structureId === structureOf(0).structureId && matchUp.roundNumber === roundNumber,
    );

function complete(matchUps: any[]) {
  for (const { matchUpId } of matchUps)
    expect(tournamentEngine.setMatchUpStatus({ outcome: played(1), matchUpId, drawId }).success).toEqual(true);
}

function actionsAt(structureId: string, drawPosition: number, provisionalPositioning?: boolean) {
  const result: any = tournamentEngine.positionActions({
    provisionalPositioning,
    policyDefinitions,
    drawPosition,
    structureId,
    drawId,
  });
  expect(result.success).toEqual(true);
  return result.validActions;
}

const typesAt = (structureId: string, drawPosition: number) =>
  actionsAt(structureId, drawPosition).map(({ type }) => type);

function alternatesAt(structureId: string, drawPosition: number, provisionalPositioning?: boolean): string[] {
  const action = actionsAt(structureId, drawPosition, provisionalPositioning).find(
    ({ type }) => type === ALTERNATE_PARTICIPANT,
  );
  return action?.availableAlternatesParticipantIds ?? [];
}

/** the participants placed in the main structure whose matchUps there are not all decided */
function stillPlaying(): string[] {
  const main = structureOf(0).structureId;
  return tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter((matchUp) => matchUp.structureId === main && !matchUp.winningSide)
    .flatMap((matchUp) => matchUp.sides?.map((side) => side?.participantId) ?? [])
    .filter(Boolean);
}

/** the choices an offered action carries, each submitted unchanged */
function submissions(action: any, drawPosition: number): any[] {
  const { payload } = action;
  if (action.availableAssignments)
    return action.availableAssignments.map((target) => ({
      ...payload,
      drawPositions: [drawPosition, target.drawPosition],
    }));
  if (action.availableAlternatesParticipantIds)
    return action.availableAlternatesParticipantIds.map((alternateParticipantId) => ({
      ...payload,
      alternateParticipantId,
    }));
  if (action.availableLuckyLoserParticipantIds)
    return action.availableLuckyLoserParticipantIds.map((luckyLoserParticipantId) => ({
      ...payload,
      luckyLoserParticipantId,
    }));
  if (action.qualifyingParticipantIds)
    return action.qualifyingParticipantIds.map((qualifyingParticipantId) => ({ ...payload, qualifyingParticipantId }));
  if (action.availableParticipantIds)
    return action.availableParticipantIds.map((participantId) => ({ ...payload, participantId }));
  // a value the director supplies (a seed value, a penalty, a nickname, a pair's member) is not submitted unchanged
  if (['SEED_VALUE', 'PENALTY', 'NICKNAME', 'MODIFY_PAIR'].includes(action.type)) return [];
  return [payload];
}

/**
 * Every action offered at every seat of every structure, submitted unchanged, restoring the draw after each. Returns the
 * refusals, and how many submissions were made.
 */
function submitEveryOffer(): { refusals: any[]; submitted: number } {
  const snapshot = structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
  const refusals: any[] = [];
  let submitted = 0;
  for (const structure of tournamentEngine.getEvent({ drawId }).drawDefinition.structures) {
    for (const { drawPosition } of structure.positionAssignments ?? []) {
      for (const action of actionsAt(structure.structureId, drawPosition)) {
        for (const payload of submissions(action, drawPosition)) {
          submitted += 1;
          const result: any = tournamentEngine[action.method](payload);
          if (result.error)
            refusals.push({ structure: structure.structureName, drawPosition, type: action.type, result });
          tournamentEngine.setState(structuredClone(snapshot));
        }
      }
    }
  }
  return { refusals, submitted };
}

describe('REMOVE and WITHDRAW the writer refuses are not offered', () => {
  it('a consolation participant who arrived from a result that stands is not offered for REMOVE or WITHDRAW', () => {
    generate(FIRST_ROUND_LOSER_CONSOLATION);
    complete(mainMatchUps(1));
    const consolation = structureOf(1).structureId;

    for (const drawPosition of [1, 2, 3, 4]) {
      const types = typesAt(consolation, drawPosition);
      expect(types).not.toContain(REMOVE_ASSIGNMENT);
      expect(types).not.toContain(WITHDRAW_PARTICIPANT);
      // replacing them with a BYE records a declined consolation, which the writer accepts
      expect(types).toContain(ASSIGN_BYE);

      // the writer's answer is unchanged: each is refused, naming the result to clear first
      for (const method of ['removeDrawPositionAssignment', 'withdrawParticipantAtDrawPosition']) {
        const result: any = tournamentEngine[method]({ structureId: consolation, drawPosition, drawId });
        expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
        expect(result.context.mustClear.length).toBeGreaterThan(0);
        expect(result.context.mustClear.every(({ reason }) => reason === ARRIVED_FROM_RESULT)).toEqual(true);
      }
    }

    const bye = actionsAt(consolation, 1).find(({ type }) => type === ASSIGN_BYE);
    expect(bye.payload.replaceWithBye).toEqual(true);
    expect(tournamentEngine[bye.method](bye.payload).success).toEqual(true);
    expect(structureOf(1).positionAssignments.find(({ drawPosition }) => drawPosition === 1).bye).toEqual(true);
  });

  it('an alternate no result sent there is still offered for REMOVE and WITHDRAW, and each succeeds', () => {
    const { alternates } = generate(FIRST_ROUND_LOSER_CONSOLATION);
    const consolation = structureOf(1).structureId;
    const placed = tournamentEngine.alternateDrawPositionAssignment({
      alternateParticipantId: alternates[0],
      structureId: consolation,
      drawPosition: 1,
      drawId,
    });
    expect(placed.success).toEqual(true);

    const snapshot = structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
    for (const type of [REMOVE_ASSIGNMENT, WITHDRAW_PARTICIPANT]) {
      const action = actionsAt(consolation, 1).find((candidate) => candidate.type === type);
      expect(action).toBeDefined();
      expect(tournamentEngine[action.method](action.payload).success).toEqual(true);
      tournamentEngine.setState(structuredClone(snapshot));
    }
  });
});

describe('ALTERNATE lists only the participants the writer accepts', () => {
  it('a main-draw participant still playing is not offered as a consolation alternate', () => {
    const { alternates } = generate(FIRST_ROUND_LOSER_CONSOLATION);
    const consolation = structureOf(1).structureId;
    const playing = stillPlaying();
    expect(playing.length).toEqual(8);

    const offered = alternatesAt(consolation, 1);
    expect(offered).toEqual(expect.arrayContaining(alternates));
    expect(offered.filter((participantId) => playing.includes(participantId))).toEqual([]);

    // the writer's answer is unchanged: placing one is refused, naming the matchUp they are still due in
    const result: any = tournamentEngine.alternateDrawPositionAssignment({
      alternateParticipantId: playing[0],
      structureId: consolation,
      drawPosition: 1,
      drawId,
    });
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(result.context.reservedFor.length).toBeGreaterThan(0);
    expect(result.context.reservedFor.every(({ reason }) => reason === PARTICIPANT_DUE)).toEqual(true);
  });

  it('a main-draw participant whose matchUps are all decided is still offered, and placing them succeeds', () => {
    generate(FIRST_ROUND_LOSER_CONSOLATION);
    complete(mainMatchUps(1));
    const [semifinal] = mainMatchUps(2);
    complete([semifinal]);
    const consolation = structureOf(1).structureId;

    // a round-two loser is sent nowhere by FIRST_ROUND_LOSER_CONSOLATION, so nothing still owes them a seat
    const loser = semifinal.sides.find(({ sideNumber }) => sideNumber === 2).participantId;
    const winner = semifinal.sides.find(({ sideNumber }) => sideNumber === 1).participantId;
    const offered = alternatesAt(consolation, 1);
    expect(offered).toContain(loser);
    expect(offered).not.toContain(winner);

    const result = tournamentEngine.alternateDrawPositionAssignment({
      alternateParticipantId: loser,
      structureId: consolation,
      drawPosition: 1,
      drawId,
    });
    expect(result.success).toEqual(true);
  });

  it('provisional positioning does not offer a participant still playing: the ALTERNATE writer still refuses them', () => {
    generate(FIRST_ROUND_LOSER_CONSOLATION);
    const consolation = structureOf(1).structureId;
    const playing = stillPlaying();

    const offered = alternatesAt(consolation, 1, true);
    expect(offered.filter((participantId) => playing.includes(participantId))).toEqual([]);

    // `alternateDrawPositionAssignment` takes no provisional positioning: the participant-still-due question is set
    // aside only by `assignDrawPosition` and `setPositionAssignments`
    const result: any = tournamentEngine.alternateDrawPositionAssignment({
      alternateParticipantId: playing[0],
      provisionalPositioning: true,
      structureId: consolation,
      drawPosition: 1,
      drawId,
    });
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(result.context.reservedFor.every(({ reason }) => reason === PARTICIPANT_DUE)).toEqual(true);
  });
});

describe('REMOVE is not offered at a BYE that stands', () => {
  // the BYEs at FIRST_MATCH_LOSER_CONSOLATION seats 1 and 2 are fed by main-draw matchUps that send nobody once every
  // round-one result is in: `removeDrawPositionAssignment` refuses their removal (`standingByeRefusal`), so the offer
  // does not make it. Found by randomized testing
  it('FIRST_MATCH_LOSER_CONSOLATION after every round-one result: the consolation BYEs are not offered for REMOVE', () => {
    generate(FIRST_MATCH_LOSER_CONSOLATION);
    complete(mainMatchUps(1));
    const consolation = structureOf(1);
    const standing = consolation.positionAssignments.filter(({ bye }) => bye).map(({ drawPosition }) => drawPosition);
    expect(standing).toEqual([1, 2]);

    for (const drawPosition of standing) {
      expect(typesAt(consolation.structureId, drawPosition)).not.toContain(REMOVE_ASSIGNMENT);

      // the writer's answer is unchanged: the removal is refused, naming the seat
      const result: any = tournamentEngine.removeDrawPositionAssignment({
        structureId: consolation.structureId,
        drawPosition,
        drawId,
      });
      expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
      expect(result.context.standingBye).toEqual({ structureId: consolation.structureId, drawPosition });
    }
  });

  it('a main-draw BYE whose removal the writer accepts is still offered for REMOVE, and the removal succeeds', () => {
    setSubscriptions({ subscriptions: {} });
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, participantsCount: 6 }],
      setState: true,
    });
    const main = structureOf(0);
    const byePosition = main.positionAssignments.find(({ bye }) => bye).drawPosition;
    const remove = actionsAt(main.structureId, byePosition).find(({ type }) => type === REMOVE_ASSIGNMENT);
    expect(remove).toBeDefined();
    expect(tournamentEngine[remove.method](remove.payload).success).toEqual(true);
  });
});

describe('every position action offered succeeds when submitted unchanged', () => {
  it.each([FIRST_ROUND_LOSER_CONSOLATION, FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS, PLAYOFF])(
    '%s: before play, after one round-one result, after every round-one result, with alternates entered',
    (drawType) => {
      generate(drawType);
      const [first, ...rest] = mainMatchUps(1);
      const stages = [() => undefined, () => complete([first]), () => complete(rest)];
      let submitted = 0;
      for (const stage of stages) {
        stage();
        const sweep = submitEveryOffer();
        submitted += sweep.submitted;
        expect(
          sweep.refusals.map(
            ({ structure, drawPosition, type, result }) => `${structure} ${drawPosition} ${type} ${result.error.code}`,
          ),
        ).toEqual([]);
      }
      expect(submitted).toBeGreaterThan(0);
    },
  );
});
