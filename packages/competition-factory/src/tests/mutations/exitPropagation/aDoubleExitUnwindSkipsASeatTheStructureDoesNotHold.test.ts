import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants
import { BYE, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DRAW_POSITION_ACTIVE } from '@Constants/errorConditionConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A DOUBLE EXIT'S UNWIND SKIPS A LOSER SEAT THE TARGET STRUCTURE DOES NOT HOLD.
 *
 * Clearing a double exit takes back the BYE its cascade sent to the loser target (`removeLoserTargetBye` →
 * `removeDirectedBye` → `clearDrawPosition`). A stored COMPASS record can name a loser target drawPosition with no
 * positionAssignment in the target structure at all. `clearDrawPosition` then finds nothing to empty and refuses with
 * DRAW_POSITION_NOT_CLEARED, and since that refusal became the unwind's answer the whole clear was refused, record
 * unchanged. There is no BYE there to take back, so the withdrawal is already done and the clear succeeds.
 *
 * A seat the structure does hold still goes to `clearDrawPosition`, and a refusal there is still returned with nothing
 * written: no engine path is known to produce one, so it is injected.
 */

const injected = vi.hoisted(() => ({ refuse: false, calls: 0 }));
vi.mock('@Mutate/matchUps/drawPositions/removeDirectedParticipants', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    removeDirectedBye: (params: any) => {
      injected.calls += 1;
      return injected.refuse ? { error: DRAW_POSITION_ACTIVE } : actual.removeDirectedBye(params);
    },
  };
});

afterEach(() => {
  injected.refuse = false;
  injected.calls = 0;
});

const drawId = 'compass';
const CLEAR = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };

const find = (structureName: string, roundNumber: number, roundPosition: number) =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find(
      (matchUp: any) =>
        matchUp.structureName === structureName &&
        matchUp.roundNumber === roundNumber &&
        matchUp.roundPosition === roundPosition,
    );

const score = (structureName: string, roundNumber: number, roundPosition: number, outcome: any) =>
  tournamentEngine.setMatchUpStatus({
    matchUpId: find(structureName, roundNumber, roundPosition).matchUpId,
    outcome,
    drawId,
  });

const structureOf = (record: any, structureName: string) =>
  record.events[0].drawDefinitions[0].structures.find((structure: any) => structure.structureName === structureName);

const occupant = (assignment: any) => {
  if (assignment.bye) return BYE;
  return assignment.participantId ? 'P' : '-';
};

const southeast = () => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return structureOf({ events: [{ drawDefinitions: [drawDefinition] }] }, 'Southeast').positionAssignments.map(
    (assignment: any) => `${assignment.drawPosition}:${occupant(assignment)}`,
  );
};

/** COMPASS 16, East and West R1 played, South R1P1 played, South R1P2 a DOUBLE_WALKOVER: Southeast holds `1:P 2:BYE` */
function doubleExitInSouth() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 16, drawType: COMPASS }],
    setState: true,
    nonRandom: 1,
  });
  for (let roundPosition = 1; roundPosition <= 8; roundPosition++)
    expect(score('East', 1, roundPosition, { winningSide: 1 }).success).toEqual(true);
  for (let roundPosition = 1; roundPosition <= 4; roundPosition++)
    expect(score('West', 1, roundPosition, { winningSide: 1 }).success).toEqual(true);
  expect(score('South', 1, 1, { winningSide: 1 }).success).toEqual(true);
  expect(score('South', 1, 2, { matchUpStatus: DOUBLE_WALKOVER }).success).toEqual(true);
  expect(southeast()).toEqual(['1:P', `2:${BYE}`]);
  return structuredClone(tournamentEngine.getTournament().tournamentRecord);
}

/** the stored record with Southeast's BYE seat rewritten; the Southeast matchUp no longer reads BYE */
function storedWithSeat(record: any, rewrite: (assignments: any[]) => any[]) {
  const stored = structuredClone(record);
  const structure = structureOf(stored, 'Southeast');
  structure.positionAssignments = rewrite(structure.positionAssignments);
  for (const matchUp of structure.matchUps) if (matchUp.matchUpStatus === BYE) matchUp.matchUpStatus = TO_BE_PLAYED;
  expect(tournamentEngine.setState(stored).success).toEqual(true);
}

function expectCleared() {
  const result = score('South', 1, 2, CLEAR);
  expect(result.error).toBeUndefined();
  expect(result.success).toEqual(true);
  expect(find('South', 1, 2).matchUpStatus).toEqual(TO_BE_PLAYED);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { valid, inconsistencies } = getDrawInconsistencies({ drawDefinition, drawId });
  expect(inconsistencies).toEqual([]);
  expect(valid).toEqual(true);
}

describe('clearing a double exit whose loser target seat holds no BYE', () => {
  it('clears when the seat is absent from the target structure', () => {
    storedWithSeat(doubleExitInSouth(), (assignments) => assignments.filter((assignment) => !assignment.bye));
    expect(southeast()).toEqual(['1:P']);
    expectCleared();
    // nothing was there to take back, and nothing is invented in its place
    expect(southeast()).toEqual(['1:P']);
    expect(find('Southeast', 1, 1).matchUpStatus).toEqual(TO_BE_PLAYED);
  });

  it('clears when the seat is present without a BYE', () => {
    storedWithSeat(doubleExitInSouth(), (assignments) =>
      assignments.map((assignment) => (assignment.bye ? { drawPosition: assignment.drawPosition } : assignment)),
    );
    expect(southeast()).toEqual(['1:P', '2:-']);
    expectCleared();
    expect(injected.calls).toEqual(1);
    expect(southeast()).toEqual(['1:P', '2:-']);
  });

  it('takes back the BYE the cascade placed when the seat holds it', () => {
    doubleExitInSouth();
    expectCleared();
    expect(southeast()).toEqual(['1:P', '2:-']);
  });
});

describe('a refused BYE withdrawal at a seat the structure holds', () => {
  it('is the answer of the clear, with nothing written', () => {
    storedWithSeat(doubleExitInSouth(), (assignments) =>
      assignments.map((assignment) => (assignment.bye ? { drawPosition: assignment.drawPosition } : assignment)),
    );
    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
    injected.refuse = true;
    const result = score('South', 1, 2, CLEAR);
    expect(injected.calls).toEqual(1);
    expect(result.error).toEqual(DRAW_POSITION_ACTIVE);
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
    expect(find('South', 1, 2).matchUpStatus).toEqual(DOUBLE_WALKOVER);
  });

  it('is not asked of an absent seat', () => {
    storedWithSeat(doubleExitInSouth(), (assignments) => assignments.filter((assignment) => !assignment.bye));
    injected.refuse = true;
    expectCleared();
    expect(injected.calls).toEqual(0);
  });
});
