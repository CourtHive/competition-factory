import { deleteNotices, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { canonicalJson } from '@Tools/canonicalJson';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { CONTRADICTORY_POSITION_ACTION, DRAW_POSITION_ACTIVE } from '@Constants/errorConditionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { BYE, WALKOVER } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  ALTERNATE_PARTICIPANT,
  ASSIGN_PARTICIPANT,
  REMOVE_ASSIGNMENT,
  SWAP_PARTICIPANTS,
} from '@Constants/positionActionConstants';

/**
 * A QUALIFIER WHO PASSED A BYE AND HAS PLAYED IN MAIN HOLDS THE BYE (found by randomized testing).
 *
 * A qualifying matchUp decided by a BYE sends its participant to MAIN like one decided by a result, but its two seats
 * read as inactive whatever the qualifier did in MAIN, and a swap with no result in qualifying asked nothing of a
 * placement in MAIN. So an assignment or an alternate at the BYE's seat, or a swap moving the qualifier or the BYE, was
 * accepted. It un-decided the qualifying matchUp and left the qualifier in MAIN, past a result they had played there or
 * not, having qualified from nothing (ADVANCED_ACROSS_LINK_FROM_UNDECIDED).
 *
 * Once the qualifier has a result in MAIN (or an exit recorded against them there), both seats are active: nothing is
 * offered at them, and placing or removing at the BYE's seat is refused with ERR_ACTIVE_DRAW_POSITION. Before that, a
 * participant placed at the BYE takes the qualifier back out of MAIN, as clearing a qualifying result does. A swap
 * moving the qualifier or the BYE is refused with CONTRADICTORY_POSITION_ACTION, naming the placement in MAIN to remove
 * first, as it was once qualifying had a result. Every refusal writes and announces nothing.
 */

const drawId = 'd';
const record = () => Object.values(getTournamentRecords())[0] as any;
const drawDefinition = () => record().events[0].drawDefinitions[0];
const structureOf = (stage: string) =>
  drawDefinition().structures.find((structure: any) => structure.stage === stage).structureId;
const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const find = (key: string) => drawMatchUps().find((matchUp: any) => coordinate(matchUp) === key);
const mainMatchUpOf = (participantId: string) =>
  drawMatchUps().find(
    (matchUp: any) =>
      matchUp.stage === 'MAIN' &&
      matchUp.roundNumber === 1 &&
      matchUp.sides.some((side: any) => side.participantId === participantId),
  );
const sideOf = (matchUp: any, participantId: string) =>
  matchUp.sides.find((side: any) => side.participantId === participantId)?.sideNumber;

function issues(): string[] {
  const structure: any = tournamentEngine.getStructureInconsistencies({ drawId });
  const draw: any = tournamentEngine.getDrawInconsistencies({ drawId });
  return [
    ...(structure.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...(draw.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...getInvariantViolations({ matchUps: drawMatchUps(), drawDefinition: drawDefinition() }).map(
      (issue) => issue.rule,
    ),
  ];
}

type Placed = {
  /** the qualifying matchUp decided by the BYE */
  byeMatchUp: any;
  byeDrawPosition: number;
  qualifierDrawPosition: number;
  /** a qualifying seat in the other qualifying matchUp */
  otherDrawPosition: number;
  qualifierId: string;
};

/** a qualifier who passed a BYE in qualifying, placed in MAIN opposite a direct acceptance */
function placeTheQualifier(): Placed {
  setSubscriptions({ subscriptions: {} });
  const generated: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 4, qualifyingPositions: 2 }] }],
        drawType: SINGLE_ELIMINATION,
        participantsCount: 6,
        alternatesCount: 2,
        automated: true,
        drawSize: 8,
        drawId,
      },
    ],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    nonRandom: 6684,
    setState: true,
  });
  expect(generated.drawIds).toEqual([drawId]);

  // a BYE in place of one participant of `Qualifying|1|1` sends the other on
  const replaced: any = tournamentEngine.removeDrawPositionAssignment({
    structureId: structureOf('QUALIFYING'),
    replaceWithBye: true,
    drawPosition: 2,
    drawId,
  });
  expect(replaced.success).toEqual(true);

  const byeMatchUp = drawMatchUps().find(
    (matchUp: any) => matchUp.stage === 'QUALIFYING' && matchUp.matchUpStatus === BYE,
  );
  expect(byeMatchUp).toBeDefined();
  const qualifierSide = byeMatchUp.sides.find((side: any) => side.participantId);
  const byeSide = byeMatchUp.sides.find((side: any) => side.bye);
  const other = drawMatchUps().find(
    (matchUp: any) => matchUp.stage === 'QUALIFYING' && matchUp.matchUpId !== byeMatchUp.matchUpId,
  );

  const seat = drawMatchUps()
    .filter((matchUp: any) => matchUp.stage === 'MAIN' && matchUp.roundNumber === 1)
    .filter((matchUp: any) => matchUp.sides.some((side: any) => side.participantId))
    .flatMap((matchUp: any) => matchUp.sides)
    .find((side: any) => side.qualifier && !side.participantId);
  expect(seat).toBeDefined();
  const placed: any = tournamentEngine.qualifierDrawPositionAssignment({
    qualifyingParticipantId: qualifierSide.participantId,
    structureId: structureOf('MAIN'),
    drawPosition: seat.drawPosition,
    drawId,
  });
  expect(placed.success).toEqual(true);
  expect(mainMatchUpOf(qualifierSide.participantId)).toBeDefined();
  expect(issues()).toEqual([]);

  return {
    otherDrawPosition: other.drawPositions[0],
    qualifierDrawPosition: qualifierSide.drawPosition,
    qualifierId: qualifierSide.participantId,
    byeDrawPosition: byeSide.drawPosition,
    byeMatchUp,
  };
}

