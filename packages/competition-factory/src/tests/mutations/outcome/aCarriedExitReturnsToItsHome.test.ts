import { recordSourceSideProvenance } from '@Mutate/drawDefinitions/matchUpGovernor/recordSourceSideProvenance';
import { producingDoubleExit } from '@Mutate/matchUps/matchUpStatus/oweDissolvedConvergencesTheirByes';
import { reconcileStaleExitOrigins } from '@Mutate/matchUps/matchUpStatus/reconcileStaleExitOrigins';
import { reconcileCarriesPastByes } from '@Mutate/matchUps/matchUpStatus/reconcileCarriesPastByes';
import { onlyThisCarry, standingMatchUp } from '@Mutate/matchUps/drawPositions/relabelLoserExit';
import { FIRST_ROUND_LOSER_CONSOLATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { refuseNonForwardAdvance } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import type { DrawDefinition, MatchUp, SideExitProvenanceEntry } from '@Types/tournamentTypes';
import { DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { carriedEntryAt, bringCarryHome } from '@Mutate/matchUps/drawPositions/carryHome';
import * as exitProvenance from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { drawPositionRemovals } from '@Mutate/matchUps/drawPositions/positionClear';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import * as drawPositionSides from '@Query/matchUps/getDrawPositionSides';
import { STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { receiptView } from '@Query/matchUps/structuralIndex';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import {
  settleRederivedDoubleExit,
  settleRederivedDoubleExits,
} from '@Mutate/matchUps/matchUpStatus/settleRederivedDoubleExits';

afterEach(() => engine.reset());

it('finds the returning participant in the historical source when their old side has no current position', () => {
  const carry = { sourceMatchUpId: 'first-round', matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER } as const;
  const target: MatchUp = {
    matchUpId: 'receiving',
    roundNumber: 2,
    drawPositions: [1, 2],
    sideExitProvenance: { 2: carry },
  };
  const draw: DrawDefinition = {
    drawId: 'draw',
    structures: [
      { structureId: 'home', matchUps: [target] },
      {
        structureId: 'source',
        matchUps: [{ matchUpId: 'first-round', drawPositions: [3, 4] }],
        positionAssignments: [
          { drawPosition: 1, participantId: 'opponent' },
          { drawPosition: 3, participantId: 'returning' },
        ],
      },
    ],
  };
  const locate = (participantId: string, entry: SideExitProvenanceEntry = carry) => {
    target.sideExitProvenance = { 2: entry };
    return carriedEntryAt({
      drawDefinition: draw,
      structureId: 'home',
      matchUp: target,
      drawPosition: 9,
      positionAssignments: [{ drawPosition: 9, participantId }],
    });
  };
  expect(locate('returning')).toEqual(carry);
  expect(locate('opponent')).toBeUndefined();
  expect(locate('returning', { ...carry, sourceMatchUpId: 'missing' })).toBeUndefined();
});

function returnedLoser() {
  const drawId = 'returning-to-linked-seat';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8, participantsCount: 8, drawId }],
    nonRandom: 19,
    setState: true,
  });
  const opening = defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find((m) => m.structureName === 'Main' && m.roundNumber === 1 && m.roundPosition === 1),
    'opening',
  );
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: opening.matchUpId,
      outcome: { winningSide: 1, matchUpStatus: WALKOVER },
      propagateExitStatus: true,
    }).success,
  ).toBe(true);
  const drawDefinition = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const inContextDrawMatchUps = defined(
    getAllDrawMatchUps({ drawDefinition, matchUpsMap, inContext: true }).matchUps,
    'context',
  );
  const source = defined(
    inContextDrawMatchUps.find((m) => m.matchUpId === opening.matchUpId),
    'source',
  );
  const target = positionTargets({
    drawDefinition,
    inContextDrawMatchUps,
    inContextMatchUp: source,
    matchUpId: source.matchUpId,
  });
  const drawPosition = defined(target.targetMatchUps?.loserTargetDrawPosition, 'loser position');
  const receiver = defined(target.targetMatchUps?.loserMatchUp, 'loser receiver');
  const structure = defined(
    drawDefinition.structures?.find((s) => s.structureId === receiver.structureId),
    'loser structure',
  );
  const stored = defined(
    matchUpsOf(structure)?.find((m) => m.matchUpId === receiver.matchUpId),
    'raw loser receiver',
  );
  expect(source.loserMatchUpId).toBe(stored.matchUpId);
  expect(stored.drawPositions).toContain(drawPosition);
  delete stored.sideExitProvenance;
  stored.matchUpStatus = TO_BE_PLAYED;
  delete stored.winningSide;
  const key = JSON.stringify(['loser', source.structureId, source.matchUpId]);
  const side = defined(
    drawPositionSides.getDrawPositionSideNumber({
      drawDefinition,
      structureId: structure.structureId,
      drawPosition,
      matchUp: stored,
    }),
    'returning side',
  );
  return { drawDefinition, matchUpsMap, inContextDrawMatchUps, drawPosition, source, structure, stored, key, side };
}

