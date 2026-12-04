import { getInvariantViolations, describeViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { CONTRADICTORY_POSITION_ACTION } from '@Constants/errorConditionConstants';
import { SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';
import { DEFAULTED } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  ROUND_ROBIN_WITH_PLAYOFF,
  SINGLE_ELIMINATION,
  ROUND_ROBIN,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

// An action positionActions offers must succeed when its payload is submitted unchanged. A swap that moves a BYE away
// from an opponent who has played on through it is refused (`CONTRADICTORY_POSITION_ACTION`), so it is not offered.
// Found by randomized testing.

function generate(drawType: string, participantsCount = 8) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize: 8, participantsCount }],
    setState: true,
    nonRandom: 1,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId } = drawDefinition.structures[0];
  return { drawId, structureId };
}

function swapTargets(drawId: string, structureId: string, drawPosition: number): number[] {
  const result: any = tournamentEngine.positionActions({ drawId, structureId, drawPosition });
  expect(result.success).toEqual(true);
  const swap = result.validActions.find((action) => action.type === SWAP_PARTICIPANTS);
  return swap?.availableAssignments.map((assignment) => assignment.drawPosition) ?? [];
}

function issuesOf(drawId: string): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const inconsistencies = (tournamentEngine.getStructureInconsistencies({ drawId }) as any).inconsistencies ?? [];
  const violations = getInvariantViolations({ matchUps, drawDefinition });
  return [
    ...inconsistencies.map((issue) => JSON.stringify(issue)),
    ...(violations.length ? [describeViolations(violations)] : []),
  ];
}

/** every offered swap, from every drawPosition, submitted unchanged: it succeeds and leaves the draw consistent */
function expectEveryOfferedSwapSucceeds(drawId: string, structureId: string, label: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures.find((candidate) => candidate.structureId === structureId);
  const assignments =
    structure.positionAssignments ?? structure.structures.flatMap((group) => group.positionAssignments);
  const before = issuesOf(drawId);
  let offers = 0;
  for (const { drawPosition } of assignments) {
    for (const target of swapTargets(drawId, structureId, drawPosition)) {
      offers += 1;
      const snapshot = structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
      const result: any = tournamentEngine.swapDrawPositionAssignments({
        drawPositions: [drawPosition, target],
        structureId,
        drawId,
      });
      expect(result.error?.code, `${label}: swap [${drawPosition}, ${target}]`).toBeUndefined();
      expect(issuesOf(drawId), `${label}: swap [${drawPosition}, ${target}]`).toEqual(before);
      tournamentEngine.setState(snapshot);
    }
  }
  return offers;
}

/** the round-one matchUp a BYE was placed in, and the later matchUp its opponent advanced to */
function byeAdvancedMatchUp(drawId: string, structureId: string, byeDrawPosition: number) {
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const first = matchUps.find(
    (matchUp) =>
      matchUp.structureId === structureId &&
      matchUp.roundNumber === 1 &&
      matchUp.drawPositions?.includes(byeDrawPosition),
  );
  const opponent = first.drawPositions.find((drawPosition) => drawPosition !== byeDrawPosition);
  const next = matchUps.find((matchUp) => matchUp.matchUpId === first.winnerMatchUpId);
  return { opponent, next };
}

