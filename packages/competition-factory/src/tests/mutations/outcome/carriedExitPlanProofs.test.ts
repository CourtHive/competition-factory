import {
  plannedWinnerReceipt,
  producedTarget,
  producedTargetOps,
  producedTargetReason,
} from '@Mutate/matchUps/outcome/plan/producedTarget';
import { carriedReason, relabelCarryReason, withdrawnReason } from '@Mutate/matchUps/outcome/plan/carriedExit';
import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { planWrite } from '@Mutate/matchUps/outcome/write';
import { FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it } from 'vitest';

afterEach(() => engine.reset());

function firstRoundCarry() {
  const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8, participantsCount: 8 }],
    nonRandom: 19,
  });
  const draw = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'draws')[0];
  const source = defined(
    getMatchUpsMap({ drawDefinition: draw }).drawMatchUps.find(
      (entry) => entry.roundNumber === 1 && entry.roundPosition === 1,
    ),
    'opening',
  );
  const params = {
    drawId: drawIds[0],
    matchUpId: source.matchUpId,
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    propagateExitStatus: true,
  };
  const args = heldClaimInput({ params, prepared: tournamentRecord });
  const write = defined(planWrite(args.request, args.view, args.route), 'planned walkover');
  return { ...args, write };
}

it('plans the carry into its empty losing seat and leaves an occupied or attributed receiver alone', () => {
  const { view, write } = firstRoundCarry();
  const targets = view.targets;
  expect(targets.directLoserSeat?.key).toContain('"loser"');
  expect(carriedReason(view, write)).toBeUndefined();
  const seat = defined(targets.loserTargetSeat, 'landing seat');
  expect(seat.free).toBe(true);
  seat.free = false;
  expect(carriedReason(view, write)).toBe('exit');
  seat.free = true;
  const record = defined(targets.loserMatchUpRecord, 'landing record');
  targets.loserMatchUpRecord = { ...record, reasons: true };
  expect(carriedReason(view, write)).toBe('exit');
  expect(relabelCarryReason(view, write)).toBe('exit');
  targets.loserMatchUpRecord = { ...record, provenance: true };
  expect(carriedReason(view, write)).toBe('exit');
  expect(relabelCarryReason(view, write)).toBe('exit');
  targets.loserMatchUpRecord = record;
  expect(carriedReason(view, write)).toBeUndefined();
});

it('does not withdraw another origin, a convergence, or a carry that awarded a BYE', () => {
  const { view, request } = firstRoundCarry();
  const target = defined(
    view.inContextDrawMatchUps?.find((entry) => entry.matchUpId === view.targets.loserMatchUpId),
    'loser landing',
  );
  const side = defined(
    target.sides?.find((entry) => entry.sideNumber === 2),
    'opposite side',
  );
  const withdrawn = { matchUpStatus: TO_BE_PLAYED, loserWins: false } as const;
  const arrival = {
    sourceMatchUpId: request.matchUpId,
    previousMatchUpStatus: WALKOVER,
    matchUpStatus: WALKOVER,
  } as const;
  view.targets.loserMatchUpCarriesSourceExit = true;
  target.sideExitProvenance = { 1: arrival };
  expect(withdrawnReason(view, withdrawn)).toBeUndefined();
  expect(withdrawnReason(view, { ...withdrawn, loserWins: true })).toBe('exit');
  target.sideExitProvenance = { 1: arrival, 2: { ...arrival, sourceMatchUpId: 'other' } };
  expect(withdrawnReason(view, withdrawn)).toBe('exit');
  target.sideExitProvenance = { 1: arrival };
  target.winningSide = 2;
  side.bye = true;
  expect(withdrawnReason(view, withdrawn)).toBe('exit');
});

it('keys the pending exit to its winner feeder and declines a receiver that already holds a decision', () => {
  const { view, request } = firstRoundCarry();
  const source = defined(
    view.inContextDrawMatchUps?.find((match) => match.matchUpId === request.matchUpId),
    'opening',
  );
  const target = defined(producedTarget(view, source, DOUBLE_WALKOVER), 'winner target');
  expect(producedTargetReason(view, source, target, true)).toBe(true);
  const key = JSON.stringify(['winner', source.structureId, source.matchUpId]);
  expect(producedTargetOps(view, target, source.matchUpId, DOUBLE_WALKOVER)).toContainEqual({
    op: 'mergeSideExitProvenance',
    matchUpId: target.entry.matchUpId,
    provenance: {
      [key]: { sourceMatchUpId: source.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER, matchUpStatus: WALKOVER },
    },
  });
  expect(plannedWinnerReceipt(view, undefined, target.entry, source, target.fedSide)).toBeUndefined();
  target.entry.sideExitProvenance = {
    [target.awardedSide]: { sourceMatchUpId: 'other', previousMatchUpStatus: WALKOVER },
  };
  expect(producedTargetReason(view, source, target, true)).toBe(false);
  delete target.entry.sideExitProvenance;
  target.entry.winningSide = target.awardedSide;
  expect(producedTargetReason(view, source, target, true)).toBe(false);
});
