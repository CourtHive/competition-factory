import { OCCUPIED_FINAL_CLEARS, play } from '@Tests/testHarness/outcome/directionFixtures';
import { retainedCarriedAwardOps } from '@Mutate/matchUps/outcome/plan/terminalAward';
import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import type { OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setSubscriptions({ subscriptions: {} });
});

/**
 * The final holds the carrier's exit, pending: a winner is set only where a seat is held, and the seat the produced
 * exit reserved holds nobody yet. With nobody arriving there the retained carry writes nothing; the arrival who takes
 * that seat is awarded the exit, under the certified winner receipt. A positional receipt, a second retained award, or
 * an arrival other than the one seated is refused.
 */
it('a reserved final keeps the certified winner receipt and awards the exit only to the arrival seated there', () => {
  const [, scenario] = defined(
    OCCUPIED_FINAL_CLEARS.find(
      ([name]) => name === 'occupied final relay: WALKOVER/DOUBLE_WALKOVER/DOUBLE_WALKOVER/clear',
    ),
    'occupied final',
  );
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  expect(play(scenario).results[0].success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  const prepared = defined(engine.getTournament().tournamentRecord, 'tournament');
  const draw = defined(defined(prepared.events, 'events')[0].drawDefinitions, 'draws')[0];
  const final = defined(
    engine
      .allDrawMatchUps({ drawId: draw.drawId, inContext: true })
      .matchUps?.find((m) => m.structureName === 'Consolation' && !m.winnerMatchUpId && m.matchUpStatus === WALKOVER),
    'pending final',
  );
  expect(final.winningSide).toBeUndefined();
  const carrier = defined(
    final.sides?.find((s) => s.participantId),
    'carrier',
  );
  const vacated = defined(
    final.sides?.find((s) => s.sideNumber !== carrier.sideNumber),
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
  // the view once the arrival takes the reserved seat
  const seated = {
    ...args.view,
    inContextDrawMatchUps: args.view.inContextDrawMatchUps?.map((m) =>
      m.matchUpId === final.matchUpId
        ? {
            ...m,
            sides: m.sides?.map((s) => (s.sideNumber === vacated.sideNumber ? { ...s, participantId: 'arriving' } : s)),
          }
        : m,
    ),
  };
  const rebuild = (ops: OutcomeOp[]) => {
    expect(ops.at(-1)).toEqual({
      op: 'setMatchUpDrawPositions',
      matchUpId: final.matchUpId,
      drawPositions: [carrierDrawPosition, reserved].sort((a, b) => a - b),
    });
    return { view: seated };
  };
  const plan = { ...args, rebuild };
  const arriving = { ops: [], participantId: 'arriving' };

  // nobody arrives: the carry waits, pending, and nothing is reserved or awarded
  expect(retainedCarriedAwardOps(plan, [op])).toEqual([]);

  // the arrival seated in the reserved seat wins the exit, the receipt kept
  const awarded = defined(retainedCarriedAwardOps(plan, [op], arriving), 'awarded');
  expect(awarded).toContainEqual({ op: 'setSideExitProvenance', matchUpId: final.matchUpId, provenance });
  expect(awarded).toContainEqual(
    expect.objectContaining({
      op: 'setMatchUpResult',
      matchUpId: final.matchUpId,
      matchUpStatus: WALKOVER,
      winningSide: vacated.sideNumber,
    }),
  );

  expect(retainedCarriedAwardOps(plan, [op, op], arriving)).toBeUndefined();
  expect(
    retainedCarriedAwardOps(plan, [{ ...op, retainedCarriedAward: { ...award, participantId: 'other' } }], arriving),
  ).toBeUndefined();
  expect(retainedCarriedAwardOps(plan, [op], { ops: [], participantId: 'unexpected-arrival' })).toBeUndefined();
  expect(
    retainedCarriedAwardOps(
      plan,
      [{ ...op, retainedCarriedAward: { ...award, provenance: { 1: provenance[key] } } }],
      arriving,
    ),
  ).toBeUndefined();
});
