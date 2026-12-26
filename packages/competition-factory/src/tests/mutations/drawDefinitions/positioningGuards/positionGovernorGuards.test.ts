import { conditionallyDisableLinkPositioning } from '@Mutate/drawDefinitions/positionGovernor/conditionallyDisableLinkPositioning';
import { getSeedOrderByePositions } from '@Mutate/drawDefinitions/positionGovernor/byePositioning/getSeedOrderedByePositions';
import { getUnseededByePositions } from '@Mutate/drawDefinitions/positionGovernor/byePositioning/getUnseededByePositions';
import { randomUnseededSeparation } from '@Mutate/drawDefinitions/positionGovernor/randomUnseededSeparation';
import { qualifierProgression } from '@Mutate/drawDefinitions/positionGovernor/qualifierProgression';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';
import { advanceByeAdvancedDrawPosition } from '@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement';
import { getExitArrivalSideNumber } from '@Mutate/drawDefinitions/positionGovernor/heldExitWork';

// constants
import { MISSING_MATCHUP, MISSING_QUALIFIED_PARTICIPANTS } from '@Constants/errorConditionConstants';
import { QUALIFYING, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM_EVENT } from '@Constants/eventConstants';

/**
 * Guards on malformed input to the positioning internals, found by a type-annotation pass. Each case hands an internal
 * function a structure the generators never produce and asserts it is handled rather than thrown on or mis-read.
 */

function qualifyingDraw(drawType?: string) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [{ structureProfiles: [{ drawSize: 8, qualifyingPositions: drawType ? 2 : 4, drawType }] }],
        drawSize: 16,
      },
    ],
    completeAllMatchUps: !!drawType,
    nonRandom: 1,
  });
  const event: any = tournamentRecord.events?.[0];
  const drawDefinition: any = event.drawDefinitions[0];
  const qualifying = drawDefinition.structures.find((structure: any) => structure.stage === QUALIFYING);
  return { tournamentRecord, event, drawDefinition, qualifying };
}

it('applies modifications to the tieMatchUps of a modified dual when structures are attached', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ eventType: TEAM_EVENT, drawSize: 4 }],
    setState: true,
  });
  const dual: any = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((matchUp: any) => matchUp.tieMatchUps?.length);
  const tieMatchUpId = dual.tieMatchUps[0].matchUpId;

  const result: any = tournamentEngine.attachStructures({
    matchUpModifications: [
      { matchUp: { matchUpId: dual.matchUpId, tieMatchUps: [{ matchUpId: tieMatchUpId, notes: 'modified' }] } },
    ],
    structures: [],
    drawId,
  });
  expect(result.success).toEqual(true);

  const { matchUp } = tournamentEngine.findMatchUp({ drawId, matchUpId: tieMatchUpId });
  expect(matchUp?.notes).toEqual('modified');
});

it('places seed-ordered BYEs from a supplied seed-block result that omits validSeedBlocks', () => {
  const { drawDefinition } = qualifyingDraw();
  const structure = drawDefinition.structures.find((s: any) => s.stage !== QUALIFYING);
  const relevantMatchUps = structure.matchUps.filter((matchUp: any) => matchUp.roundNumber === 1);

  const placed = () =>
    getSeedOrderByePositions({
      provisionalPositioning: undefined,
      appliedPolicies: undefined,
      seedingProfile: undefined,
      seedBlockInfo: {},
      byesToPlace: 2,
      relevantMatchUps,
      drawDefinition,
      structure,
    });

  expect(placed).not.toThrow();
});

