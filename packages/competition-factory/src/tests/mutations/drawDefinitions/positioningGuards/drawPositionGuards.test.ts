import { propagateConsolationBye, propagateLineUp } from '@Mutate/matchUps/drawPositions/drawPositionPlacement';
import { directLoser, propagateLoserLineUp } from '@Mutate/matchUps/drawPositions/directLoser';
import { directScoredParticipants } from '@Mutate/matchUps/drawPositions/directParticipants';
import { findAdvancementMatchUp } from '@Mutate/matchUps/drawPositions/progressExitStatus';
import { exchangeMatchUpPositions } from '@Mutate/matchUps/drawPositions/swapWinnerLoser';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION, FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { MISSING_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';

/**
 * Guards on malformed input to the positioning internals, found by a type-annotation pass. Each case hands an internal
 * function a structure the generators never produce (a missing roundPosition, drawPosition, roundNumber, sideNumber or
 * stored matchUp) and asserts it is refused or left alone rather than thrown on or written to a guessed seat.
 */

function fmlcDraw(completeAllMatchUps = false) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 }],
    completeAllMatchUps,
    nonRandom: 1,
  });
  const drawDefinition: any = tournamentRecord.events?.[0].drawDefinitions?.[0];
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const inContext: any[] = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ?? [];
  const [main, consolation] = drawDefinition.structures;
  const loserLink = drawDefinition.links.find((link: any) => link.linkCondition === FIRST_MATCHUP);
  const at = (structureId: string, roundNumber: number, roundPosition: number) =>
    inContext.find(
      (m) => m.structureId === structureId && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
    );
  return { tournamentRecord, drawDefinition, matchUpsMap, inContext, main, consolation, loserLink, at };
}

const lineUp = [{ participantId: 'line-player', collectionAssignments: [] }];

it('reserves no consolation BYE for a loser target that holds no drawPosition', () => {
  const { tournamentRecord, drawDefinition, matchUpsMap, main, consolation, loserLink, at } = fmlcDraw(true);
  const before = JSON.stringify(consolation.positionAssignments);

  const result: any = propagateConsolationBye({
    updatedDrawPositions: at(main.structureId, 2, 1).drawPositions,
    loserMatchUp: at(consolation.structureId, 2, 1),
    loserTargetDrawPosition: undefined,
    structureId: main.structureId,
    loserTargetLink: loserLink,
    isByeMatchUp: false,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    event: undefined,
  });

  expect(result?.error).toBeUndefined();
  expect(JSON.stringify(consolation.positionAssignments)).toEqual(before);
});

it('writes no line-up to a guessed side when the advancing dual has no roundPosition', () => {
  const { tournamentRecord, drawDefinition, matchUpsMap, main, at } = fmlcDraw();
  const winnerMatchUp = at(main.structureId, 2, 1);
  const stored: any = matchUpsMap.drawMatchUps.find((m) => m.matchUpId === winnerMatchUp.matchUpId);
  // roundPosition 2 advances to side 2 of round 2 position 1; without it side 1 was assumed
  const dualMatchUp = { ...at(main.structureId, 1, 2), roundPosition: undefined, sides: [{ sideNumber: 1, lineUp }] };

  propagateLineUp({
    projectedWinningSide: 1,
    stack: 'test',
    tournamentRecord,
    drawDefinition,
    winnerMatchUp,
    dualMatchUp,
    matchUpsMap,
    event: undefined,
  });

  expect(stored.sides?.some((side: any) => side.lineUp)).toBeFalsy();
});

it('propagates no line-up when the stored winner matchUp is missing from the map', () => {
  const { tournamentRecord, drawDefinition, main, at } = fmlcDraw();
  const dualMatchUp = { ...at(main.structureId, 1, 1), sides: [{ sideNumber: 1, lineUp }] };

  expect(() =>
    propagateLineUp({
      winnerMatchUp: at(main.structureId, 2, 1),
      matchUpsMap: { drawMatchUps: [] },
      projectedWinningSide: 1,
      stack: 'test',
      tournamentRecord,
      drawDefinition,
      dualMatchUp,
      event: undefined,
    }),
  ).not.toThrow();
});

