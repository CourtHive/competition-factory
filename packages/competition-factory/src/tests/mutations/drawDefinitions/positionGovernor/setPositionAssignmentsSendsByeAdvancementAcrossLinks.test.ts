import { describeViolations, getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { DOUBLE_ELIMINATION, PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { SETTLE_BOUND_REACHED } from '@Constants/errorConditionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A BYE PLACED BY `setPositionAssignments` BESIDE A PARTICIPANT AT THE SOURCE OF A WINNER LINK SENDS THEM ACROSS IT.
 * Found by randomized testing.
 *
 * `assignDrawPositionBye` and `removeDrawPositionAssignment({ replaceWithBye })` send the participant the BYE advances
 * across the link (`crossByeAdvancementsAcrossLinks`). `setPositionAssignments` placed the same BYE, reported success,
 * and left the participant beside it while the link's target waited (`BYE_ADVANCEMENT_MISSING_ACROSS_LINK`). It now
 * makes the same crossing, and stays all-or-nothing: a crossing that refuses leaves the record as it was, with no
 * notices.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const TOPICS = Object.values(topicConstants);

const record = () => structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
const structures = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition.structures;
const structureOf = (drawId: string, structureName: string) =>
  structures(drawId).find((structure) => structure.structureName === structureName);
const seats = (drawId: string, structureName: string) =>
  structureOf(drawId, structureName).positionAssignments.map((assignment) => ({ ...assignment }));
const matchUpAt = (drawId: string, structureName: string, roundNumber: number, roundPosition = 1) =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find(
      (matchUp) =>
        matchUp.structureName === structureName &&
        matchUp.roundNumber === roundNumber &&
        matchUp.roundPosition === roundPosition,
    );
const holds = (matchUp: any, participantId: string) =>
  !!matchUp?.sides?.some((side: any) => side.participantId === participantId);

function issues(drawId: string): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const { inconsistencies = [] } = tournamentEngine.getDrawInconsistencies({ drawId }) as any;
  const violations = getInvariantViolations({ matchUps, drawDefinition });
  return [
    ...inconsistencies.map((issue: any) => `${issue.issueType}|${issue.matchUpId ?? issue.structureId}`),
    ...(violations.length ? [describeViolations(violations)] : []),
  ];
}

/** the payload for one structure: its seats as recorded, with `changes` applied by drawPosition */
function payload(drawId: string, structureName: string, changes: Record<number, any>) {
  const structure = structureOf(drawId, structureName);
  const positionAssignments = seats(drawId, structureName).map((seat) => {
    const change = changes[seat.drawPosition];
    if (!change) return seat;
    const { drawPosition } = seat;
    return { drawPosition, ...change };
  });
  return { structureId: structure.structureId, positionAssignments };
}

const ok = (result: any) => expect(result.error).toBeUndefined();

describe('PAGE_PLAYOFF', () => {
  const drawId = 'page-playoff';
  const q1Name = 'Qualifier 1';
  const eliminatorName = 'Eliminator';

  function freshDraw() {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: PAGE_PLAYOFF, drawSize: 4, participantsCount: 4, automated: true, drawId }],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
      nonRandom: 1,
      setState: true,
    });
  }
  const participantAt = (structureName: string, drawPosition: number) =>
    seats(drawId, structureName).find((seat) => seat.drawPosition === drawPosition).participantId;
  const emptied = (structureName: string, drawPosition: number) =>
    ok(
      tournamentEngine.withdrawParticipantAtDrawPosition({
        structureId: structureOf(drawId, structureName).structureId,
        drawPosition,
        drawId,
      }),
    );

  it('a BYE beside the Qualifier 1 participant sends them to the Final', () => {
    freshDraw();
    const participantId = participantAt(q1Name, 2);
    emptied(q1Name, 1);

    const result: any = tournamentEngine.setPositionAssignments({
      structurePositionAssignments: [payload(drawId, q1Name, { 1: { bye: true } })],
      drawId,
    });
    ok(result);

    expect(holds(matchUpAt(drawId, 'Final', 1), participantId)).toEqual(true);
    expect(issues(drawId)).toEqual([]);
  });

  it('a BYE beside the Eliminator participant sends them to Qualifier 2', () => {
    freshDraw();
    const participantId = participantAt(eliminatorName, 2);
    emptied(eliminatorName, 1);

    const result: any = tournamentEngine.setPositionAssignments({
      structurePositionAssignments: [payload(drawId, eliminatorName, { 1: { bye: true } })],
      drawId,
    });
    ok(result);

    expect(holds(matchUpAt(drawId, 'Qualifier 2', 1), participantId)).toEqual(true);
    expect(issues(drawId)).toEqual([]);
  });

  it('a batch placing BYEs in both structures sends both participants on, and matches the BYEs placed one by one', () => {
    freshDraw();
    const q1Participant = participantAt(q1Name, 2);
    const eliminatorParticipant = participantAt(eliminatorName, 1);
    emptied(q1Name, 1);
    emptied(eliminatorName, 2);

    const result: any = tournamentEngine.setPositionAssignments({
      structurePositionAssignments: [
        payload(drawId, q1Name, { 1: { bye: true } }),
        payload(drawId, eliminatorName, { 2: { bye: true }, 1: { participantId: eliminatorParticipant } }),
      ],
      drawId,
    });
    ok(result);
    expect(issues(drawId)).toEqual([]);
    const batched = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const sidesOf = (matchUps: any[]) =>
      matchUps
        .map((matchUp) => [
          `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`,
          matchUp.matchUpStatus,
          matchUp.sides.map((side: any) => side.participantId ?? (side.bye ? 'BYE' : '-')),
        ])
        .sort((a: any, b: any) => a[0].localeCompare(b[0]));

    for (const participantId of [q1Participant, eliminatorParticipant]) {
      const crossed = batched.filter((matchUp) => holds(matchUp, participantId));
      expect(crossed.length, participantId).toBeGreaterThan(1);
    }

    // the same BYEs placed one at a time by the direct path
    freshDraw();
    emptied(q1Name, 1);
    emptied(eliminatorName, 2);
    ok(
      tournamentEngine.assignDrawPositionBye({
        structureId: structureOf(drawId, q1Name).structureId,
        drawPosition: 1,
        drawId,
      }),
    );
    ok(
      tournamentEngine.assignDrawPositionBye({
        structureId: structureOf(drawId, eliminatorName).structureId,
        drawPosition: 2,
        drawId,
      }),
    );
    const direct = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    expect(sidesOf(batched)).toEqual(sidesOf(direct));
  });

  it('a crossing that refuses leaves the record as it was, with no notices', () => {
    freshDraw();
    emptied(q1Name, 1);

    const before = record();
    const notices: string[] = [];
    setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
    const saved = SETTLE_PASS_LIMITS.linkCrossings;
    SETTLE_PASS_LIMITS.linkCrossings = 0;
    let result: any;
    try {
      result = tournamentEngine.setPositionAssignments({
        structurePositionAssignments: [payload(drawId, q1Name, { 1: { bye: true } })],
        drawId,
      });
    } finally {
      SETTLE_PASS_LIMITS.linkCrossings = saved;
      setSubscriptions({ subscriptions: {} });
    }
    expect(result.error).toEqual(SETTLE_BOUND_REACHED);
    expect(record()).toEqual(before);
    expect(notices).toEqual([]);
  });
});

