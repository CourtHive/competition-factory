import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { MAIN, PAGE_PLAYOFF, QUALIFYING, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { INVALID_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';
import { BYE, DEFAULTED } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A SWAP LEAVES THE DRAW AS THE SAME SEATING REACHED BY PLACEMENT WOULD.
 *
 * Found by randomized testing, each call accepted and leaving the draw inconsistent:
 *  - a round robin swap called with a GROUP's structureId (the group, not its container) was swapped as an
 *    elimination structure: a BYE moved onto an empty seat took drawPositions out of the group's later matchUps, and
 *    the new BYE's matchUp stayed TO_BE_PLAYED (`TO_BE_PLAYED_BESIDE_BYE`);
 *  - a PAGE_PLAYOFF Qualifier 1 participant swapped with its BYE was taken out of the Final and never sent back there
 *    (`BYE_ADVANCEMENT_MISSING_ACROSS_LINK`, `STALLED_POSITION`);
 *  - a participant swapped onto a reserved qualifier seat whose opponent had been defaulted held the win in round 1
 *    and never reached round 2 (`WINNER_NOT_ADVANCED`).
 *
 * Every call here is offered by `positionActions` or `matchUpActions` (or is the group-id form of an offered swap),
 * and after each one the draw is checked by the engine's checker and the harness invariants.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'swap-settles';

const recordNow = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
const structures = () => tournamentEngine.getEvent({ drawId }).drawDefinition.structures;
const swap = (structureId: string, drawPositions: number[]) =>
  tournamentEngine.swapDrawPositionAssignments({ drawPositions, structureId, drawId });

/** the draw's issues: the engine's checker and the harness invariants */
function issues(): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { inconsistencies = [] } = tournamentEngine.getStructureInconsistencies({ drawId }) as any;
  const drawIssues = (tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).filter(
    (issue: any) => issue.severity === 'error',
  );
  return [
    ...inconsistencies.map((issue: any) => `${issue.issueType}|${issue.matchUpId ?? issue.structureId}`),
    ...drawIssues.map((issue: any) => `${issue.code ?? issue.issueType}|${issue.matchUpId ?? issue.structureId}`),
    ...getInvariantViolations({ matchUps: drawMatchUps(), drawDefinition }).map(
      (v) => `${v.rule}|${v.matchUpId ?? v.structureId}`,
    ),
  ];
}

/** the call succeeds and the draw is clean afterwards */
function expectClean(result: any) {
  expect(result.error).toBeUndefined();
  expect(result.success).toEqual(true);
  expect(issues()).toEqual([]);
}

/** the drawPositions `positionActions` offers to swap with `drawPosition` */
function offeredSwaps(structureId: string, drawPosition: number): number[] {
  const { validActions } = tournamentEngine.positionActions({ drawPosition, structureId, drawId });
  const action = validActions.find(({ type }: any) => type === SWAP_PARTICIPANTS);
  return (action?.availableAssignments ?? []).map((assignment: any) => assignment.drawPosition);
}

/** the call is refused, writes nothing and sends no notices */
function expectRefusedUnchanged(call: () => any, error: any) {
  const before = recordNow();
  const notices: string[] = [];
  const subscriptions = Object.fromEntries(
    Object.values(topicConstants).map((topic) => [topic, () => notices.push(topic)]),
  );
  setSubscriptions({ subscriptions });
  const result = call();
  setSubscriptions({ subscriptions: {} });
  expect(result.error).toEqual(error);
  expect(recordNow()).toEqual(before);
  expect(notices).toEqual([]);
}

describe('ROUND_ROBIN: a swap called with a group structureId is swapped through the container', () => {
  /** two groups of 4 with 6 participants: one BYE in each group; group 1 then has one of its seats emptied */
  function roundRobin() {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: ROUND_ROBIN, drawSize: 8, participantsCount: 6, drawId }],
      nonRandom: 106,
      setState: true,
    });
    const [container] = structures();
    const [group, otherGroup] = container.structures;
    const seats = group.positionAssignments;
    const byeSeat = seats.find((assignment: any) => assignment.bye).drawPosition;
    const [emptied, occupied] = seats
      .filter((assignment: any) => assignment.participantId)
      .map((assignment: any) => assignment.drawPosition);
    const removed: any = tournamentEngine.removeDrawPositionAssignment({
      structureId: container.structureId,
      drawPosition: emptied,
      drawId,
    });
    expectClean(removed);
    const otherSeat = otherGroup.positionAssignments[0].drawPosition;
    return { container, group, byeSeat, emptied, occupied, otherSeat };
  }

  /** every group matchUp keeps both its drawPositions, and is a BYE exactly when one of them is */
  function groupsAgreeWithTheirSeats() {
    const [container] = structures();
    const seat = Object.fromEntries(
      container.structures
        .flatMap((group: any) => group.positionAssignments)
        .map((assignment: any) => [assignment.drawPosition, assignment]),
    );
    for (const matchUp of drawMatchUps()) {
      expect(matchUp.drawPositions.filter(Boolean).length).toEqual(2);
      const hasBye = matchUp.drawPositions.some((drawPosition: number) => seat[drawPosition]?.bye);
      expect(matchUp.matchUpStatus === BYE).toEqual(hasBye);
    }
  }

  it('a BYE swapped with an empty seat', () => {
    // not offered (a BYE is offered only seats that hold something), and accepted (draws-governor.md)
    const { group, byeSeat, emptied } = roundRobin();
    expectClean(swap(group.structureId, [byeSeat, emptied]));
    groupsAgreeWithTheirSeats();
    const seats = structures()[0].structures[0].positionAssignments;
    expect(seats.find((assignment: any) => assignment.drawPosition === emptied).bye).toEqual(true);
    expect(seats.find((assignment: any) => assignment.drawPosition === byeSeat).bye).toBeUndefined();
  });

  it('gives the same draw as the swap called with the container structureId', () => {
    const { container, group, byeSeat, emptied } = roundRobin();
    const start = tournamentEngine.getTournament().tournamentRecord;
    const seating = () =>
      structures()[0].structures.map((g: any) => ({
        positionAssignments: g.positionAssignments,
        matchUps: g.matchUps.map(({ drawPositions, matchUpStatus }: any) => ({ drawPositions, matchUpStatus })),
      }));

    expectClean(swap(container.structureId, [byeSeat, emptied]));
    const throughContainer = seating();
    tournamentEngine.setState(start);
    expectClean(swap(group.structureId, [byeSeat, emptied]));
    expect(seating()).toEqual(throughContainer);
  });

  it('a participant swapped with a BYE, and with an empty seat', () => {
    const { group, byeSeat, emptied, occupied } = roundRobin();
    expectClean(swap(group.structureId, [occupied, byeSeat]));
    groupsAgreeWithTheirSeats();
    expectClean(swap(group.structureId, [byeSeat, emptied]));
    groupsAgreeWithTheirSeats();
  });

  it('a seat of another group is not a seat of the group, and is refused', () => {
    const { group, byeSeat, otherSeat } = roundRobin();
    expectRefusedUnchanged(() => swap(group.structureId, [byeSeat, otherSeat]), INVALID_DRAW_POSITION);
  });
});

