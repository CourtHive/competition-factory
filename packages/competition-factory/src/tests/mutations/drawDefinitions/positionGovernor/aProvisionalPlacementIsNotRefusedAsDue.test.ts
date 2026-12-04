import { describeViolations, getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { MAIN, PLAY_OFF, ROUND_ROBIN_WITH_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { PARTICIPANT_DUE } from '@Query/drawDefinition/positionActionRefusal';
import { topicConstants } from '@Constants/topicConstants';

/**
 * A PROVISIONAL PLACEMENT IS NOT REFUSED AS DUE, by `assignDrawPosition` as by `setPositionAssignments`.
 *
 * A participant still playing in a structure linked with the one they are placed in is refused (`dueParticipantRefusal`,
 * CONTRADICTORY_POSITION_ACTION, `context.reservedFor` naming the matchUp with `PARTICIPANT_DUE`). A provisional
 * playoff positioning (`automatedPlayoffPositioning({ provisionalPositioning: true })`) places exactly such
 * participants: round robin finishers whose group is still playing. `setPositionAssignments` with
 * `provisionalPositioning` accepts that placement, and `assignDrawPosition` with `provisionalPositioning` now does too.
 * Only the due question is skipped; without the flag the placement is refused as before, writing nothing.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const TOPICS = Object.values(topicConstants);
const record = () => structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));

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

/**
 * ROUND_ROBIN_WITH_PLAYOFF 16 with one round robin matchUp left to play, and a playoff seat a provisional positioning
 * gives to a participant who still plays it
 */
function provisionalSeat() {
  const drawId = 'provisional';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 16, completionGoal: 23, drawId }],
    setState: true,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const main = drawDefinition.structures.find(({ stage }) => stage === MAIN);
  const pending = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter((matchUp) => matchUp.stage === MAIN && !matchUp.winningSide);
  const due = new Set(pending.flatMap((matchUp) => matchUp.sides.map((side) => side.participantId)).filter(Boolean));
  expect(due.size).toBeGreaterThan(0);

  const positioned: any = tournamentEngine.automatedPlayoffPositioning({
    structureId: main.structureId,
    provisionalPositioning: true,
    applyPositioning: false,
    drawId,
  });
  expect(positioned.success).toEqual(true);
  const placements = positioned.structurePositionAssignments.flatMap(({ structureId, positionAssignments }) =>
    positionAssignments
      .filter((assignment) => due.has(assignment.participantId))
      .map(({ drawPosition, participantId }) => ({ structureId, drawPosition, participantId })),
  );
  expect(placements.length).toBeGreaterThan(0);
  const [placement] = placements;
  const structure = drawDefinition.structures.find(({ structureId }) => structureId === placement.structureId);
  expect(structure.stage).toEqual(PLAY_OFF);
  expect(issues(drawId)).toEqual([]);
  return { drawId, ...placement };
}

const seatOf = (drawId: string, structureId: string, drawPosition: number) =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.find((structure) => structure.structureId === structureId)
    .positionAssignments.find((assignment) => assignment.drawPosition === drawPosition);

describe('assignDrawPosition of a participant still playing in the round robin', () => {
  it('with provisionalPositioning is accepted, and the draw stays clean', () => {
    const { drawId, structureId, drawPosition, participantId } = provisionalSeat();
    const result: any = tournamentEngine.assignDrawPosition({
      provisionalPositioning: true,
      participantId,
      drawPosition,
      structureId,
      drawId,
    });
    expect(result.error).toBeUndefined();
    expect(seatOf(drawId, structureId, drawPosition).participantId).toEqual(participantId);
    expect(issues(drawId)).toEqual([]);
  });

  it('without provisionalPositioning is refused as due, writing nothing and sending no notices', () => {
    const { drawId, structureId, drawPosition, participantId } = provisionalSeat();
    const before = record();
    const notices: string[] = [];
    setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
    const result: any = tournamentEngine.assignDrawPosition({ participantId, drawPosition, structureId, drawId });
    setSubscriptions({ subscriptions: {} });
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(result.context.reservedFor).toEqual([expect.objectContaining({ reason: PARTICIPANT_DUE, participantId })]);
    expect(record()).toEqual(before);
    expect(notices).toEqual([]);
  });

  it('setPositionAssignments makes the same two answers', () => {
    const { drawId, structureId, drawPosition, participantId } = provisionalSeat();
    const seats = tournamentEngine
      .getEvent({ drawId })
      .drawDefinition.structures.find((structure) => structure.structureId === structureId)
      .positionAssignments.map((seat) => (seat.drawPosition === drawPosition ? { drawPosition, participantId } : seat));
    const structurePositionAssignments = [{ structureId, positionAssignments: seats }];

    const before = record();
    const refused: any = tournamentEngine.setPositionAssignments({ structurePositionAssignments, drawId });
    expect(refused.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(refused.context.reservedFor).toEqual([expect.objectContaining({ reason: PARTICIPANT_DUE, participantId })]);
    expect(record()).toEqual(before);

    const accepted: any = tournamentEngine.setPositionAssignments({
      provisionalPositioning: true,
      structurePositionAssignments,
      drawId,
    });
    expect(accepted.error).toBeUndefined();
    expect(seatOf(drawId, structureId, drawPosition).participantId).toEqual(participantId);
    expect(issues(drawId)).toEqual([]);
  });
});
