import { reenteredReason } from '@Mutate/matchUps/outcome/plan/directionReasons';
import { firstMatchReservationOps } from '@Mutate/matchUps/outcome/plan/byeChain';
import { unnamedLoserBye } from '@Mutate/matchUps/outcome/plan/firstMatchBye';
import { earnedPosition } from '@Mutate/matchUps/outcome/plan/placementClaims';
import { planDirection } from '@Mutate/matchUps/outcome/direction';
import { awaitedSides } from '@Mutate/matchUps/outcome/plan/awaitedOpponent';
import { buildOutcomeView } from '@Mutate/matchUps/outcome/view';
import { expect, it } from 'vitest';

// constants and types
import { FIRST_MATCHUP, ROUND_OUTCOME } from '@Constants/drawDefinitionConstants';
import { BYE, COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

function secondWinner(): HydratedMatchUp {
  return {
    tournamentId: 't',
    eventId: 'e',
    drawId: 'd',
    structureId: 'home',
    roundNumber: 1,
    roundPosition: 1,
    matchUpId: 'won',
    winnerMatchUpId: 'gate',
    drawPositions: [7, 3],
    sides: [
      { sideNumber: 2, drawPosition: 7, participantId: 'B' },
      { sideNumber: 1, drawPosition: 3 },
    ],
    matchUpStatus: COMPLETED,
    winningSide: 2,
  };
}

const request = { matchUpId: 'won', winningSide: 2, flags: { propagateRetirementAsExit: false } };
const open = () => {
  const view = buildOutcomeView({ request });
  view.participants.requireForScoring = false;
  return view;
};

it('takes side two from the number on the side even when its player and position are first', () => {
  const won = secondWinner();
  const drawDefinition: DrawDefinition = {
    drawId: 'd',
    structures: [
      {
        structureId: 'home',
        finishingPosition: ROUND_OUTCOME,
        matchUps: [won],
        positionAssignments: [{ drawPosition: 7, participantId: 'B' }, { drawPosition: 3 }],
      },
    ],
  };
  const view = buildOutcomeView({ request, drawDefinition, inContextDrawMatchUps: [won] });
  expect(view.targets.sideParticipantIds).toStrictEqual({ 1: undefined, 2: 'B' });
  expect(view.targets.sideDrawPositions).toStrictEqual({ 1: 3, 2: 7 });
  view.targets.winnerMatchUpId = 'gate';
  view.targets.winner = {
    structureId: 'home',
    matchUpStatus: TO_BE_PLAYED,
    drawPositions: [7],
    carriesExit: false,
    carriedStatuses: [],
    holdsResult: false,
    hasBye: false,
  };
  view.targets.loserMatchUpId = 'back';
  view.isTeam = true;
  const direction = planDirection(request, view, 'winner');
  expect(direction?.winner).toStrictEqual({ matchUpId: 'gate', participantId: 'B' });
  expect(direction?.loser).toBeUndefined();
  const write = { winningSide: 2, matchUpStatus: COMPLETED, scoredTime: true } as const;
  expect(reenteredReason({ request, view, write, direction })).toBe('loser');
  view.targets.sideParticipantIds = {};
  expect(reenteredReason({ request, view, write, direction })).toBeUndefined();
});

it('follows the position that side two won through a newly reserved bye', () => {
  const won = secondWinner();
  const gate: HydratedMatchUp = {
    ...won,
    matchUpId: 'gate',
    winnerMatchUpId: 'final',
    winningSide: undefined,
    matchUpStatus: TO_BE_PLAYED,
    drawPositions: [9, 7],
    sides: [
      { sideNumber: 2, drawPosition: 9 },
      { sideNumber: 1, drawPosition: 7 },
    ],
  };
  const final = { ...gate, matchUpId: 'final', winnerMatchUpId: undefined, drawPositions: [], sides: [] };
  const draw = { drawDefinition: { drawId: 'd', structures: [] }, inContextDrawMatchUps: [won, gate, final] };
  const view = { ...open(), ...draw };
  expect(earnedPosition(draw, gate, 7)).toBe(true);
  expect(earnedPosition(draw, gate, 3)).toBe(false);
  const onward = () =>
    firstMatchReservationOps(view, {
      kind: 'reserve',
      structureId: 'home',
      drawPositions: [9, 7],
      matchUpId: 'gate',
      drawPosition: 9,
    }).find((o) => o.op === 'setMatchUpDrawPositions');
  expect(onward()).toMatchObject({ matchUpId: 'final', drawPositions: [7] });
  won.winningSide = 1;
  expect(onward()).toBeUndefined();
});

it.each([2, 3])('reserves the first loser seat linked to round %i when side two won', (targetRoundNumber) => {
  const view = open();
  view.inContextDrawMatchUps = [secondWinner()];
  view.targets = {
    ...view.targets,
    sideParticipantIds: { 2: 'B' },
    priorWinsBefore: { 1: 1, 2: 0 },
    loserMatchUpRoundNumber: targetRoundNumber,
    loserLink: { linkCondition: FIRST_MATCHUP, targetRoundNumber },
    loserTargetSeat: { free: true, bye: false, opponentBye: false, opponentHeld: false },
    loserStructureId: 'back',
    loserTargetDrawPosition: 5,
  };
  expect(unnamedLoserBye(view, 2)).toStrictEqual({ structureId: 'back', drawPosition: 5 });
  expect(unnamedLoserBye(view, 1)).toBeUndefined();
  expect(
    unnamedLoserBye({ ...view, targets: { ...view.targets, loserMatchUpRoundNumber: targetRoundNumber + 1 } }, 2),
  ).toBeUndefined();
});

it('identifies the unfilled second side even when it comes first', () => {
  const won = secondWinner();
  const gate: HydratedMatchUp = {
    ...won,
    matchUpId: 'gate',
    winnerMatchUpId: undefined,
    winningSide: undefined,
    matchUpStatus: TO_BE_PLAYED,
    drawPositions: [7, 1],
    sides: [
      { sideNumber: 2, drawPosition: 7 },
      { sideNumber: 1, drawPosition: 1, participantId: 'A' },
    ],
  };
  const view = { ...open(), drawDefinition: { drawId: 'd', structures: [] }, inContextDrawMatchUps: [won, gate] };
  won.winningSide = undefined;
  won.matchUpStatus = TO_BE_PLAYED;
  expect(awaitedSides(view, 'gate')).toStrictEqual([2]);
  won.matchUpStatus = BYE;
  won.sides = [
    { sideNumber: 2, drawPosition: 7 },
    { sideNumber: 1, drawPosition: 3, bye: true },
  ];
  expect(awaitedSides(view, 'gate')).toStrictEqual([]);
});