it('keeps every unseeded BYE position for a qualifying structure without a roundLimit', () => {
  const { drawDefinition, qualifying } = qualifyingDraw();
  // an unpositioned structure: every seat is open to a BYE
  for (const assignment of qualifying.positionAssignments) {
    delete assignment.participantId;
    delete assignment.bye;
  }
  const roundLimit = qualifying.roundLimit;
  const args = {
    provisionalPositioning: undefined,
    seedOrderByePositions: [],
    isLuckyStructure: false,
    appliedPolicies: undefined,
    structure: qualifying,
    isFeedIn: false as const,
    random: undefined,
    seedLimit: 0,
    drawDefinition,
  };
  const withLimit = getUnseededByePositions(args).unseededByePositions;
  expect(roundLimit).toBeDefined();
  expect(withLimit.length).toBeGreaterThan(0);

  delete qualifying.roundLimit;
  const withoutLimit = getUnseededByePositions(args).unseededByePositions;

  expect([...withoutLimit].sort()).toEqual([...withLimit].sort());
});

it('ignores a structure that could not be found when disabling link positioning', () => {
  expect(() => conditionallyDisableLinkPositioning({ structure: undefined, drawPositions: [1] })).not.toThrow();
});

it('refuses a BYE-advanced double exit whose next stored matchUp is missing', () => {
  // an empty cascade: the refusal reads only the missing stored matchUp
  const emptyCascade = {
    nextWinnerMatchUpDrawPositions: [],
    nextWinnerMatchUpHasDrawPosition: false,
    noContextNextWinnerMatchUp: undefined,
    inContextDrawMatchUps: [],
    nextWinnerMatchUp: {},
    drawDefinition: {},
    matchUpStatus: undefined,
    targetMatchUp: {},
    matchUpsMap: { drawMatchUps: [] },
    params: {},
    stack: 'test',
    EXIT: undefined,
  } as unknown as Parameters<typeof advanceByeAdvancedDrawPosition>[0];
  const result: any = advanceByeAdvancedDrawPosition(emptyCascade);

  expect(result.error).toEqual(MISSING_MATCHUP);
});

it('names no arrival side when a feeder of the target has no roundPosition', () => {
  // only what the arrival side reads of a matchUp in context
  const drawPositions: number[] = [];
  const nextWinnerMatchUp = { matchUpId: 'target', drawPositions } as HydratedMatchUp;
  const sourceMatchUp = {
    winnerMatchUpId: 'target',
    matchUpId: 'source',
    roundPosition: 1,
    drawPositions,
  } as HydratedMatchUp;
  const unordered = { matchUpId: 'unordered', winnerMatchUpId: 'target', drawPositions } as HydratedMatchUp;

  const side = getExitArrivalSideNumber({
    inContextDrawMatchUps: [unordered, sourceMatchUp],
    nextWinnerMatchUp,
    sourceMatchUp,
  });

  expect(side).toBeUndefined();
});

it('adds no undefined qualifier for a group finisher whose assignment holds no participant', () => {
  const { tournamentRecord, event, drawDefinition, qualifying } = qualifyingDraw(ROUND_ROBIN);
  // every group's winner loses its participantId while its tally stands
  for (const group of qualifying.structures) {
    for (const assignment of group.positionAssignments) {
      if (assignment.tally?.groupOrder === 1) delete assignment.participantId;
    }
  }

  const result: any = qualifierProgression({ tournamentRecord, drawDefinition, event });

  expect(result.error).toEqual(MISSING_QUALIFIED_PARTICIPANTS);
});

it('separates unseeded participants in a round robin whose group omits positionAssignments', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: ROUND_ROBIN, drawSize: 8, automated: false }],
    nonRandom: 1,
  });
  const event: any = tournamentRecord.events?.[0];
  const drawDefinition: any = event.drawDefinitions[0];
  const [structure] = drawDefinition.structures;
  delete structure.structures[1].positionAssignments;
  const participants: any[] = tournamentRecord.participants ?? [];

  expect(() =>
    randomUnseededSeparation({
      avoidance: { policyAttributes: [{ key: 'person.nationalityCode' }] },
      unseededParticipantIds: participants.map(({ participantId }) => participantId),
      structureId: structure.structureId,
      unseededByePositions: [],
      tournamentRecord,
      drawDefinition,
      participants,
      drawSize: 8,
      event,
    } as any),
  ).not.toThrow();
});