describe('PAGE_PLAYOFF: a Qualifier 1 participant swapped with its BYE stays in the Final', () => {
  function pagePlayoff() {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { drawType: PAGE_PLAYOFF, drawSize: 4, participantsCount: 4, alternatesCount: 2, automated: true, drawId },
      ],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
      nonRandom: 1774,
      setState: true,
    });
    const [q1, eliminator] = structures();
    // Qualifier 1's seat 1 is replaced with a BYE, as offered: its seat 2 crosses to the Final
    const { validActions } = tournamentEngine.positionActions({ structureId: q1.structureId, drawPosition: 1, drawId });
    expect(validActions.map(({ type }: any) => type)).toContain('BYE');
    expectClean(
      tournamentEngine.removeDrawPositionAssignment({
        structureId: q1.structureId,
        replaceWithBye: true,
        drawPosition: 1,
        drawId,
      }),
    );
    const crossed = q1.positionAssignments.find((assignment: any) => assignment.drawPosition === 2).participantId;
    return { q1, eliminator: eliminator.matchUps[0].matchUpId, crossed };
  }

  const finalists = () => {
    const final = drawMatchUps().find((matchUp: any) => matchUp.structureName === 'Final');
    return final.sides.map((side: any) => side.participantId).filter(Boolean);
  };

  it('with the Eliminator played', () => {
    const { q1, eliminator, crossed } = pagePlayoff();
    expectClean(tournamentEngine.setMatchUpStatus({ matchUpId: eliminator, outcome: { winningSide: 2 }, drawId }));
    expect(finalists()).toContain(crossed);

    expect(offeredSwaps(q1.structureId, 1)).toContain(2);
    expectClean(swap(q1.structureId, [1, 2]));
    expect(finalists()).toContain(crossed);
    const seats = structures()[0].positionAssignments;
    expect(seats.find((assignment: any) => assignment.drawPosition === 1).participantId).toEqual(crossed);
    expect(seats.find((assignment: any) => assignment.drawPosition === 2).bye).toEqual(true);
  });

  it('with the Eliminator unplayed, and swapped back', () => {
    const { q1, crossed } = pagePlayoff();
    expectClean(swap(q1.structureId, [1, 2]));
    expect(finalists()).toEqual([crossed]);
    expectClean(swap(q1.structureId, [2, 1]));
    expect(finalists()).toEqual([crossed]);
  });
});

