import { describeViolations, getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { PAGE_PLAYOFF, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A DIRECT BYE BESIDE A BYE, WHERE THE MATCHUP'S WINNER CROSSES A WINNER LINK, IS REFUSED. Found by randomized testing.
 *
 * `positionActions` does not offer a BYE at a Qualifier 1 or Eliminator seat of a PAGE_PLAYOFF whose opponent is
 * already a BYE (`pagePlayoffByeBesideByeOffer.test.ts`): a matchUp of two BYEs has nobody to send across its WINNER
 * link. A direct call was still accepted. `removeDrawPositionAssignment({ replaceWithBye: true })` beside a BYE in
 * Qualifier 1 left the Final holding the Qualifier 2 winner with no opponent to come (STALLED_POSITION).
 *
 * Every writer that can place that BYE now refuses it with CONTRADICTORY_POSITION_ACTION, writing nothing and sending
 * no notices: `assignDrawPositionBye`, `assignDrawPosition` with `bye`, `removeDrawPositionAssignment` and
 * `withdrawParticipantAtDrawPosition` with `replaceWithBye`, `setPositionAssignments`, and a swap that moves a BYE
 * beside a BYE. `context.byeBesideBye` names the BYE already there. The same calls beside a participant succeed.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'page-playoff';
const TOPICS = Object.values(topicConstants);

function freshDraw() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: PAGE_PLAYOFF, drawSize: 4, participantsCount: 4, automated: true, drawId }],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    nonRandom: 1,
    setState: true,
  });
  const [q1, eliminator] = tournamentEngine.getEvent({ drawId }).drawDefinition.structures;
  return { q1: q1.structureId, eliminator: eliminator.structureId };
}

type Draw = ReturnType<typeof freshDraw>;
type Seat = 'q1' | 'eliminator';

const record = () => JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()));
const assignments = (structureId: string) =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.find((structure) => structure.structureId === structureId).positionAssignments;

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

/** a direct call that is refused names the BYE already beside the seat, writes nothing and sends nothing */
function expectRefusedUnchanged(method: string, params: any, byeDrawPosition: number) {
  const before = record();
  const notices: string[] = [];
  setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
  const result: any = (tournamentEngine as any)[method]({ drawId, ...params });
  setSubscriptions({ subscriptions: {} });
  expect(result.error, method).toEqual(CONTRADICTORY_POSITION_ACTION);
  expect(result.context?.byeBesideBye?.drawPosition, method).toEqual(byeDrawPosition);
  expect(record(), method).toEqual(before);
  expect(notices, method).toEqual([]);
  expect(issues(), method).toEqual([]);
}

/** a direct call that is accepted leaves the draw clean */
function expectAcceptedClean(method: string, params: any) {
  const result: any = (tournamentEngine as any)[method]({ drawId, ...params });
  expect(result.error, method).toBeUndefined();
  expect(issues(), method).toEqual([]);
}

const ok = (result: any) => expect(result.error).toBeUndefined();
const byeAt = (draw: Draw, seat: Seat, drawPosition: number) =>
  ok(
    tournamentEngine.removeDrawPositionAssignment({
      structureId: draw[seat],
      replaceWithBye: true,
      drawPosition,
      drawId,
    }),
  );
const emptied = (draw: Draw, seat: Seat, drawPosition: number) =>
  ok(tournamentEngine.withdrawParticipantAtDrawPosition({ structureId: draw[seat], drawPosition, drawId }));

describe('a direct BYE beside a BYE in a PAGE_PLAYOFF is refused', () => {
  it.each<Seat>(['q1', 'eliminator'])('replacing the %s participant beside a BYE', (seat) => {
    const draw = freshDraw();
    byeAt(draw, seat, 1);
    const structureId = draw[seat];
    const params = { structureId, drawPosition: 2, replaceWithBye: true };
    expectRefusedUnchanged('removeDrawPositionAssignment', params, 1);
    expectRefusedUnchanged('withdrawParticipantAtDrawPosition', params, 1);
    expectRefusedUnchanged('removeDrawPositionAssignment', { ...params, entryStatus: 'WITHDRAWN' }, 1);
  });

  it.each<Seat>(['q1', 'eliminator'])('placing a BYE at an emptied %s seat beside a BYE', (seat) => {
    const draw = freshDraw();
    byeAt(draw, seat, 1);
    emptied(draw, seat, 2);
    const structureId = draw[seat];
    expectRefusedUnchanged('assignDrawPositionBye', { structureId, drawPosition: 2 }, 1);
    expectRefusedUnchanged('assignDrawPositionBye', { structureId, drawPosition: 2, isPositionAction: true }, 1);
    expectRefusedUnchanged('assignDrawPosition', { structureId, drawPosition: 2, bye: true }, 1);
    const structurePositionAssignments = [
      {
        structureId,
        positionAssignments: [
          { drawPosition: 1, bye: true },
          { drawPosition: 2, bye: true },
        ],
      },
    ];
    expectRefusedUnchanged('setPositionAssignments', { structurePositionAssignments }, 1);
  });

  it('placing two BYEs at once in Qualifier 1', () => {
    const draw = freshDraw();
    emptied(draw, 'q1', 1);
    emptied(draw, 'q1', 2);
    const structurePositionAssignments = [
      {
        structureId: draw.q1,
        positionAssignments: [
          { drawPosition: 1, bye: true },
          { drawPosition: 2, bye: true },
        ],
      },
    ];
    expectRefusedUnchanged('setPositionAssignments', { structurePositionAssignments }, 2);
  });
});