it('a returning loser restores the carried walkover at the linked seat, pending until its opponent is seated', () => {
  const { drawDefinition, drawPosition, source, structure, stored, key, side } = returnedLoser();
  const carry = {
    sourceMatchUpId: source.matchUpId,
    matchUpStatus: WALKOVER,
    previousMatchUpStatus: WALKOVER,
  } as const;
  const args = {
    drawDefinition,
    structureId: structure.structureId,
    matchUps: [stored],
    drawPosition,
    carry,
    from: { matchUpId: 'later', roundNumber: (stored.roundNumber ?? 0) + 1 },
  };
  // the seat opposite is fed by `Main|1|2`, not yet played: nobody holds it, so the walkover waits with no winner
  const opposite = defined(
    stored.drawPositions?.find((position) => position && position !== drawPosition),
    'opposite position',
  );
  const oppositeAssignment = defined(
    structure.positionAssignments?.find((assignment) => assignment.drawPosition === opposite),
    'opposite assignment',
  );
  expect(oppositeAssignment.participantId).toBeUndefined();
  bringCarryHome(args);
  expect(stored.sideExitProvenance).toEqual({ [key]: carry });
  expect(stored.matchUpStatus).toBe(WALKOVER);
  expect(stored.winningSide).toBeUndefined();
  const before = structuredClone(drawDefinition);
  bringCarryHome(args);
  expect(drawDefinition).toEqual(before);

  // with the opponent seated, the carrier coming home awards them the walkover
  delete stored.sideExitProvenance;
  delete stored.winningSide;
  stored.matchUpStatus = TO_BE_PLAYED;
  oppositeAssignment.participantId = 'arrived-opponent';
  bringCarryHome(args);
  expect(stored.sideExitProvenance).toEqual({ [key]: carry });
  expect(stored.matchUpStatus).toBe(WALKOVER);
  expect(stored.winningSide).toBe(3 - side);
});

it('records a new arrival on the certified loser edge when the draw positions have already been stored', () => {
  const { drawDefinition, matchUpsMap, inContextDrawMatchUps, source, stored, key } = returnedLoser();
  recordSourceSideProvenance({
    drawDefinition,
    matchUpsMap,
    inContextDrawMatchUps,
    matchUp: stored,
    sourceMatchUpId: source.matchUpId,
    sourceMatchUpStatus: WALKOVER,
  });
  expect(stored.sideExitProvenance).toEqual({
    [key]: { sourceMatchUpId: source.matchUpId, previousMatchUpStatus: WALKOVER, matchUpStatus: WALKOVER },
  });
});

it('finds a stored receipt inside the requested round-robin group and declines an unknown structure', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: ROUND_ROBIN, drawSize: 8, participantsCount: 8 }],
    nonRandom: 27,
  });
  const draw = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'draws')[0];
  const group = defined(structuresOf(defined(draw.structures, 'structures')[0]), 'groups')[0];
  const match = defined(matchUpsOf(group), 'group matches')[0];
  match.sideExitProvenance = {
    [JSON.stringify(['winner', group.structureId, 'old-donor'])]: {
      sourceMatchUpId: 'old-donor',
      previousMatchUpStatus: WALKOVER,
    },
  };
  expect(receiptView(match, group.structureId, draw)).toMatchObject({
    matchUpId: match.matchUpId,
    structureId: group.structureId,
  });
  expect(receiptView(match, 'absent-group', draw)).toBeUndefined();
});

