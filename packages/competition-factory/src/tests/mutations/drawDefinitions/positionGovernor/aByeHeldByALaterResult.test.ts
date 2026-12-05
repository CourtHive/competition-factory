import { deleteNotices, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { CONTRADICTORY_POSITION_ACTION, DRAW_POSITION_ACTIVE } from '@Constants/errorConditionConstants';
import { BYE, COMPLETED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';
import {
  ALTERNATE_PARTICIPANT,
  ASSIGN_BYE,
  ASSIGN_PARTICIPANT,
  LUCKY_PARTICIPANT,
  REMOVE_ASSIGNMENT,
  SWAP_PARTICIPANTS,
} from '@Constants/positionActionConstants';

/**
 * A BYE WHOSE OPPONENT HAS PLAYED ON FROM IT IS HELD (found by randomized testing).
 *
 * A BYE wins nothing, so its seat was exempt from the active-position refusal: clearing it takes back its opponent's
 * advancement. That held only while the advancement was all there was. Once the opponent had a result since the BYE, a
 * placement nobody was offered (a participant, an alternate, a removal) un-decided it: a completed second round went
 * back to TO_BE_PLAYED, and no check reported it.
 *
 * Every direct write that would clear or replace such a BYE is refused with ERR_ACTIVE_DRAW_POSITION, writing and
 * announcing nothing, and positionActions offers nothing at the seat. Before any later result the BYE is replaced as
 * before.
 */

const drawId = 'd';
const SWAP = 'swapDrawPositionAssignments';
const record = () => Object.values(getTournamentRecords())[0] as any;
const structureId = () => record().events[0].drawDefinitions[0].structures[0].structureId;
const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const matchUpOf = (matchUpId: string) => drawMatchUps().find((matchUp: any) => matchUp.matchUpId === matchUpId);
const sideOf = (matchUp: any, participantId: string) =>
  matchUp.sides.find((side: any) => side.participantId === participantId)?.sideNumber;

function issues(): string[] {
  const structure: any = tournamentEngine.getStructureInconsistencies({ drawId });
  const draw: any = tournamentEngine.getDrawInconsistencies({ drawId });
  return [
    ...(structure.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...(draw.inconsistencies ?? []).map((issue: any) => issue.issueType),
  ];
}

function unplacedParticipantIds(): string[] {
  const placed = new Set(
    drawMatchUps().flatMap((matchUp: any) => matchUp.sides.map((side: any) => side.participantId)),
  );
  return tournamentEngine
    .getParticipants()
    .participants.map((participant: any) => participant.participantId)
    .filter((participantId: string) => !placed.has(participantId));
}

type Held = {
  byeDrawPosition: number;
  opponentId: string;
  secondRoundId: string;
  /** a seat in the other half of the draw, holding a participant who has not played */
  otherDrawPosition: number;
  /** the loser of the first round matchUp beside the BYE's, when it was played */
  loserId?: string;
};

/**
 * SINGLE_ELIMINATION 8 with one BYE. `later`: what the BYE's opponent has in round 2 — a win, a WALKOVER recorded
 * against them before their opponent arrived, or nothing.
 */
function byeInTheDraw(later: 'won' | 'walkover' | 'none'): Held {
  setSubscriptions({ subscriptions: {} });
  const generated: any = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 12 },
    drawProfiles: [{ drawSize: 8, participantsCount: 7, alternatesCount: 2, drawId }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.drawIds).toEqual([drawId]);

  const byeMatchUp = drawMatchUps().find((matchUp: any) => matchUp.matchUpStatus === BYE);
  const byeDrawPosition = byeMatchUp.sides.find((side: any) => side.bye).drawPosition;
  const opponentId = byeMatchUp.sides.find((side: any) => side.participantId).participantId;
  const secondRound = drawMatchUps().find(
    (matchUp: any) =>
      matchUp.roundNumber === 2 && matchUp.drawPositions.includes(byeDrawPosition + (byeDrawPosition % 2 ? 1 : -1)),
  );
  const beside = drawMatchUps().find(
    (matchUp: any) =>
      matchUp.roundNumber === 1 &&
      matchUp.matchUpId !== byeMatchUp.matchUpId &&
      Math.ceil(matchUp.roundPosition / 2) === Math.ceil(byeMatchUp.roundPosition / 2),
  );
  const otherHalf = byeDrawPosition <= 4 ? 8 : 1;

  let loserId: string | undefined;
  if (later === 'won') {
    let result: any = tournamentEngine.setMatchUpStatus({
      matchUpId: beside.matchUpId,
      outcome: { winningSide: 1 },
      drawId,
    });
    expect(result.success).toEqual(true);
    loserId = matchUpOf(beside.matchUpId).sides.find((side: any) => side.sideNumber === 2).participantId;
    result = tournamentEngine.setMatchUpStatus({
      outcome: { winningSide: sideOf(matchUpOf(secondRound.matchUpId), opponentId) },
      matchUpId: secondRound.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(matchUpOf(secondRound.matchUpId).matchUpStatus).toEqual(COMPLETED);
  } else if (later === 'walkover') {
    const result: any = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: WALKOVER, winningSide: 3 - sideOf(matchUpOf(secondRound.matchUpId), opponentId) },
      matchUpId: secondRound.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(matchUpOf(secondRound.matchUpId).matchUpStatus).toEqual(WALKOVER);
  }
  expect(issues()).toEqual([]);

  return { byeDrawPosition, opponentId, secondRoundId: secondRound.matchUpId, otherDrawPosition: otherHalf, loserId };
}

/**
 * the call is refused, writes nothing and announces nothing: with ERR_ACTIVE_DRAW_POSITION, or for a swap the
 * CONTRADICTORY_POSITION_ACTION that names the result to clear first, where the swap already read it so
 */
function expectRefused(method: string, params: any) {
  const before = structuredClone(record());
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      (Object.values(topicConstants) as string[]).map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach(() => notices.push(topic)),
      ]),
    ),
  });
  const result: any = (tournamentEngine as any)[method]({ structureId: structureId(), drawId, ...params });
  setSubscriptions({ subscriptions: {} });

  const codes = [DRAW_POSITION_ACTIVE.code, ...(method === SWAP ? [CONTRADICTORY_POSITION_ACTION.code] : [])];
  expect([method, codes.includes(result.error?.code)]).toEqual([method, true]);
  expect(record()).toEqual(before);
  expect(notices).toEqual([]);
  expect(issues()).toEqual([]);
}

