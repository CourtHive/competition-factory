import { describeViolations, getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getTournamentRecord } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import {
  ALTERNATE_PARTICIPANT,
  ASSIGN_BYE,
  ASSIGN_PARTICIPANT,
  REMOVE_ASSIGNMENT,
  REMOVE_SEED,
  SWAP_PARTICIPANTS,
  WITHDRAW_PARTICIPANT,
} from '@Constants/positionActionConstants';

// fixtures
import { POLICY_POSITION_ACTIONS_UNRESTRICTED } from '@Fixtures/policies/POLICY_POSITION_ACTIONS_UNRESTRICTED';

/**
 * A SEAT RESERVED FOR AN ARRIVAL IS NOT OFFERED A BYE. Found by randomized testing.
 *
 * In a PAGE_PLAYOFF the seats of Qualifier 2 and the Final are owed by links: Qualifier 1's loser and the Eliminator's
 * winner go to Qualifier 2, and the winners of Qualifier 1 and Qualifier 2 go to the Final (`page-playoff.mdx`). Under
 * a policy that enables every structure (`POLICY_POSITION_ACTIONS_UNRESTRICTED`), `positionActions` offered ASSIGN_BYE
 * at those seats in a fresh draw, and the writer refused the offer sent unchanged with CONTRADICTORY_POSITION_ACTION
 * (`reservedSeatRefusal`). The offer is now gated on the writer's own rule.
 */

const drawId = 'page-playoff-reserved';
const UNRESTRICTED = POLICY_POSITION_ACTIONS_UNRESTRICTED;

function freshDraw() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawType: PAGE_PLAYOFF, drawSize: 4, participantsCount: 4, alternatesCount: 2, automated: true, drawId },
    ],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    nonRandom: 1,
    setState: true,
  });
  const { structures } = tournamentEngine.getEvent({ drawId }).drawDefinition;
  const [q1, eliminator, q2, final] = structures.map(({ structureId }) => structureId);
  return { q1, eliminator, q2, final, structureIds: [q1, eliminator, q2, final] };
}

const offered = (structureId: string, drawPosition: number, policyDefinitions?: any) =>
  (tournamentEngine.positionActions({ policyDefinitions, structureId, drawPosition, drawId }).validActions ??
    []) as any[];
const types = (actions: any[]) => actions.map((action) => action.type);
const seatsOf = (structureId: string): number[] =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.find((structure) => structure.structureId === structureId)
    .positionAssignments.map(({ drawPosition }) => drawPosition);

function issues(): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const { inconsistencies = [] } = tournamentEngine.getStructureInconsistencies({ drawId }) as any;
  const violations = getInvariantViolations({ matchUps, drawDefinition });
  return [
    ...inconsistencies.map((issue: any) => `${issue.issueType}|${issue.matchUpId ?? issue.structureId}`),
    ...(violations.length ? [describeViolations(violations)] : []),
  ];
}

/** the calls an offered action makes, one for each choice it offers, with its own payload */
function callsOf(action: any, drawPosition: number): any[] {
  const { payload } = action;
  if (action.type === SWAP_PARTICIPANTS)
    return action.availableAssignments.map((target: any) => ({
      ...payload,
      drawPositions: [drawPosition, target.drawPosition],
    }));
  if (action.type === ASSIGN_PARTICIPANT)
    return action.availableParticipantIds.map((participantId: string) => ({ ...payload, participantId }));
  if (action.type === ALTERNATE_PARTICIPANT)
    return action.availableAlternatesParticipantIds.map((alternateParticipantId: string) => ({
      ...payload,
      alternateParticipantId,
    }));
  if ([ASSIGN_BYE, REMOVE_ASSIGNMENT, WITHDRAW_PARTICIPANT, REMOVE_SEED].includes(action.type)) return [payload];
  return [];
}

/** every positional action offered in every structure, submitted unchanged from this state, succeeds cleanly */
function expectEveryOfferSucceeds(label: string, structureIds: string[], policyDefinitions?: any) {
  const state = structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
  const before = issues();
  let submitted = 0;
  for (const structureId of structureIds) {
    for (const drawPosition of seatsOf(structureId)) {
      for (const action of offered(structureId, drawPosition, policyDefinitions)) {
        for (const params of callsOf(action, drawPosition)) {
          const name = `${label}: ${action.type} at ${structureId}|${drawPosition} ${JSON.stringify(params)}`;
          const result: any = (tournamentEngine as any)[action.method](params);
          expect(result.error, name).toBeUndefined();
          expect(
            issues().filter((issue) => !before.includes(issue)),
            name,
          ).toEqual([]);
          tournamentEngine.setState(structuredClone(state));
          submitted += 1;
        }
      }
    }
  }
  return submitted;
}

describe('PAGE_PLAYOFF seats reserved for arrivals', () => {
  it('are not offered a BYE under a policy that enables every structure, and every offer succeeds', () => {
    const draw = freshDraw();
    for (const structureId of [draw.q2, draw.final]) {
      for (const drawPosition of seatsOf(structureId)) {
        expect(types(offered(structureId, drawPosition, UNRESTRICTED)), `${structureId}|${drawPosition}`).not.toContain(
          ASSIGN_BYE,
        );
      }
    }
    // the seats the first round fills are still offered a BYE
    for (const structureId of [draw.q1, draw.eliminator]) {
      for (const drawPosition of seatsOf(structureId)) {
        expect(types(offered(structureId, drawPosition, UNRESTRICTED))).toContain(ASSIGN_BYE);
      }
    }
    expect(expectEveryOfferSucceeds('a fresh draw, unrestricted', draw.structureIds, UNRESTRICTED)).toBeGreaterThan(0);
  });

  it('a direct BYE at a reserved seat is still refused by the writer', () => {
    const draw = freshDraw();
    for (const structureId of [draw.q2, draw.final]) {
      const [drawPosition] = seatsOf(structureId);
      const result: any = tournamentEngine.assignDrawPositionBye({
        isPositionAction: true,
        drawPosition,
        structureId,
        drawId,
      });
      expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    }
  });

  it('under the default policy, offers are unchanged: none in Qualifier 2 or the Final, and every offer succeeds', () => {
    const draw = freshDraw();
    for (const structureId of [draw.q2, draw.final]) {
      for (const drawPosition of seatsOf(structureId)) expect(offered(structureId, drawPosition)).toEqual([]);
    }
    for (const drawPosition of seatsOf(draw.q1)) expect(types(offered(draw.q1, drawPosition))).toContain(ASSIGN_BYE);
    expect(expectEveryOfferSucceeds('a fresh draw, default policy', draw.structureIds)).toBeGreaterThan(0);
  });
});