it('identifies a straight double-exit arrival from one carried side only', () => {
  const { drawDefinition, matchUpsMap, stored, key, source, side } = returnedLoser();
  const donor = defined(
    matchUpsMap.drawMatchUps.find((m) => m.matchUpId === source.matchUpId),
    'raw donor',
  );
  const read = () => producingDoubleExit({ matchUp: stored, drawDefinition, matchUpsMap });
  expect(read()).toBeUndefined();
  stored.sideExitProvenance = { [key]: { sourceMatchUpId: donor.matchUpId, previousMatchUpStatus: WALKOVER } };
  expect(read()).toBeUndefined();
  const receipt = {
    sourceMatchUpId: donor.matchUpId,
    matchUpStatus: WALKOVER,
    previousMatchUpStatus: DOUBLE_WALKOVER,
  } as const;
  stored.sideExitProvenance = { [key]: receipt };
  expect(donor.matchUpStatus).toBe(WALKOVER);
  expect(read()).toBeUndefined();
  donor.matchUpStatus = DOUBLE_WALKOVER;
  delete donor.winningSide;
  expect(read()).toBe(donor.matchUpId);
  stored.sideExitProvenance = { [side]: receipt };
  expect(read()).toBe(donor.matchUpId);
  stored.sideExitProvenance = { 1: receipt, 2: receipt };
  expect(read()).toBeUndefined();
  stored.sideExitProvenance = { [side]: { ...receipt, sourceMatchUpId: 'unknown-donor' } };
  expect(read()).toBeUndefined();
});

it('settles no stale origins in an absent draw or a draw without matches', () => {
  expect(reconcileStaleExitOrigins({})).toBeUndefined();
  expect(reconcileCarriesPastByes({})).toBeUndefined();
  const draw: DrawDefinition = { drawId: 'unpopulated', structures: [{ structureId: 'empty', matchUps: [] }] };
  const before = structuredClone(draw);
  expect(reconcileStaleExitOrigins({ drawDefinition: draw })).toBeUndefined();
  expect(draw).toEqual(before);
});

it('settles only the uniquely seated live exit left after a double exit dissolves', () => {
  const { drawDefinition, stored, source } = returnedLoser();
  const args = { drawDefinition, matchUpId: stored.matchUpId };
  const settle = () => settleRederivedDoubleExit(args);
  expect(settleRederivedDoubleExit({ ...args, matchUpId: 'absent' })).toBeUndefined();
  expect(settle()).toBeUndefined();
  const receipt = {
    sourceMatchUpId: source.matchUpId,
    matchUpStatus: WALKOVER,
    previousMatchUpStatus: WALKOVER,
  } as const;
  stored.matchUpStatus = WALKOVER;
  stored.sideExitProvenance = { [JSON.stringify(['winner', 'unknown', 'unknown'])]: receipt };
  const unknown = structuredClone(drawDefinition);
  expect(settle()).toBeUndefined();
  expect(drawDefinition).toEqual(unknown);
  stored.sideExitProvenance = { 1: receipt, 2: receipt };
  const multiple = structuredClone(drawDefinition);
  expect(
    settleRederivedDoubleExits({ drawDefinition, doubleExitsBefore: new Set([stored.matchUpId]) }),
  ).toBeUndefined();
  expect(drawDefinition).toEqual(multiple);
});