it('refuses a round-two FIRST_MATCHUP loser target that holds no drawPositions', () => {
  const { tournamentRecord, drawDefinition, matchUpsMap, inContext, main, consolation, loserLink, at } = fmlcDraw();
  const loserMatchUp = { ...at(consolation.structureId, 2, 1), drawPositions: [] };

  const result: any = directLoser({
    loserMatchUpDrawPositionIndex: 1,
    inContextDrawMatchUps: inContext,
    sourceMatchUpStatus: COMPLETED,
    loserDrawPosition: at(main.structureId, 1, 1).drawPositions[1],
    loserTargetLink: loserLink,
    tournamentRecord,
    drawDefinition,
    loserMatchUp,
    matchUpsMap,
  });

  expect(result.error).toEqual(MISSING_DRAW_POSITION);
});

it('writes no loser line-up to a guessed side when a first-round dual has no roundPosition', () => {
  const { tournamentRecord, drawDefinition, matchUpsMap, main, consolation, at } = fmlcDraw();
  const loserMatchUp = at(consolation.structureId, 1, 1);
  const stored: any = matchUpsMap.drawMatchUps.find((m) => m.matchUpId === loserMatchUp.matchUpId);
  const dualMatchUp = { ...at(main.structureId, 1, 1), roundPosition: undefined, sides: [{ sideNumber: 2, lineUp }] };

  propagateLoserLineUp({
    targetStructureId: consolation.structureId,
    loserParticipantId: at(main.structureId, 1, 1).sides[1].participantId,
    projectedWinningSide: 1,
    stack: 'test',
    tournamentRecord,
    drawDefinition,
    loserMatchUp,
    dualMatchUp,
    matchUpsMap,
    event: undefined,
  });

  expect(stored.sides).toBeUndefined();
});

it('propagates no loser line-up when the stored loser matchUp is missing from the map', () => {
  const { tournamentRecord, drawDefinition, main, consolation, at } = fmlcDraw();
  const dualMatchUp = { ...at(main.structureId, 1, 1), sides: [{ sideNumber: 2, lineUp }] };

  expect(() =>
    propagateLoserLineUp({
      loserMatchUp: at(consolation.structureId, 1, 1),
      matchUpsMap: { drawMatchUps: [] },
      targetStructureId: consolation.structureId,
      loserParticipantId: at(main.structureId, 1, 1).sides[1].participantId,
      projectedWinningSide: 1,
      stack: 'test',
      tournamentRecord,
      drawDefinition,
      dualMatchUp,
      event: undefined,
    }),
  ).not.toThrow();
});

it('refuses a BYE target that holds no drawPositions', () => {
  const { tournamentRecord, drawDefinition, matchUpsMap, main, consolation, at } = fmlcDraw();
  const matchUp = at(main.structureId, 1, 1);
  // malformed on purpose: a BYE target with no drawPositions, which `positionTargets` never returns
  const targetData: any = {
    targetLinks: { byeTargetLink: { target: { structureId: consolation.structureId } } },
    targetMatchUps: { byeMatchUp: { drawPositions: [] } },
  };

  const result: any = directScoredParticipants(
    {
      targetData,
      matchUpId: matchUp.matchUpId,
      inContextDrawMatchUps: [],
      matchUpStatus: COMPLETED,
      structure: main,
      tournamentRecord,
      drawDefinition,
      winningSide: 1,
      matchUpsMap,
      matchUp,
    },
    matchUp.drawPositions,
    undefined,
    'test',
  );

  expect(result.error).toEqual(MISSING_DRAW_POSITION);
});

it('finds where a carrier advanced from a holder with no roundNumber by its winner edge', () => {
  const { main, at, inContext } = fmlcDraw(true);
  const holder = { ...at(main.structureId, 1, 1), roundNumber: undefined };
  const advancement = at(main.structureId, 2, 1);
  const carrier = advancement.sides.find((side: any) => holder.drawPositions.includes(side.drawPosition));

  const found = findAdvancementMatchUp(inContext, holder, carrier.participantId);

  expect(found?.matchUpId).toEqual(advancement.matchUpId);
});

it('leaves a stored side with no sideNumber alone when a winner swap re-sides the matchUp', () => {
  const { drawDefinition, main } = fmlcDraw(true);
  const matchUp = main.matchUps.find((m: any) => m.roundNumber === 1 && m.roundPosition === 1);
  matchUp.sides = [{ lineUp }];
  const [positionA, positionB] = matchUp.drawPositions;

  exchangeMatchUpPositions({ structureId: main.structureId, drawDefinition, positionA, positionB, matchUp });

  expect(matchUp.sides[0].sideNumber).toBeUndefined();
});
