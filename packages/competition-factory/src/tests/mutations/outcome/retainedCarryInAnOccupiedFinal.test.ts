import { OCCUPIED_FINAL_CLEARS, play } from '@Tests/testHarness/outcome/directionFixtures';
import { retainedCarriedAwardOps } from '@Mutate/matchUps/outcome/plan/terminalAward';
import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { defined } from '@Tests/helpers/defined';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import type { OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import { setSubscriptions } from '@Global/state/globalState';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

afterEach(() => {
  engine.reset();
  setSubscriptions({ subscriptions: {} });
});

it('a reserved final keeps the certified winner receipt and refuses a positional or mismatched award', () => {
  const [, scenario] = defined(
    OCCUPIED_FINAL_CLEARS.find(
      ([name]) => name === 'occupied final relay: WALKOVER/DOUBLE_WALKOVER/DOUBLE_WALKOVER/clear',
    ),
    'occupied final',
  );
  expect(play('v2', scenario).results[0].success).toBe(true);
  const prepared = defined(engine.getTournament().tournamentRecord, 'tournament');
  const draw = defined(defined(prepared.events, 'events')[0].drawDefinitions, 'draws')[0];
  const final = defined(
    engine
      .allDrawMatchUps({ drawId: draw.drawId, inContext: true })
      .matchUps?.find(
        (m) => m.structureName === 'Consolation' && !m.winnerMatchUpId && m.matchUpStatus === WALKOVER && m.winningSide,
      ),
    'awarded final',
  );
  const carrier = defined(
    final.sides?.find((s) => s.sideNumber !== final.winningSide && s.participantId),
    'carrier',
  );
  const vacated = defined(
    final.sides?.find((s) => s.sideNumber === final.winningSide),
    'reserved side',
  );
  expect(vacated.participantId).toBeUndefined();
  const carrierDrawPosition = defined(carrier.drawPosition, 'held position');
  const reserved = defined(vacated.drawPosition, 'reserved position');
  const raw = defined(
    getMatchUpsMap({ drawDefinition: draw }).drawMatchUps.find((m) => m.matchUpId === final.matchUpId),
    'stored final',
  );
  const provenance = defined(raw.sideExitProvenance, 'receipt');
  const [key] = Object.keys(provenance);
  const [kind, structureId, donorId] = JSON.parse(key);
  expect(kind).toBe('winner');
  const args = heldClaimInput({
    prepared,
    params: { drawId: draw.drawId, matchUpId: donorId, outcome: {}, propagateExitStatus: true },
  });
  const award = {
    matchUpId: final.matchUpId,
    carrierDrawPosition,
    participantId: defined(carrier.participantId, 'participant'),
    matchUpStatus: WALKOVER,
    provenance,
  } as const;
  const donor = defined(
    args.view.inContextDrawMatchUps?.find((m) => m.matchUpId === donorId),
    'donor',
  );
  expect(donor.structureId).toBe(structureId);
  expect(donor.winnerMatchUpId).toBe(final.matchUpId);
  const op = {
    op: 'clearMatchUpBye',
    matchUpId: donorId,
    drawPosition: reserved,
    retainedCarriedAward: award,
  } as const;
  const rebuild = (ops: OutcomeOp[]) => {
    expect(ops.at(-1)).toEqual({
      op: 'setMatchUpDrawPositions',
      matchUpId: final.matchUpId,
      drawPositions: [carrierDrawPosition, reserved].sort((a, b) => a - b),
    });
    return { view: args.view };
  };
  const plan = { ...args, rebuild };
  expect(retainedCarriedAwardOps(plan, [op])).toContainEqual({
    op: 'setSideExitProvenance',
    matchUpId: final.matchUpId,
    provenance,
  });
  expect(retainedCarriedAwardOps(plan, [op, op])).toBeUndefined();
  expect(
    retainedCarriedAwardOps(plan, [{ ...op, retainedCarriedAward: { ...award, participantId: 'other' } }]),
  ).toBeUndefined();
  expect(retainedCarriedAwardOps(plan, [op], { ops: [], participantId: 'unexpected-arrival' })).toBeUndefined();
  expect(
    retainedCarriedAwardOps(plan, [{ ...op, retainedCarriedAward: { ...award, provenance: { 1: provenance[key] } } }]),
  ).toBeUndefined();
});