it('a linked carry belongs to its historical source and the participant on the losing side', () => {
  const { drawDefinition, source, stored, inContextDrawMatchUps, side, structure } = returnedLoser();
  const receiver = defined(
    inContextDrawMatchUps.find((m) => m.matchUpId === stored.matchUpId),
    'linked receiver',
  );
  const participant = defined(
    receiver.sides?.find((s) => s.sideNumber === side)?.participantId,
    'returning participant',
  );
  expect(standingMatchUp(inContextDrawMatchUps, structure.structureId, participant)?.matchUpId).toBe(
    receiver.matchUpId,
  );
  expect(standingMatchUp(undefined, structure.structureId, participant)).toBeUndefined();
  expect(onlyThisCarry(receiver, participant, source.matchUpId)).toBe(true);
  expect(onlyThisCarry(receiver, 'another-participant', source.matchUpId)).toBe(false);
  expect(onlyThisCarry(receiver, participant, 'another-origin')).toBe(false);
  const before = structuredClone(drawDefinition);
  expect(drawPositionRemovals({ drawDefinition, structureId: 'absent-structure', drawPosition: 1 })).toEqual({
    error: STRUCTURE_NOT_FOUND,
  });
  expect(() => refuseNonForwardAdvance(source, receiver.matchUpId, inContextDrawMatchUps)).not.toThrow();
  expect(() => refuseNonForwardAdvance(source, 'absent', inContextDrawMatchUps)).not.toThrow();
  expect(() => refuseNonForwardAdvance(source, source.matchUpId, inContextDrawMatchUps)).toThrow('same structure');
  expect(drawDefinition).toEqual(before);
});

it('bounds stale receipt reconciliation if a withdrawal returns without removing its claim', () => {
  const { drawDefinition, matchUpsMap, stored, source, key } = returnedLoser();
  stored.sideExitProvenance = {
    [key]: { sourceMatchUpId: source.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER, matchUpStatus: WALKOVER },
  };
  const before = structuredClone(drawDefinition);
  const limit = matchUpsMap.drawMatchUps.length + 1;
  let attempts = 0;
  const withdrawal = vi.spyOn(exitProvenance, 'withdrawProducedExits').mockImplementation(({ sourceMatchUpId }) => {
    expect(sourceMatchUpId).toBe(source.matchUpId);
    if (++attempts > limit) throw new Error('withdrawal exceeded the number of matches plus one');
    return [];
  });
  try {
    expect(reconcileStaleExitOrigins({ drawDefinition, matchUpsMap })).toBeUndefined();
    expect(attempts).toBe(limit);
    expect(drawDefinition).toEqual(before);
  } finally {
    withdrawal.mockRestore();
  }
});

it('keeps the opposite semifinal receipt when the side lookup cannot resolve a departing finalist', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, participantsCount: 4 }],
    nonRandom: 19,
  });
  const event = defined(tournamentRecord.events, 'events')[0];
  const drawDefinition = defined(event.drawDefinitions, 'draws')[0];
  const structure = defined(drawDefinition.structures, 'structures')[0];
  const matches = defined(matchUpsOf(structure), 'matches');
  const opening = defined(
    matches.find((match) => match.roundNumber === 1 && match.roundPosition === 1),
    'semifinal',
  );
  const other = defined(
    matches.find((match) => match.roundNumber === 1 && match.roundPosition === 2),
    'other semifinal',
  );
  const final = defined(
    matches.find((match) => match.roundNumber === 2),
    'final',
  );
  const position = defined(opening.drawPositions, 'opening positions')[0];
  final.drawPositions = [position];
  const receipt = {
    sourceMatchUpId: other.matchUpId,
    matchUpStatus: WALKOVER,
    previousMatchUpStatus: WALKOVER,
  } as const;
  const otherKey = JSON.stringify(['winner', structure.structureId, other.matchUpId]);
  final.sideExitProvenance = { [otherKey]: receipt };
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const inContextDrawMatchUps = getAllDrawMatchUps({ drawDefinition, matchUpsMap, inContext: true }).matchUps;
  const resolveSide = drawPositionSides.getDrawPositionSideNumber;
  const lookup = vi
    .spyOn(drawPositionSides, 'getDrawPositionSideNumber')
    .mockImplementation((params) => (params.matchUp?.matchUpId === final.matchUpId ? undefined : resolveSide(params)));
  try {
    const result = drawPositionRemovals({
      drawPosition: position,
      structureId: structure.structureId,
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
    });
    expect(result.drawPositionCleared).toBe(true);
    expect(final.drawPositions ?? []).not.toContain(position);
    expect(final.sideExitProvenance).toEqual({ [otherKey]: receipt });
  } finally {
    lookup.mockRestore();
  }
});