function expectNothingOffered(held: Held) {
  const offered = tournamentEngine
    .positionActions({ drawId, structureId: structureId(), drawPosition: held.byeDrawPosition })
    .validActions?.map((action: any) => action.type);
  for (const type of [
    ASSIGN_PARTICIPANT,
    ALTERNATE_PARTICIPANT,
    LUCKY_PARTICIPANT,
    REMOVE_ASSIGNMENT,
    SWAP_PARTICIPANTS,
  ])
    expect(offered).not.toContain(type);

  // nor is the BYE offered to a swap from elsewhere
  const swap = tournamentEngine
    .positionActions({ drawId, structureId: structureId(), drawPosition: held.otherDrawPosition })
    .validActions?.find((action: any) => action.type === SWAP_PARTICIPANTS);
  const swappable = (swap?.availableAssignments ?? []).map((assignment: any) => assignment.drawPosition);
  expect(swappable).not.toContain(held.byeDrawPosition);
}

/** every seat as recorded, the BYE replaced by `participantId` */
function payloadReplacingTheBye(held: Held, participantId: string) {
  const assignments = record().events[0].drawDefinitions[0].structures[0].positionAssignments.map(
    (assignment: any) => ({ ...assignment }),
  );
  const seat = assignments.find((assignment: any) => assignment.drawPosition === held.byeDrawPosition);
  delete seat.bye;
  seat.participantId = participantId;
  return [{ structureId: structureId(), positionAssignments: assignments }];
}

function expectTheByeHeld(held: Held) {
  expectNothingOffered(held);
  const drawPosition = held.byeDrawPosition;
  const calls: [string, any][] = [
    ['assignDrawPosition', { drawPosition, participantId: unplacedParticipantIds()[0] }],
    ['assignDrawPosition', { drawPosition, qualifier: true }],
    ['alternateDrawPositionAssignment', { drawPosition, alternateParticipantId: unplacedParticipantIds()[0] }],
    ['qualifierDrawPositionAssignment', { drawPosition, qualifyingParticipantId: unplacedParticipantIds()[0] }],
    ['removeDrawPositionAssignment', { drawPosition }],
    ['removeDrawPositionAssignment', { drawPosition, replaceWithBye: true }],
    ['swapDrawPositionAssignments', { drawPositions: [drawPosition, held.otherDrawPosition] }],
    [
      'setPositionAssignments',
      { structurePositionAssignments: payloadReplacingTheBye(held, unplacedParticipantIds()[0]) },
    ],
  ];
  if (held.loserId)
    calls.push(['luckyLoserDrawPositionAssignment', { drawPosition, luckyLoserParticipantId: held.loserId }]);
  for (const [method, params] of calls) expectRefused(method, params);
}