describe('an offered SWAP that moves a BYE away from an opponent who played on through it', () => {
  it('is not offered, and the writer still refuses it without writing or notifying', () => {
    const { drawId, structureId } = generate(SINGLE_ELIMINATION);

    // a BYE at drawPosition 6 advances drawPosition 5 to round 2
    let result: any = tournamentEngine.removeDrawPositionAssignment({
      replaceWithBye: true,
      drawPosition: 6,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);
    const { opponent, next } = byeAdvancedMatchUp(drawId, structureId, 6);
    expect(opponent).toEqual(5);

    // drawPosition 5 is defaulted in round 2 before its opponent arrives
    result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: DEFAULTED, winningSide: 2 },
      matchUpId: next.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);

    // neither the participant at 7 nor the BYE at 6 is offered the other
    expect(swapTargets(drawId, structureId, 7)).not.toContain(6);
    expect(swapTargets(drawId, structureId, 6)).toEqual([]);

    // the writer's answer is unchanged: refused, byte-identical, no notices
    const before = JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()));
    const notices: string[] = [];
    setSubscriptions({
      subscriptions: Object.fromEntries(
        Object.values(topicConstants).map((topic) => [topic, () => notices.push(topic)]),
      ),
    });
    result = tournamentEngine.swapDrawPositionAssignments({ drawPositions: [7, 6], structureId, drawId });
    setSubscriptions({ subscriptions: {} });
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()))).toEqual(before);
    expect(notices).toEqual([]);

    expect(expectEveryOfferedSwapSucceeds(drawId, structureId, SINGLE_ELIMINATION)).toBeGreaterThan(0);
  });

  it('still offers the BYE before its opponent has played on, and the swap succeeds', () => {
    const { drawId, structureId } = generate(SINGLE_ELIMINATION);
    const result: any = tournamentEngine.removeDrawPositionAssignment({
      replaceWithBye: true,
      drawPosition: 6,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);

    expect(swapTargets(drawId, structureId, 7)).toContain(6);
    expect(swapTargets(drawId, structureId, 6)).toContain(7);
    expect(expectEveryOfferedSwapSucceeds(drawId, structureId, SINGLE_ELIMINATION)).toBeGreaterThan(0);
  });

  it.each([SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP_TO_SF, COMPASS])(
    'every swap offered in %s after a BYE-advanced opponent is defaulted succeeds when submitted unchanged',
    (drawType) => {
      // six participants in eight seats: two BYEs from generation
      const { drawId, structureId } = generate(drawType, 6);
      const { drawDefinition } = tournamentEngine.getEvent({ drawId });
      const structure = drawDefinition.structures.find((candidate) => candidate.structureId === structureId);
      const byes = structure.positionAssignments.filter((assignment) => assignment.bye);
      expect(byes.length).toEqual(2);

      for (const { drawPosition } of byes) {
        const { opponent, next } = byeAdvancedMatchUp(drawId, structureId, drawPosition);
        // the opponent the BYE advanced is the one defaulted
        const defaulted = next.sides.find((side) => side.drawPosition === opponent);
        expect(defaulted).toBeDefined();
        const result: any = tournamentEngine.setMatchUpStatus({
          outcome: { matchUpStatus: DEFAULTED, winningSide: 3 - defaulted.sideNumber },
          matchUpId: next.matchUpId,
          drawId,
        });
        expect(result.success).toEqual(true);
      }

      expect(expectEveryOfferedSwapSucceeds(drawId, structureId, drawType)).toBeGreaterThan(0);
    },
  );

  it.each([ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF])(
    'every swap offered in a %s group with a scored matchUp succeeds when submitted unchanged',
    (drawType) => {
      // six participants in two groups of four: one BYE in each group
      const { drawId, structureId } = generate(drawType, 6);
      const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
      // one matchUp after round one in each group, so each group keeps a participant who has not played
      const playable = matchUps.filter(
        (matchUp) =>
          matchUp.containerStructureId === structureId &&
          matchUp.roundNumber > 1 &&
          matchUp.sides?.every((side) => side.participantId),
      );
      const scored: any[] = [...new Map(playable.map((matchUp) => [matchUp.structureId, matchUp])).values()];
      expect(scored.length).toEqual(2);
      for (const matchUp of scored) {
        const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
        const result: any = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, outcome, drawId });
        expect(result.success).toEqual(true);
      }

      expect(expectEveryOfferedSwapSucceeds(drawId, structureId, drawType)).toBeGreaterThan(0);
    },
  );
});
