import { describeViolations, getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { topicConstants } from '@Constants/topicConstants';

// fixtures
import { POLICY_POSITION_ACTIONS_UNRESTRICTED } from '@Fixtures/policies/POLICY_POSITION_ACTIONS_UNRESTRICTED';
import {
  ALTERNATE_PARTICIPANT,
  ASSIGN_BYE,
  ASSIGN_PARTICIPANT,
  REMOVE_ASSIGNMENT,
  REMOVE_SEED,
  SWAP_PARTICIPANTS,
  WITHDRAW_PARTICIPANT,
} from '@Constants/positionActionConstants';

/**
 * A BYE BESIDE A BYE IS NOT OFFERED WHERE THE MATCHUP'S WINNER CROSSES A WINNER LINK. Found by randomized testing.
 *
 * Qualifier 1's winner goes to the Final and its loser to Qualifier 2; the Eliminator's winner goes to Qualifier 2
 * (`page-playoff.mdx`). `positionActions` offered a BYE at a Qualifier 1 seat whose opponent was already a BYE. That
 * makes a BYE-v-BYE matchUp with nobody to send on:
 *  - accepted, it left the Final seat Qualifier 1 owes empty for good, and once Qualifier 2 was decided the Final held a
 *    participant whose opponent could never arrive (STALLED_POSITION);
 *  - after the Eliminator was played, Qualifier 2 had no open seat for the second loser BYE, and the offer, submitted
 *    unchanged, was refused (ERR_EXISTING_POSITION_ASSIGNMENT), both as a replacement and at an emptied seat.
 * The same holds for the Eliminator, whose winner goes to Qualifier 2. Such a seat is not offered ASSIGN_BYE, and a
 * direct call is refused with CONTRADICTORY_POSITION_ACTION (`pagePlayoffDirectByeRefused.test.ts`).
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'page-playoff';
const TOPICS = Object.values(topicConstants);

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
  const [q1, eliminator] = tournamentEngine.getEvent({ drawId }).drawDefinition.structures;
  return {
    q1: q1.structureId,
    eliminator: eliminator.structureId,
    eliminatorMatchUp: eliminator.matchUps[0].matchUpId,
  };
}

type Draw = ReturnType<typeof freshDraw>;
type Step = (draw: Draw) => any;

const byeReplacement =
  (structure: 'q1' | 'eliminator', drawPosition: number): Step =>
  (draw) =>
    tournamentEngine.removeDrawPositionAssignment({
      structureId: draw[structure],
      replaceWithBye: true,
      drawPosition,
      drawId,
    });
const withdrawal =
  (drawPosition: number): Step =>
  ({ q1 }) =>
    tournamentEngine.withdrawParticipantAtDrawPosition({ structureId: q1, drawPosition, drawId });
const scoreEliminator =
  (winningSide: number): Step =>
  ({ eliminatorMatchUp }) =>
    tournamentEngine.setMatchUpStatus({ matchUpId: eliminatorMatchUp, outcome: { winningSide }, drawId });

const record = () => JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()));
const offered = (structureId: string, drawPosition: number, policyDefinitions?: any) =>
  (tournamentEngine.positionActions({ policyDefinitions, structureId, drawPosition, drawId }).validActions ??
    []) as any[];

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

/**
 * every positional action offered in the draw's structures (all of them, or those named), submitted unchanged from this
 * state, succeeds cleanly
 */
function expectEveryOfferSucceeds(label: string, policyDefinitions?: any, structureIds?: string[]) {
  const state = structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
  const before = issues();
  const { structures } = tournamentEngine.getEvent({ drawId }).drawDefinition;
  let submitted = 0;
  for (const { structureId, positionAssignments } of structures) {
    if (structureIds && !structureIds.includes(structureId)) continue;
    for (const { drawPosition } of positionAssignments) {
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

/** a direct call that is refused writes nothing and sends nothing */
function expectRefusedUnchanged(method: string, params: any, error: any) {
  const before = record();
  const notices: string[] = [];
  setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
  const result: any = (tournamentEngine as any)[method]({ ...params, drawId });
  setSubscriptions({ subscriptions: {} });
  expect(result.error).toEqual(error);
  expect(record()).toEqual(before);
  expect(notices).toEqual([]);
}

const prepare = (draw: Draw, steps: Step[]) => {
  for (const step of steps) expect(step(draw).error).toBeUndefined();
};

const types = (actions: any[]) => actions.map((action) => action.type);
const UNRESTRICTED = POLICY_POSITION_ACTIONS_UNRESTRICTED;

describe('a BYE at a seat whose opponent is a BYE, where the winner crosses a WINNER link', () => {
  it('is not offered at a Qualifier 1 seat beside a BYE placed by replacement, which would stall the Final', () => {
    const draw = freshDraw();
    prepare(draw, [byeReplacement('q1', 1)]);

    // the seat still holds its participant, and is offered everything else it was
    const actions = offered(draw.q1, 2);
    expect(types(actions)).not.toContain(ASSIGN_BYE);
    expect(types(actions)).toEqual(expect.arrayContaining([REMOVE_ASSIGNMENT, WITHDRAW_PARTICIPANT]));
    // the BYE's own seat is no target of a BYE either: it holds one
    expect(types(offered(draw.q1, 1))).not.toContain(ASSIGN_BYE);
    expect(expectEveryOfferSucceeds('Qualifier 1 beside a BYE')).toBeGreaterThan(0);
  });

  it('is not offered as a replacement once the Eliminator is played, and a direct call is refused unchanged', () => {
    const draw = freshDraw();
    prepare(draw, [scoreEliminator(1), byeReplacement('q1', 1)]);

    expect(types(offered(draw.q1, 2))).not.toContain(ASSIGN_BYE);
    expectRefusedUnchanged(
      'removeDrawPositionAssignment',
      { structureId: draw.q1, drawPosition: 2, replaceWithBye: true },
      CONTRADICTORY_POSITION_ACTION,
    );
    expect(expectEveryOfferSucceeds('after the Eliminator')).toBeGreaterThan(0);
  });

  it('is not offered at an emptied seat once the Eliminator is played, and a direct call is refused unchanged', () => {
    const draw = freshDraw();
    prepare(draw, [scoreEliminator(1), withdrawal(2), byeReplacement('q1', 1)]);

    const actions = offered(draw.q1, 2);
    expect(types(actions)).not.toContain(ASSIGN_BYE);
    expect(types(actions)).toContain(ASSIGN_PARTICIPANT);
    expectRefusedUnchanged(
      'assignDrawPositionBye',
      { structureId: draw.q1, drawPosition: 2, isPositionAction: true },
      CONTRADICTORY_POSITION_ACTION,
    );
    expect(expectEveryOfferSucceeds('an emptied seat')).toBeGreaterThan(0);
  });

  // the default policy offers positional actions in the first stage sequence only: the Eliminator is the second. Under
  // a policy that enables every structure, the seats of Qualifier 2 and the Final are reserved for the arrivals their
  // links owe, and are not walked here
  it('is not offered at an Eliminator seat beside a BYE, whose winner crosses to Qualifier 2', () => {
    const draw = freshDraw();
    prepare(draw, [byeReplacement('eliminator', 1)]);

    const actions = offered(draw.eliminator, 2, UNRESTRICTED);
    expect(types(actions)).not.toContain(ASSIGN_BYE);
    expect(types(actions)).toContain(REMOVE_ASSIGNMENT);
    const sources = [draw.q1, draw.eliminator];
    expect(expectEveryOfferSucceeds('Eliminator beside a BYE', UNRESTRICTED, sources)).toBeGreaterThan(0);
  });

  it('is still offered beside a participant, and succeeds', () => {
    const draw = freshDraw();
    for (const structureId of [draw.q1, draw.eliminator]) {
      for (const drawPosition of [1, 2]) {
        const actions = offered(structureId, drawPosition, UNRESTRICTED);
        expect(types(actions)).toContain(ASSIGN_BYE);
      }
    }
    expect(expectEveryOfferSucceeds('a fresh draw')).toBeGreaterThan(0);
    expect(expectEveryOfferSucceeds('a fresh draw', UNRESTRICTED, [draw.q1, draw.eliminator])).toBeGreaterThan(0);
  });
});