describe('a BYE whose opponent has played on from it', () => {
  it('is held once the opponent has won the next round', () => {
    const held = byeInTheDraw('won');
    expectTheByeHeld(held);
    expect(matchUpOf(held.secondRoundId).matchUpStatus).toEqual(COMPLETED);
  });

  it('is held once a WALKOVER is recorded against the opponent in the next round', () => {
    const held = byeInTheDraw('walkover');
    expectTheByeHeld(held);
    expect(matchUpOf(held.secondRoundId).matchUpStatus).toEqual(WALKOVER);
  });

  it('a BYE placed on the BYE changes nothing', () => {
    const held = byeInTheDraw('won');
    const before = structuredClone(record());
    const result: any = tournamentEngine.assignDrawPositionBye({
      drawPosition: held.byeDrawPosition,
      structureId: structureId(),
      drawId,
    });
    expect(result.error).toBeUndefined();
    expect(record()).toEqual(before);
  });
});

describe('a BYE whose opponent has no result since it', () => {
  it('is replaced by an alternate, as before', () => {
    const held = byeInTheDraw('none');
    const offered = tournamentEngine
      .positionActions({ drawId, structureId: structureId(), drawPosition: held.byeDrawPosition })
      .validActions?.find((action: any) => action.type === ALTERNATE_PARTICIPANT);
    const alternateParticipantId = offered?.availableAlternatesParticipantIds?.[0];
    expect(alternateParticipantId).toBeDefined();

    const result: any = tournamentEngine.alternateDrawPositionAssignment({
      drawPosition: held.byeDrawPosition,
      structureId: structureId(),
      alternateParticipantId,
      drawId,
    });
    expect(result.success).toEqual(true);
    const secondRound = matchUpOf(held.secondRoundId);
    expect(secondRound.matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(secondRound.sides.some((side: any) => side.participantId === held.opponentId)).toEqual(false);
    expect(issues()).toEqual([]);
  });

  it('is replaced by a participant placed directly, as before', () => {
    const held = byeInTheDraw('none');
    const result: any = tournamentEngine.assignDrawPosition({
      participantId: unplacedParticipantIds()[0],
      drawPosition: held.byeDrawPosition,
      structureId: structureId(),
      drawId,
    });
    expect(result.success).toEqual(true);
    const secondRound = matchUpOf(held.secondRoundId);
    expect(secondRound.sides.some((side: any) => side.participantId === held.opponentId)).toEqual(false);
    expect(issues()).toEqual([]);
  });

  it('is removed, as before', () => {
    const held = byeInTheDraw('none');
    const result: any = tournamentEngine.removeDrawPositionAssignment({
      drawPosition: held.byeDrawPosition,
      structureId: structureId(),
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(issues()).toEqual([]);
  });
});

/**
 * Feed-in, consolation and double elimination draws, every matchUp completed: each BYE whose opponent played on from it,
 * in its own structure or after being fed on to another, is held, in the main draw and in the consolation structures
 * whose fed seats hold BYEs.
 */
describe.each([
  [FEED_IN_CHAMPIONSHIP, 16],
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 16],
  [FIRST_MATCH_LOSER_CONSOLATION, 16],
  [DOUBLE_ELIMINATION, 16],
  [CURTIS_CONSOLATION, 32],
])('%s %s, every matchUp completed', (drawType, drawSize) => {
  it('holds every BYE whose opponent has played on', () => {
    setSubscriptions({ subscriptions: {} });
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ participantsCount: drawSize - 3, drawType, drawSize, drawId }],
      participantsProfile: { participantsCount: drawSize + 4 },
      completeAllMatchUps: true,
      nonRandom: 1,
      setState: true,
    });
    expect(issues()).toEqual([]);

    const byes = drawMatchUps()
      .filter((matchUp: any) => matchUp.matchUpStatus === BYE)
      .map((matchUp: any) => ({
        drawPosition: matchUp.sides.find((side: any) => side.bye)?.drawPosition,
        opponent: matchUp.sides.find((side: any) => side.participantId),
        structureId: matchUp.structureId,
        stage: matchUp.stage,
      }))
      .filter(({ drawPosition, opponent }) => drawPosition && opponent);
    // BYEs in the main draw and in a structure fed from it
    expect(byes.some(({ stage }) => stage === 'MAIN')).toEqual(true);
    expect(byes.some(({ stage }) => stage !== 'MAIN' || drawType === DOUBLE_ELIMINATION)).toEqual(true);

    for (const { drawPosition, structureId } of byes) {
      const offered = tournamentEngine
        .positionActions({ drawId, structureId, drawPosition })
        .validActions?.map((action: any) => action.type);
      for (const type of [ASSIGN_PARTICIPANT, ALTERNATE_PARTICIPANT, REMOVE_ASSIGNMENT, ASSIGN_BYE])
        expect(offered).not.toContain(type);

      expectRefused('removeDrawPositionAssignment', { drawPosition, structureId });
      expectRefused('assignDrawPosition', { drawPosition, structureId, participantId: unplacedParticipantIds()[0] });
    }
  });
});