describe('SINGLE_ELIMINATION with qualifying: a participant swapped onto a seat its matchUp has decided for it', () => {
  /** MAIN of 8 with 5 direct entries, a BYE at 2, and seats reserved for 2 qualifiers */
  function qualifyingDraw() {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          qualifyingProfiles: [{ structureProfiles: [{ stageSequence: 1, drawSize: 4, qualifyingPositions: 2 }] }],
          participantsCount: 5,
          drawSize: 8,
          drawId,
        },
      ],
      completeAllMatchUps: false,
      nonRandom: 1,
      setState: true,
    });
    const main = structures().find((structure: any) => structure.stage === MAIN);
    const kind = (drawPosition: number) => {
      const seat = main.positionAssignments.find((assignment: any) => assignment.drawPosition === drawPosition);
      return (seat.bye && 'B') || (seat.participantId && 'P') || (seat.qualifier && 'Q') || 'E';
    };
    expect([1, 2, 3, 4, 5, 6].map(kind).join('')).toEqual('PBPPQQ');
    // a reserved seat is moved opposite a participant, and that participant is defaulted, as offered
    expectClean(swap(main.structureId, [4, 6]));
    const roundOneTwo = drawMatchUps().find(
      (matchUp: any) => matchUp.stage === MAIN && matchUp.roundNumber === 1 && matchUp.roundPosition === 2,
    );
    const qualifyingMatchUps = drawMatchUps().filter((matchUp: any) => matchUp.stage === QUALIFYING);
    for (const { matchUpId } of qualifyingMatchUps) {
      expectClean(tournamentEngine.setMatchUpStatus({ outcome: { winningSide: 1 }, matchUpId, drawId }));
    }
    const { validActions } = tournamentEngine.matchUpActions({ matchUpId: roundOneTwo.matchUpId, drawId });
    expect(validActions.map(({ type }: any) => type)).toContain('EXIT');
    expectClean(
      tournamentEngine.setMatchUpStatus({
        outcome: { winningSide: 2, matchUpStatus: DEFAULTED },
        matchUpId: roundOneTwo.matchUpId,
        drawId,
      }),
    );
    return { main, beside: main.positionAssignments[0].participantId };
  }

  const roundTwo = () =>
    drawMatchUps()
      .filter((matchUp: any) => matchUp.stage === MAIN && matchUp.roundNumber === 2 && matchUp.roundPosition === 1)
      .map((matchUp: any) => ({
        drawPositions: matchUp.drawPositions.filter(Boolean),
        participantIds: matchUp.sides.map((side: any) => side.participantId).filter(Boolean),
      }))[0];

  it('the participant beside the BYE swapped onto the reserved seat with the win goes on to round 2', () => {
    const { main, beside } = qualifyingDraw();
    expect(roundTwo()).toEqual({ drawPositions: [1], participantIds: [beside] });

    expect(offeredSwaps(main.structureId, 1)).toContain(4);
    expectClean(swap(main.structureId, [1, 4]));
    // the reservation now stands beside the BYE, and the participant has the default's win
    expect(roundTwo()).toEqual({ drawPositions: [1, 4], participantIds: [beside] });
  });

  it('as a qualifier placed on that seat does', () => {
    const { main } = qualifyingDraw();
    const { validActions } = tournamentEngine.positionActions({
      structureId: main.structureId,
      drawPosition: 4,
      drawId,
    });
    const action = validActions.find(({ type }: any) => type === 'QUALIFIER');
    const [qualifyingParticipantId] = action.qualifyingParticipantIds;
    expectClean(tournamentEngine[action.method]({ ...action.payload, qualifyingParticipantId }));
    expect(roundTwo().drawPositions).toEqual([1, 4]);
    expect(roundTwo().participantIds).toContain(qualifyingParticipantId);
  });
});
