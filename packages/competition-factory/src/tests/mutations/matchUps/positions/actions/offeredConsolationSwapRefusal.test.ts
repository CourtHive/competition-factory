import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { ALTERNATE_PARTICIPANT, ASSIGN_BYE, SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';
import { ARRIVED_FROM_RESULT, LOSER_DUE } from '@Query/drawDefinition/positionActionRefusal';
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { ALTERNATE } from '@Constants/entryStatusConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

// SWAP lists in `availableAssignments` only the seats `swapDrawPositionAssignments` accepts. Outside a first-stage
// MAIN or QUALIFYING structure the writer also refuses a swap that moves a participant who arrived from a result that
// still stands (ARRIVED_FROM_RESULT), or a seat a matchUp not yet decided still owes (LOSER_DUE, WINNER_DUE), so the
// offer asks the same refusals (`swapPositionRefusal`). Found by a documentation check.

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

function actionsAt(structureId: string, drawPosition: number) {
  const result: any = tournamentEngine.positionActions({ policyDefinitions, structureId, drawPosition, drawId });
  expect(result.success).toEqual(true);
  return result.validActions;
}

function swapTargets(structureId: string, drawPosition: number): number[] {
  const swap = actionsAt(structureId, drawPosition).find((action) => action.type === SWAP_PARTICIPANTS);
  return swap?.availableAssignments.map((assignment) => assignment.drawPosition) ?? [];
}

function swap(structureId: string, drawPositions: number[]) {
  return tournamentEngine.swapDrawPositionAssignments({ structureId, drawPositions, drawId });
}

/** submits the ALTERNATE action offered at a seat, placing `alternateParticipantId` there */
function placeAlternate(structureId: string, drawPosition: number, alternateParticipantId: string) {
  const action = actionsAt(structureId, drawPosition).find((candidate) => candidate.type === ALTERNATE_PARTICIPANT);
  expect(action).toBeDefined();
  expect(tournamentEngine[action.method]({ ...action.payload, alternateParticipantId }).success).toEqual(true);
}

/** every offered swap, from every seat of the structure, submitted unchanged: none is refused */
function expectEveryOfferedSwapSucceeds(structureId: string) {
  const snapshot = structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
  const seats = structureOf(1).positionAssignments.map(({ drawPosition }) => drawPosition);
  let offers = 0;
  for (const drawPosition of seats) {
    for (const target of swapTargets(structureId, drawPosition)) {
      offers += 1;
      const result: any = swap(structureId, [drawPosition, target]);
      expect(result.error?.code, `swap [${drawPosition}, ${target}]`).toBeUndefined();
      tournamentEngine.setState(structuredClone(snapshot));
    }
  }
  return offers;
}

describe('a consolation SWAP the writer refuses is not offered', () => {
  it('participants who arrived from results that stand are not offered to each other', () => {
    generate(FIRST_ROUND_LOSER_CONSOLATION);
    for (const matchUp of mainMatchUps(1)) {
      expect(
        tournamentEngine.setMatchUpStatus({ outcome: played(1), matchUpId: matchUp.matchUpId, drawId }).success,
      ).toEqual(true);
    }
    const consolation = structureOf(1).structureId;

    for (const drawPosition of [1, 2, 3, 4]) {
      expect(swapTargets(consolation, drawPosition)).toEqual([]);
      // the writer's answer is unchanged: each of those swaps is refused, naming the result to clear first
      for (const target of [1, 2, 3, 4].filter((position) => position !== drawPosition)) {
        const result: any = swap(consolation, [drawPosition, target]);
        expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
        expect(result.context.mustClear.length).toBeGreaterThan(0);
        expect(result.context.mustClear.every(({ reason }) => reason === ARRIVED_FROM_RESULT)).toEqual(true);
      }
    }
  });

  it('a seat a pending matchUp still owes a loser is not offered', () => {
    const { alternates } = generate(FIRST_MATCH_LOSER_CONSOLATION);
    const consolation = structureOf(1).structureId;

    // a BYE placed by hand on the round-two seat a first-match loser is owed, and an alternate beside it
    const bye = actionsAt(consolation, 1).find((action) => action.type === ASSIGN_BYE);
    expect(bye).toBeDefined();
    expect(tournamentEngine[bye.method](bye.payload).success).toEqual(true);
    placeAlternate(consolation, 3, alternates[0]);

    expect(swapTargets(consolation, 1)).toEqual([]);
    expect(swapTargets(consolation, 3)).not.toContain(1);
    const result: any = swap(consolation, [1, 3]);
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(result.context.reservedFor.length).toBeGreaterThan(0);
    expect(result.context.reservedFor.every(({ reason }) => reason === LOSER_DUE)).toEqual(true);
  });

  it('a swap of two alternates no result sent there is still offered, and succeeds', () => {
    const { alternates } = generate(FIRST_ROUND_LOSER_CONSOLATION);
    const consolation = structureOf(1).structureId;
    placeAlternate(consolation, 1, alternates[0]);
    placeAlternate(consolation, 3, alternates[1]);

    expect(swapTargets(consolation, 1)).toEqual([3]);
    expect(swap(consolation, [1, 3]).success).toEqual(true);
  });

  it.each([FIRST_ROUND_LOSER_CONSOLATION, FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS])(
    'every consolation swap offered in %s after round-one results and alternates succeeds when submitted unchanged',
    (drawType) => {
      const { alternates } = generate(drawType);
      const [first, ...rest] = mainMatchUps(1);
      expect(
        tournamentEngine.setMatchUpStatus({ outcome: played(1), matchUpId: first.matchUpId, drawId }).success,
      ).toEqual(true);
      // alternates on the empty seats the policy offers them for
      const consolation = structureOf(1).structureId;
      let next = 0;
      for (const { drawPosition, participantId, bye } of structureOf(1).positionAssignments) {
        if (participantId || bye) continue;
        const action = actionsAt(consolation, drawPosition).find(
          (candidate) => candidate.type === ALTERNATE_PARTICIPANT,
        );
        if (action && next < alternates.length)
          tournamentEngine[action.method]({ ...action.payload, alternateParticipantId: alternates[next++] });
      }
      expectEveryOfferedSwapSucceeds(consolation);

      for (const matchUp of rest)
        tournamentEngine.setMatchUpStatus({ outcome: played(1), matchUpId: matchUp.matchUpId, drawId });
      expectEveryOfferedSwapSucceeds(consolation);
    },
  );
});
