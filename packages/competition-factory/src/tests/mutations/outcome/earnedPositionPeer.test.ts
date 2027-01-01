import { eligiblePeer } from '@Mutate/matchUps/outcome/plan/producedConvergence';
import { claimEdges } from '@Mutate/matchUps/outcome/plan/placementClaims';
import { buildOutcomeView } from '@Mutate/matchUps/outcome/view';
import { expect, it } from 'vitest';

// constants and types
import { BYE, COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { LOSER, TOP_DOWN, WINNER, ROUND_OUTCOME } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

function match(matchUpId: string, structureId: string, roundNumber: number): HydratedMatchUp {
  return {
    tournamentId: 'event-day',
    eventId: 'event',
    drawId: 'draw',
    matchUpId,
    structureId,
    roundNumber,
    roundPosition: 1,
    matchUpStatus: TO_BE_PLAYED,
    drawPositions: [1, 2],
    sides: [
      { sideNumber: 1, drawPosition: 1 },
      { sideNumber: 2, drawPosition: 2 },
    ],
  };
}

function emptyView() {
  return buildOutcomeView({ request: { flags: { propagateRetirementAsExit: false } } });
}

it('an empty feed arm needs an actual reserved position', () => {
  const view = emptyView();
  const entry = { ...match('target', 'home', 2), feedRound: true };
  expect(eligiblePeer(view, true, entry, undefined, {})).toBeUndefined();
  expect(eligiblePeer(view, true, entry, undefined, { drawPosition: 1 })).toStrictEqual({ kind: 'open' });
});

it('a side cannot earn an award before the feeder has a result', () => {
  const view = emptyView();
  const entry = match('target', 'home', 2);
  const feeder = match('origin', 'home', 1);
  const side = { drawPosition: 1, participantId: 'player' };
  expect(eligiblePeer(view, true, entry, feeder, side)).toBeUndefined();
  const won: HydratedMatchUp = { ...feeder, matchUpStatus: COMPLETED, winningSide: 1 };
  expect(eligiblePeer(view, true, entry, won, side)).toStrictEqual({ kind: 'entrant', participantId: 'player' });
});

it.each([WINNER, LOSER] as const)('only the position reserved by a %s link waits for another structure', (linkType) => {
  const from = {
    ...match('source', 'away', 1),
    ...(linkType === WINNER ? { winnerMatchUpId: 'gate' } : { loserMatchUpId: 'gate' }),
  };
  const gate: HydratedMatchUp = {
    ...match('gate', 'home', 2),
    hasFedDrawPosition: true,
    winnerMatchUpId: 'target',
    matchUpStatus: BYE,
  };
  const entry = match('target', 'home', 3);
  const drawDefinition: DrawDefinition = {
    drawId: 'draw',
    structures: [
      { structureId: 'away', finishingPosition: ROUND_OUTCOME, matchUps: [from] },
      { structureId: 'home', finishingPosition: ROUND_OUTCOME, matchUps: [gate, entry] },
    ],
    links: [
      {
        linkType,
        source: { structureId: 'away', roundNumber: 1 },
        target: { structureId: 'home', roundNumber: 2, feedProfile: TOP_DOWN },
      },
    ],
  };
  const draw = { drawDefinition, inContextDrawMatchUps: [from, gate, entry] };
  const targets = claimEdges(draw, from).targetMatchUps;
  expect(linkType === WINNER ? targets?.winnerTargetDrawPosition : targets?.loserTargetDrawPosition).toBe(1);
  const view = { ...emptyView(), ...draw };
  expect(eligiblePeer(view, true, entry, gate, { drawPosition: 1 })).toBeUndefined();
  expect(eligiblePeer(view, true, entry, gate, { drawPosition: 2 })).toStrictEqual({ kind: 'position' });
});
