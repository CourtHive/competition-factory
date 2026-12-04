import { BYE_ADVANCEMENT_PLAYED } from '@Query/drawDefinition/positionActionRefusal';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * In a round robin group, a BYE is not swapped with a participant once the participant it met in the group's first
 * round has a result in a later round. The elimination rule applies: the BYE would be moved away from an opponent who
 * has played on through it. `positionActions` does not offer the swap, and a direct call is refused with
 * `CONTRADICTORY_POSITION_ACTION`, listing that result in `context.mustClear`, and writes nothing.
 */

function setUp() {
  setSubscriptions({ subscriptions: {} });
  // six participants in two groups of four: one BYE in each group
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: ROUND_ROBIN, drawSize: 8, participantsCount: 6 }],
    setState: true,
    nonRandom: 1,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const container = drawDefinition.structures[0];
  const structureId = container.structureId;
  const group = container.structures.find((candidate: any) => candidate.positionAssignments.some((a: any) => a.bye));
  const byePosition = group.positionAssignments.find((assignment: any) => assignment.bye).drawPosition;

  const groupMatchUps = () =>
    tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.filter((matchUp: any) => matchUp.structureId === group.structureId);
  // the participant the BYE meets first, and that participant's next matchUp in the group
  const byeMatchUp = groupMatchUps()
    .filter((matchUp: any) => matchUp.drawPositions?.includes(byePosition))
    .sort((a: any, b: any) => a.roundNumber - b.roundNumber)[0];
  const opponent = byeMatchUp.drawPositions.find((position: number) => position !== byePosition);
  const later = groupMatchUps()
    .filter((matchUp: any) => matchUp.roundNumber > byeMatchUp.roundNumber && matchUp.drawPositions?.includes(opponent))
    .sort((a: any, b: any) => a.roundNumber - b.roundNumber)[0];
  expect(later.sides.every((side: any) => side.participantId)).toEqual(true);
  // a participant of the group who is neither the BYE's first opponent nor in that later matchUp
  const participantPosition = group.positionAssignments.find(
    (assignment: any) =>
      assignment.participantId &&
      assignment.drawPosition !== opponent &&
      !later.drawPositions.includes(assignment.drawPosition),
  ).drawPosition;

  const swapTargets = (drawPosition: number): number[] => {
    const result: any = tournamentEngine.positionActions({ drawId, structureId, drawPosition });
    expect(result.success).toEqual(true);
    const swap = result.validActions.find((action: any) => action.type === SWAP_PARTICIPANTS);
    return swap?.availableAssignments.map((assignment: any) => assignment.drawPosition) ?? [];
  };
  const scoreLater = () => {
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    return tournamentEngine.setMatchUpStatus({ matchUpId: later.matchUpId, outcome, drawId });
  };
  const swap = () =>
    tournamentEngine.swapDrawPositionAssignments({
      drawPositions: [byePosition, participantPosition],
      structureId,
      drawId,
    });
  return { byePosition, participantPosition, later, swapTargets, scoreLater, swap };
}

describe('a round robin BYE swapped with a participant', () => {
  it('is offered and accepted before the BYE’s first opponent has a later result', () => {
    const { byePosition, participantPosition, swapTargets, swap } = setUp();
    expect(swapTargets(byePosition)).toContain(participantPosition);
    expect((swap() as any).success).toEqual(true);
  });

  it('is not offered, and is refused without writing, once that opponent has played on', () => {
    const { byePosition, participantPosition, later, swapTargets, scoreLater, swap } = setUp();
    expect((scoreLater() as any).success).toEqual(true);

    expect(swapTargets(byePosition)).not.toContain(participantPosition);
    expect(swapTargets(participantPosition)).not.toContain(byePosition);

    const before = JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()));
    const notices: string[] = [];
    setSubscriptions({
      subscriptions: Object.fromEntries(
        Object.values(topicConstants).map((topic) => [topic, () => notices.push(topic)]),
      ),
    });
    const result: any = swap();
    setSubscriptions({ subscriptions: {} });

    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(result.context.mustClear).toEqual([
      expect.objectContaining({ matchUpId: later.matchUpId, reason: BYE_ADVANCEMENT_PLAYED }),
    ]);
    expect(JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()))).toEqual(before);
    expect(notices).toEqual([]);
  });
});
