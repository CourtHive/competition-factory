import { withdrawRelayedExit } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { prepareC26EarlierBye } from '@Tests/testHarness/outcome/directionFixtures';
import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import { findOwedCarry } from '@Mutate/matchUps/matchUpStatus/reconcileCarriesPastByes';
import { carriedByeReplay } from '@Mutate/matchUps/outcome/plan/carriedByeSeat';
import { createWorkingView } from '@Mutate/matchUps/outcome/overlay';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { BYE, COMPLETED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { defined } from '@Tests/helpers/defined';
import { setClock } from '@Tools/clock';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

afterEach(() => {
  setClock();
  engine.reset();
});

function unsettledLanding() {
  const { prepared } = prepareC26EarlierBye('SINGLES', WALKOVER, false);
  const event = defined(prepared.events, 'events')[0];
  const drawDefinition = defined(event.drawDefinitions, 'draws')[0];
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const matches = defined(
    getAllDrawMatchUps({ tournamentRecord: prepared, event, drawDefinition, matchUpsMap, inContext: true }).matchUps,
    'matches',
  );
  const bye = defined(
    matches.find(
      (match) =>
        match.matchUpStatus === BYE &&
        Object.values(match.sideExitProvenance ?? {}).some((entry) => entry.matchUpStatus === WALKOVER),
    ),
    'standing BYE',
  );
  const donor = defined(Object.values(bye.sideExitProvenance ?? {})[0]?.sourceMatchUpId, 'carry donor');
  const landing = defined(
    matchUpsMap.drawMatchUps.find((match) => match.matchUpId === bye.winnerMatchUpId),
    'onward landing',
  );
  expect(landing.matchUpStatus).toBe(WALKOVER);
  const before = structuredClone(landing.sideExitProvenance);
  expect(Object.values(before ?? {})[0]?.sourceMatchUpId).toBe(donor);
  delete landing.sideExitProvenance;
  delete landing.winningSide;
  landing.matchUpStatus = TO_BE_PLAYED;
  const { view } = heldClaimInput({
    prepared,
    params: {
      drawId: drawDefinition.drawId,
      matchUpId: donor,
      outcome: { winningSide: 2, matchUpStatus: WALKOVER },
      propagateExitStatus: true,
    },
  });
  const inContextDrawMatchUps = defined(
    getAllDrawMatchUps({ tournamentRecord: prepared, event, drawDefinition, matchUpsMap, inContext: true }).matchUps,
    'live draw',
  );
  const working = createWorkingView({
    tournamentRecord: prepared,
    event,
    drawDefinition,
    matchUpsMap,
    inContextDrawMatchUps,
  });
  const due = defined(findOwedCarry(working), 'owed carry');
  expect(due.sourceMatchUpId).toBe(donor);
  expect(due.byeMatchUp.matchUpId).toBe(bye.matchUpId);
  return { view, working, drawDefinition, donor, landing, bye, before };
}

it('writes an owed carry back to the same incoming edge across a BYE', () => {
  const { view, working, donor, landing, before } = unsettledLanding();
  const ops = defined(carriedByeReplay(view, working), 'owed replay');
  expect(ops).toContainEqual(expect.objectContaining({ matchUpId: landing.matchUpId, provenance: before }));
  expect(Object.values(before ?? {})[0]?.sourceMatchUpId).toBe(donor);
  expect(findOwedCarry(working)).toBeUndefined();
});

it('leaves an owed carry with an attributed source for the scoring writer', () => {
  const { view, working, donor, drawDefinition } = unsettledLanding();
  const source = defined(
    working.inContextDrawMatchUps.find((entry) => entry.matchUpId === donor),
    'source',
  );
  source.sideStatusCodes = { 1: 'W1' };
  const before = structuredClone(drawDefinition);
  expect(carriedByeReplay(view, working)).toBeUndefined();
  expect(drawDefinition).toEqual(before);
  expect(findOwedCarry(working)?.sourceMatchUpId).toBe(donor);
});

it('withdrawing a relay keeps the physical BYE and its unrelated carried exit until its own donor is withdrawn', () => {
  const { bye, drawDefinition, donor } = unsettledLanding();
  const raw = defined(
    getMatchUpsMap({ drawDefinition }).drawMatchUps.find((m) => m.matchUpId === bye.matchUpId),
    'stored BYE',
  );
  const before = structuredClone(defined(raw.sideExitProvenance, 'held carry'));
  const [key] = Object.keys(before);
  expect(key).toContain('["loser",');
  expect(bye.sides?.some((side) => side.bye)).toBe(true);
  const nonCarrier = defined(bye.sides?.find((side) => side.bye)?.sideNumber, 'BYE side');
  raw.sideExitProvenance = {
    ...before,
    [nonCarrier]: { sourceMatchUpId: 'withdrawn', previousMatchUpStatus: COMPLETED },
  };
  const withdraw = (sourceMatchUpId: string) =>
    withdrawRelayedExit({ drawDefinition, structureId: bye.structureId, matchUp: raw, sourceMatchUpId });
  expect(withdraw('withdrawn')).toEqual([]);
  expect(raw.sideExitProvenance).toEqual(before);
  expect(raw.matchUpStatus).toBe(BYE);
  raw.matchUpStatus = WALKOVER;
  raw.winningSide = nonCarrier;
  expect(withdraw(donor)).toEqual([
    { matchUpId: raw.matchUpId, roundNumber: raw.roundNumber, structureId: bye.structureId },
  ]);
  expect(raw.matchUpStatus).toBe(BYE);
  expect(raw.winningSide).toBeUndefined();
  expect(raw.sideExitProvenance).toBeUndefined();
});

it('declines replay when the other relay seat no longer witnesses a BYE', () => {
  const { view, working, bye, donor } = unsettledLanding();
  const relay = defined(
    working.inContextDrawMatchUps.find((m) => m.matchUpId === bye.matchUpId),
    'relay',
  );
  const opposite = defined(
    relay.sides?.find((s) => s.bye),
    'opposite BYE',
  );
  delete opposite.bye;
  expect(findOwedCarry(working)?.sourceMatchUpId).toBe(donor);
  expect(carriedByeReplay(view, working)).toBeUndefined();
});