describe('DOUBLE_ELIMINATION', () => {
  const drawId = 'double-elimination';

  /**
   * DOUBLE_ELIMINATION 4/3: Main 2 and Backdraw 2 are BYEs. The Main 1|2 loser is placed at Backdraw 3, advances
   * through the BYE, and waits in the Backdraw final for the Main final's loser (Backdraw 1). Main 1 is then emptied.
   * A BYE at Main 1 makes the Main final's loser a BYE, which reaches Backdraw 1 beside the finalist: the Backdraw final
   * is the source of the WINNER link into the Main decider, so the finalist is owed that crossing.
   */
  function backdrawFinalist() {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 4, participantsCount: 3, drawId }],
      nonRandom: 1,
      setState: true,
    });
    const { matchUpId } = matchUpAt(drawId, 'Main', 1, 2);
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    ok(tournamentEngine.setMatchUpStatus({ matchUpId, outcome, drawId }));
    const finalist = seats(drawId, 'Backdraw').find((seat) => seat.drawPosition === 3).participantId;
    expect(finalist).toBeDefined();
    expect(holds(matchUpAt(drawId, 'Backdraw', 2), finalist)).toEqual(true);
    ok(
      tournamentEngine.withdrawParticipantAtDrawPosition({
        structureId: structureOf(drawId, 'Main').structureId,
        drawPosition: 1,
        drawId,
      }),
    );
    expect(issues(drawId)).toEqual([]);
    return finalist;
  }

  const shape = (matchUps: any[]) =>
    Object.fromEntries(
      matchUps.map((matchUp) => [
        `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`,
        matchUp.sides.map((side: any) => side.participantId ?? (side.bye ? 'BYE' : '-')),
      ]),
    );

  it('a BYE that reaches the Backdraw finalist sends them to the Main decider, as assignDrawPositionBye does', () => {
    const finalist = backdrawFinalist();
    const result: any = tournamentEngine.setPositionAssignments({
      structurePositionAssignments: [payload(drawId, 'Main', { 1: { bye: true } })],
      drawId,
    });
    ok(result);
    expect(holds(matchUpAt(drawId, 'Main', 3), finalist)).toEqual(true);
    expect(issues(drawId)).toEqual([]);
    const batched = shape(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps);

    backdrawFinalist();
    ok(
      tournamentEngine.assignDrawPositionBye({
        structureId: structureOf(drawId, 'Main').structureId,
        drawPosition: 1,
        drawId,
      }),
    );
    expect(batched).toEqual(shape(tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps));
  });
});