function availableAlternate(): string {
  const action = tournamentEngine
    .positionActions({ drawId, structureId: structureOf('QUALIFYING'), drawPosition: 1 })
    .validActions?.find((candidate: any) => candidate.type === ALTERNATE_PARTICIPANT);
  const unplaced = tournamentEngine
    .getParticipants()
    .participants.map((participant: any) => participant.participantId)
    .filter(
      (participantId: string) =>
        !drawMatchUps().some((matchUp: any) =>
          matchUp.sides?.some((side: any) => side.participantId === participantId),
        ),
    );
  return action?.availableAlternatesParticipantIds?.[0] ?? unplaced[0];
}

/** each qualifying call that would un-decide the BYE's matchUp is not offered, and is refused writing nothing */
function expectRefused(method: string, params: any, code: string) {
  const before = canonicalJson(record());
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
  const result: any = (tournamentEngine as any)[method]({ ...params, structureId: structureOf('QUALIFYING'), drawId });
  setSubscriptions({ subscriptions: {} });

  expect([method, result.error?.code]).toEqual([method, code]);
  expect(canonicalJson(record())).toEqual(before);
  expect(notices).toEqual([]);
  expect(issues()).toEqual([]);
  return result;
}

/** a swap moving the qualifier, or the BYE beside them, names the qualifier's placement in MAIN to remove first */
function expectSwapsRefused(placed: Placed) {
  for (const drawPositions of [
    [placed.qualifierDrawPosition, placed.otherDrawPosition],
    [placed.byeDrawPosition, placed.otherDrawPosition],
  ]) {
    const refused = expectRefused('swapDrawPositionAssignments', { drawPositions }, CONTRADICTORY_POSITION_ACTION.code);
    expect(refused.context?.mustClear).toContainEqual(
      expect.objectContaining({ participantId: placed.qualifierId, structureId: structureOf('MAIN') }),
    );
  }
}

function expectTheByeHeld(placed: Placed) {
  const structureId = structureOf('QUALIFYING');
  for (const drawPosition of [placed.byeDrawPosition, placed.qualifierDrawPosition]) {
    const offered = tournamentEngine
      .positionActions({ drawId, structureId, drawPosition })
      .validActions?.map((action: any) => action.type);
    expect(offered).not.toContain(ASSIGN_PARTICIPANT);
    expect(offered).not.toContain(ALTERNATE_PARTICIPANT);
    expect(offered).not.toContain(SWAP_PARTICIPANTS);
    expect(offered).not.toContain(REMOVE_ASSIGNMENT);
  }

  for (const [method, params] of [
    ['assignDrawPosition', { drawPosition: placed.byeDrawPosition, participantId: availableAlternate() }],
    [
      'alternateDrawPositionAssignment',
      { drawPosition: placed.byeDrawPosition, alternateParticipantId: availableAlternate() },
    ],
    ['removeDrawPositionAssignment', { drawPosition: placed.byeDrawPosition }],
  ] as [string, any][]) {
    expectRefused(method, params, DRAW_POSITION_ACTIVE.code);
  }
  expectSwapsRefused(placed);
}

it('a qualifier past a BYE who has won in MAIN holds the BYE', () => {
  const placed = placeTheQualifier();
  const matchUp = mainMatchUpOf(placed.qualifierId);
  const played: any = tournamentEngine.setMatchUpStatus({
    outcome: { winningSide: sideOf(matchUp, placed.qualifierId) },
    matchUpId: matchUp.matchUpId,
    drawId,
  });
  expect(played.success).toEqual(true);
  expect(issues()).toEqual([]);
  expectTheByeHeld(placed);
});

it('a qualifier past a BYE with a walkover recorded against them in MAIN holds the BYE', () => {
  const placed = placeTheQualifier();
  const matchUp = mainMatchUpOf(placed.qualifierId);
  const exited: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: 3 - sideOf(matchUp, placed.qualifierId) },
    matchUpId: matchUp.matchUpId,
    drawId,
  });
  expect(exited.success).toEqual(true);
  expect(issues()).toEqual([]);
  expectTheByeHeld(placed);
});

it('before the qualifier plays in MAIN, a swap moving them or their BYE is refused', () => {
  const placed = placeTheQualifier();
  const offered = tournamentEngine
    .positionActions({ drawId, structureId: structureOf('QUALIFYING'), drawPosition: placed.qualifierDrawPosition })
    .validActions?.find((action: any) => action.type === SWAP_PARTICIPANTS);
  const swappable = (offered?.availableAssignments ?? []).map((assignment: any) => assignment.drawPosition);
  expect(swappable).not.toContain(placed.otherDrawPosition);
  expectSwapsRefused(placed);
  expect(mainMatchUpOf(placed.qualifierId)).toBeDefined();
});

it('before the qualifier plays in MAIN, a participant placed at the BYE takes them back out of MAIN', () => {
  const placed = placeTheQualifier();
  const assigned: any = tournamentEngine.assignDrawPosition({
    drawPosition: placed.byeDrawPosition,
    structureId: structureOf('QUALIFYING'),
    participantId: availableAlternate(),
    drawId,
  });
  expect(assigned.success).toEqual(true);
  expect(mainMatchUpOf(placed.qualifierId)).toBeUndefined();
  expect(find(coordinate(placed.byeMatchUp)).matchUpStatus).not.toEqual(BYE);
  expect(issues()).toEqual([]);
});