describe('the same calls beside a participant succeed', () => {
  it.each<Seat>(['q1', 'eliminator'])('replacing a %s participant with a BYE', (seat) => {
    const draw = freshDraw();
    expectAcceptedClean('removeDrawPositionAssignment', {
      structureId: draw[seat],
      drawPosition: 1,
      replaceWithBye: true,
    });
    expect(assignments(draw[seat]).find((assignment) => assignment.drawPosition === 1).bye).toEqual(true);
  });

  it.each<Seat>(['q1', 'eliminator'])('withdrawing a %s participant for a BYE', (seat) => {
    const draw = freshDraw();
    const params = { structureId: draw[seat], drawPosition: 2, replaceWithBye: true };
    expectAcceptedClean('withdrawParticipantAtDrawPosition', params);
  });

  it.each<Seat>(['q1', 'eliminator'])('placing a BYE at an emptied %s seat', (seat) => {
    const draw = freshDraw();
    emptied(draw, seat, 2);
    expectAcceptedClean('assignDrawPositionBye', { structureId: draw[seat], drawPosition: 2, isPositionAction: true });
  });

  it('placing a BYE by assignDrawPosition at an emptied Qualifier 1 seat', () => {
    const draw = freshDraw();
    emptied(draw, 'q1', 2);
    expectAcceptedClean('assignDrawPosition', { structureId: draw.q1, drawPosition: 2, bye: true });
  });

  it('placing a BYE beside a participant by setPositionAssignments', () => {
    const draw = freshDraw();
    const participantId = assignments(draw.q1).find((assignment) => assignment.drawPosition === 2).participantId;
    emptied(draw, 'q1', 1);
    const structurePositionAssignments = [
      {
        structureId: draw.q1,
        positionAssignments: [
          { drawPosition: 1, bye: true },
          { drawPosition: 2, participantId },
        ],
      },
    ];
    expectAcceptedClean('setPositionAssignments', { structurePositionAssignments });
    expect(assignments(draw.q1).find((assignment) => assignment.drawPosition === 1).bye).toEqual(true);
    // the participant the BYE advances crosses the WINNER link into the Final, as `assignDrawPositionBye` sends them
    const final = tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.find((matchUp) => matchUp.structureName === 'Final');
    expect(final.sides.some((side) => side.participantId === participantId)).toEqual(true);
  });

  it('a BYE in the Eliminator beside a BYE in Qualifier 1: the two are not in one matchUp', () => {
    const draw = freshDraw();
    byeAt(draw, 'q1', 1);
    expectAcceptedClean('removeDrawPositionAssignment', {
      structureId: draw.eliminator,
      replaceWithBye: true,
      drawPosition: 2,
    });
  });
});

describe('a swap that moves a BYE beside a BYE across a WINNER link', () => {
  const qualifyingDrawId = 'qualifying';

  /** one qualifying round of two matchUps, each sending its winner across the WINNER link to the main draw */
  function qualifyingDraw() {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawSize: 8,
          drawId: qualifyingDrawId,
          qualifyingProfiles: [
            { structureProfiles: [{ stageSequence: 1, drawSize: 4, qualifyingPositions: 2, participantsCount: 4 }] },
          ],
        },
      ],
      nonRandom: 1,
      setState: true,
    });
    const { structures } = tournamentEngine.getEvent({ drawId: qualifyingDrawId }).drawDefinition;
    const structureId = structures.find((structure) => structure.stage === QUALIFYING).structureId;
    ok(
      tournamentEngine.removeDrawPositionAssignment({
        drawId: qualifyingDrawId,
        replaceWithBye: true,
        drawPosition: 1,
        structureId,
      }),
    );
    return structureId;
  }

  const swapTargets = (structureId: string, drawPosition: number) =>
    tournamentEngine
      .positionActions({ drawId: qualifyingDrawId, structureId, drawPosition })
      .validActions?.find((action) => action.type === SWAP_PARTICIPANTS)
      ?.availableAssignments.map((assignment) => assignment.drawPosition);

  it('is refused, writing nothing, and not offered', () => {
    const structureId = qualifyingDraw();
    ok(
      tournamentEngine.removeDrawPositionAssignment({
        drawId: qualifyingDrawId,
        replaceWithBye: true,
        drawPosition: 3,
        structureId,
      }),
    );

    // the BYE at 1 swapped with the participant at 4 would meet the BYE at 3
    expect(swapTargets(structureId, 1)).toEqual([2]);
    const before = record();
    const notices: string[] = [];
    setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
    const result: any = tournamentEngine.swapDrawPositionAssignments({
      drawId: qualifyingDrawId,
      drawPositions: [1, 4],
      structureId,
    });
    setSubscriptions({ subscriptions: {} });
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(result.context.byeBesideBye).toMatchObject({ structureId, drawPosition: 3, roundNumber: 1 });
    expect(record()).toEqual(before);
    expect(notices).toEqual([]);
  });

  it('is accepted beside a participant, and offered', () => {
    const structureId = qualifyingDraw();
    expect(swapTargets(structureId, 1)).toEqual(expect.arrayContaining([3, 4]));
    const result: any = tournamentEngine.swapDrawPositionAssignments({
      drawId: qualifyingDrawId,
      drawPositions: [1, 4],
      structureId,
    });
    expect(result.error).toBeUndefined();
    const { valid } = tournamentEngine.getStructureInconsistencies({ drawId: qualifyingDrawId }) as any;
    expect(valid).toEqual(true);
  });
});
