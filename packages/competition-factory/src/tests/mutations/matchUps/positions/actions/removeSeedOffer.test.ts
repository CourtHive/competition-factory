import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { REMOVE_SEED } from '@Constants/positionActionConstants';
import { NOT_FOUND } from '@Constants/errorConditionConstants';
import { topicConstants } from '@Constants/topicConstants';

// fixtures
import { POLICY_POSITION_ACTIONS_UNRESTRICTED } from '@Fixtures/policies/POLICY_POSITION_ACTIONS_UNRESTRICTED';

/**
 * REMOVE_SEED IS OFFERED ONLY WHERE THERE IS A SEED TO REMOVE. Found by randomized testing.
 *
 * `positionActions` offered REMOVE_SEED at every seat of a structure that can be seeded, seeded or not, and
 * `removeSeededParticipant` refused the offer at an unseeded seat with NOT_FOUND. It is now offered only where the
 * structure holds a seed assignment for the seat's participant, the same lookup the writer makes
 * (`findParticipantSeedAssignment`). A direct call at an unseeded seat is refused as before.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const TOPICS = Object.values(topicConstants);
const record = () => JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()));

function seededDraw(outcomes?: any[]) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, participantsCount: 16, seedsCount: 4, outcomes }],
    nonRandom: 1,
    setState: true,
  });
  const structure = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
  const seeded = new Set(structure.seedAssignments.map(({ participantId }) => participantId).filter(Boolean));
  return { drawId, structureId: structure.structureId, positionAssignments: structure.positionAssignments, seeded };
}

const removeSeedAt = (drawId: string, structureId: string, drawPosition: number, policyDefinitions?: any) =>
  tournamentEngine
    .positionActions({ policyDefinitions, structureId, drawPosition, drawId })
    .validActions?.find((action: any) => action.type === REMOVE_SEED);

describe('REMOVE_SEED', () => {
  it('is offered at every seeded seat and at no other, and each offer submitted unchanged succeeds', () => {
    const { drawId, structureId, positionAssignments, seeded } = seededDraw();
    expect(seeded.size).toEqual(4);

    const state = structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
    const offeredAt: string[] = [];
    for (const { drawPosition, participantId } of positionAssignments) {
      const action = removeSeedAt(drawId, structureId, drawPosition);
      expect(!!action, `drawPosition ${drawPosition}`).toEqual(seeded.has(participantId));
      if (!action) continue;
      offeredAt.push(participantId);
      const result: any = tournamentEngine[action.method](action.payload);
      expect(result.success).toEqual(true);
      // the seed is gone, and so is the offer
      expect(removeSeedAt(drawId, structureId, drawPosition)).toBeUndefined();
      tournamentEngine.setState(structuredClone(state));
    }
    expect(offeredAt.toSorted()).toEqual([...seeded].toSorted());
  });

  it('is not offered at an unseeded seat, where a direct call is refused unchanged and without notices', () => {
    const { drawId, structureId, positionAssignments, seeded } = seededDraw();
    const unseeded = positionAssignments.find(({ participantId }) => participantId && !seeded.has(participantId));
    expect(removeSeedAt(drawId, structureId, unseeded.drawPosition)).toBeUndefined();

    const before = record();
    const notices: string[] = [];
    setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
    const result: any = tournamentEngine.removeSeededParticipant({
      participantId: unseeded.participantId,
      structureId,
      drawId,
    });
    setSubscriptions({ subscriptions: {} });
    expect(result.error).toEqual(NOT_FOUND);
    expect(record()).toEqual(before);
    expect(notices).toEqual([]);
  });

  it('is offered at an active seat by the activePositionOverrides only where that seat is seeded', () => {
    // drawPosition 1 holds seed 1 and drawPosition 2 an unseeded participant; both are active once their match is played
    const { drawId, structureId, positionAssignments, seeded } = seededDraw([
      { roundNumber: 1, roundPosition: 1, winningSide: 1, scoreString: '6-0 6-0' },
    ]);
    const seat = (drawPosition: number) => positionAssignments.find((a) => a.drawPosition === drawPosition);
    expect(seeded.has(seat(1).participantId)).toEqual(true);
    expect(seeded.has(seat(2).participantId)).toEqual(false);

    const unrestricted = POLICY_POSITION_ACTIONS_UNRESTRICTED;
    expect(removeSeedAt(drawId, structureId, 1)).toBeUndefined();
    const action = removeSeedAt(drawId, structureId, 1, unrestricted);
    expect(action).toBeDefined();
    expect(removeSeedAt(drawId, structureId, 2, unrestricted)).toBeUndefined();

    const result: any = tournamentEngine[action.method](action.payload);
    expect(result.success).toEqual(true);
    expect(removeSeedAt(drawId, structureId, 1, unrestricted)).toBeUndefined();
  });
});
