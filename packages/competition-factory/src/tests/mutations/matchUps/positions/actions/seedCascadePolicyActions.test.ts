import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { POLICY_TYPE_POSITION_ACTIONS } from '@Constants/policyConstants';
import { MAIN } from '@Constants/drawDefinitionConstants';
import {
  ADD_NICKNAME,
  REMOVE_ASSIGNMENT,
  SEED_CASCADE,
  SEED_CASCADE_METHOD,
  SEED_VALUE,
} from '@Constants/positionActionConstants';

// fixtures
import { POLICY_POSITION_ACTIONS_NO_MOVEMENT } from '@Fixtures/policies/POLICY_POSITION_ACTIONS_NO_MOVEMENT';

/**
 * SEED_CASCADE OBEYS THE POLICY'S `enabledActions` AND `disabledActions`, AS EVERY OTHER POSITION ACTION DOES. Found by
 * randomized testing: `positionActions` offered SEED_CASCADE under a policy whose `enabledActions` omitted it.
 */

const drawId = 'seed-cascade-policy';

function seededDraw() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 32, seedsCount: 8, drawId }],
    setState: true,
  });
  const { structures } = tournamentEngine.getEvent({ drawId }).drawDefinition;
  const structure = structures.find((candidate) => candidate.stage === MAIN && candidate.stageSequence === 1);
  const seed3 = structure.seedAssignments.find(({ seedNumber }) => seedNumber === 3);
  const drawPosition = structure.positionAssignments.find(
    ({ participantId }) => participantId === seed3.participantId,
  ).drawPosition;
  return { structureId: structure.structureId, drawPosition };
}

const policy = (structurePolicy: { enabledActions: string[]; disabledActions?: string[] }) => ({
  [POLICY_TYPE_POSITION_ACTIONS]: {
    enabledStructures: [{ stages: [], stageSequences: [], disabledActions: [], ...structurePolicy }],
  },
});

const offeredTypes = (structureId: string, drawPosition: number, policyDefinitions?: any) =>
  (
    (tournamentEngine.positionActions({ policyDefinitions, structureId, drawPosition, drawId }).validActions ??
      []) as any[]
  ).map((action) => action.type);

describe('SEED_CASCADE and the positionActions policy', () => {
  it('is not offered when enabledActions omits it', () => {
    const { structureId, drawPosition } = seededDraw();
    const omitting = policy({ enabledActions: [SEED_VALUE, ADD_NICKNAME, REMOVE_ASSIGNMENT] });
    const types = offeredTypes(structureId, drawPosition, omitting);
    expect(types).toEqual(expect.arrayContaining([SEED_VALUE, ADD_NICKNAME, REMOVE_ASSIGNMENT]));
    expect(types).not.toContain(SEED_CASCADE);

    // the shipped no-movement policy lists only seeding, nickname and penalty actions
    expect(offeredTypes(structureId, drawPosition, POLICY_POSITION_ACTIONS_NO_MOVEMENT)).not.toContain(SEED_CASCADE);
  });

  it('is not offered when disabledActions lists it', () => {
    const { structureId, drawPosition } = seededDraw();
    const disabling = policy({ enabledActions: [], disabledActions: [SEED_CASCADE] });
    const types = offeredTypes(structureId, drawPosition, disabling);
    expect(types).toContain(REMOVE_ASSIGNMENT);
    expect(types).not.toContain(SEED_CASCADE);
  });

  it('is offered when enabledActions lists it, and the offer succeeds', () => {
    const { structureId, drawPosition } = seededDraw();
    const listing = policy({ enabledActions: [SEED_CASCADE] });
    const actions = tournamentEngine.positionActions({
      policyDefinitions: listing,
      drawPosition,
      structureId,
      drawId,
    }).validActions as any[];
    expect(actions.map((action) => action.type)).toEqual([SEED_CASCADE]);
    const [cascade] = actions;
    expect(cascade.method).toEqual(SEED_CASCADE_METHOD);
    const result: any = (tournamentEngine as any)[cascade.method](cascade.payload);
    expect(result.success).toEqual(true);
  });

  it('under the default policy, is offered as before', () => {
    const { structureId, drawPosition } = seededDraw();
    expect(offeredTypes(structureId, drawPosition)).toContain(SEED_CASCADE);
    expect(offeredTypes(structureId, drawPosition, policy({ enabledActions: [] }))).toContain(SEED_CASCADE);
  });
});
