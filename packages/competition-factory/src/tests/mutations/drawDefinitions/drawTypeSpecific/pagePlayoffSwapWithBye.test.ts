import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';

/**
 * SWAPPING QUALIFIER 1'S PARTICIPANT WITH ITS BYE KEEPS QUALIFIER 2 AT ONE BYE.
 *
 * Qualifier 1's loser goes to Qualifier 2 and the Eliminator's winner goes there too (`page-playoff.mdx`). While
 * Qualifier 1 holds a BYE, the seat its loser would take in Qualifier 2 is a BYE. Swapping the participant and the BYE
 * inside Qualifier 1 changes nothing about who Qualifier 1 sends on, so Qualifier 2 must still hold exactly that one
 * BYE, and the Eliminator's winner must still reach the other seat.
 *
 * Found by randomized testing: the swap placed a second BYE in Qualifier 2's open seat, the one the Eliminator's winner
 * needs, so a later Eliminator result sent its winner nowhere.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'page-playoff';

const score = (winningSide: number) => ({
  matchUpStatus: COMPLETED,
  winningSide,
  score: {
    scoreStringSide1: winningSide === 1 ? '6-1 6-4' : '1-6 4-6',
    sets: [
      { setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 },
      { setNumber: 2, side1Score: 6, side2Score: 4, winningSide: 1 },
    ].map((set) =>
      winningSide === 1 ? set : { ...set, side1Score: set.side2Score, side2Score: set.side1Score, winningSide: 2 },
    ),
  },
});

const clear = { matchUpStatus: 'TO_BE_PLAYED', score: { scoreStringSide1: '', scoreStringSide2: '' } };

function freshDraw() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: PAGE_PLAYOFF, drawSize: 4, participantsCount: 4, automated: true, drawId }],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    nonRandom: 1,
    setState: true,
  });
}

const structureNamed = (name: string) =>
  tournamentEngine.getEvent({ drawId }).drawDefinition.structures.find((s: any) => s.structureName === name);

function onlyMatchUp(name: string) {
  const { structureId } = structureNamed(name);
  return tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((matchUp: any) => matchUp.structureId === structureId);
}

/** who stands in a structure's only matchUp, by side */
const sides = (name: string) =>
  onlyMatchUp(name).sides.map((side: any) => (side.bye && 'BYE') || side.participantId || '-');

function issues(): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  return [
    ...(tournamentEngine.getStructureInconsistencies({ drawId }).inconsistencies ?? []).map((v: any) => v.issueType),
    ...(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).map((v: any) => v.issueType),
    ...getInvariantViolations({ matchUps, drawDefinition }).map((v: any) => v.rule),
  ];
}

describe('PAGE_PLAYOFF: a swap inside Qualifier 1 with its BYE', () => {
  it.each([
    { label: 'Eliminator decided, BYE placed, Eliminator cleared', eliminatorFirst: true },
    { label: 'BYE placed with the Eliminator undecided', eliminatorFirst: false },
  ])('keeps one BYE in Qualifier 2 and the Eliminator winner reaches it ($label)', ({ eliminatorFirst }) => {
    freshDraw();
    const q1 = structureNamed('Qualifier 1');
    const eliminator = onlyMatchUp('Eliminator');
    const keeper = q1.positionAssignments.find((assignment: any) => assignment.drawPosition === 1).participantId;

    if (eliminatorFirst) {
      const scored = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: eliminator.matchUpId, outcome: score(1) });
      expect(scored.success).toEqual(true);
    }
    const byed = tournamentEngine.removeDrawPositionAssignment({
      structureId: q1.structureId,
      replaceWithBye: true,
      drawPosition: 2,
      drawId,
    });
    expect(byed.success).toEqual(true);
    if (eliminatorFirst) {
      const cleared = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: eliminator.matchUpId, outcome: clear });
      expect(cleared.success).toEqual(true);
    }
    expect(sides('Qualifier 1')).toEqual([keeper, 'BYE']);
    expect(sides('Qualifier 2').filter((side) => side === 'BYE')).toHaveLength(1);
    expect(sides('Final')).toContain(keeper);

    const swapped = tournamentEngine.swapDrawPositionAssignments({
      structureId: q1.structureId,
      drawPositions: [2, 1],
      drawId,
    });
    expect(swapped.success).toEqual(true);
    expect(sides('Qualifier 1')).toEqual(['BYE', keeper]);
    // Qualifier 1 still sends a BYE and nobody else: one BYE, the other seat open for the Eliminator's winner
    expect(sides('Qualifier 2').filter((side) => side === 'BYE')).toHaveLength(1);
    expect(sides('Qualifier 2')).toContain('-');
    expect(sides('Final')).toContain(keeper);
    expect(issues()).toEqual([]);

    const winner = onlyMatchUp('Eliminator').sides[0].participantId;
    const scored = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: eliminator.matchUpId, outcome: score(1) });
    expect(scored.success).toEqual(true);
    expect(sides('Qualifier 2')).toContain(winner);
    expect(issues()).toEqual([]);
  });
});

/**
 * Removing or replacing that BYE takes back the BYE it sent, wherever in Qualifier 2 it stands. With the Eliminator
 * scored first, the BYE took Qualifier 2's other seat, and clearing the Eliminator emptied the named one; the removal
 * aimed at the empty seat and left the BYE behind.
 */
describe('PAGE_PLAYOFF: Qualifier 1 BYE removed or replaced after the Eliminator is cleared', () => {
  it.each(['REMOVE', 'ASSIGN'])('%s takes the BYE back out of Qualifier 2', (route) => {
    freshDraw();
    const q1 = structureNamed('Qualifier 1');
    const eliminator = onlyMatchUp('Eliminator');
    const displaced = q1.positionAssignments.find((assignment: any) => assignment.drawPosition === 2).participantId;

    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: eliminator.matchUpId, outcome: score(1) }).success,
    ).toEqual(true);
    const byed = tournamentEngine.removeDrawPositionAssignment({
      structureId: q1.structureId,
      replaceWithBye: true,
      drawPosition: 2,
      drawId,
    });
    expect(byed.success).toEqual(true);
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: eliminator.matchUpId, outcome: clear }).success,
    ).toEqual(true);
    expect(sides('Qualifier 2').filter((side) => side === 'BYE')).toHaveLength(1);

    const result =
      route === 'REMOVE'
        ? tournamentEngine.removeDrawPositionAssignment({ structureId: q1.structureId, drawPosition: 2, drawId })
        : tournamentEngine.assignDrawPosition({
            structureId: q1.structureId,
            participantId: displaced,
            drawPosition: 2,
            drawId,
          });
    expect(result.success).toEqual(true);
    expect(sides('Qualifier 2')).not.toContain('BYE');
    expect(issues()).toEqual([]);

    const winner = onlyMatchUp('Eliminator').sides[0].participantId;
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: eliminator.matchUpId, outcome: score(1) }).success,
    ).toEqual(true);
    expect(sides('Qualifier 2')).toContain(winner);
    expect(issues()).toEqual([]);
  });
});
