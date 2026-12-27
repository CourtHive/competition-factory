import { dropStaleStatusReasons, dropWithdrawnExitReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { FIRST_MATCH_LOSER_CONSOLATION, MODIFIED_FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { withdrawArrivalsByResult } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { exitCarriedFrom, isPropagatedExit } from '@Helpers/drawTopology/sideExitProvenance';
import { swapSideFacts } from '@Mutate/matchUps/drawPositions/setMatchUpDrawPositions';
import type { DrawLink, SideExitProvenance, Structure } from '@Types/tournamentTypes';
import { clearOutcome } from '@Tests/testHarness/exitPropagation/transitions';
import { captureNotices } from '../notifications/noticeConformance/harness';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { applyOwnedPlan } from '@Mutate/matchUps/outcome/apply';
import type { HydratedMatchUp } from '@Types/hydrated';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import {
  keyReversedWinnerPair,
  keyWinnerFeederReceipt,
  sideOfWinnerFeederKey,
} from '@Helpers/drawTopology/feederReceipts';
import {
  refreshArrivalsFrom,
  withdrawArrivalFrom,
  withdrawRelayedExit,
} from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import {
  currentReceiptKey,
  currentSideReceipts,
  directLoserSeat,
  projectExitReceiptSides,
} from '@Query/matchUps/exitReceiptSides';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

const context = { structureId: 'Consolation', tournamentId: 't', eventId: 'e', drawId: 'd' };
const receiver: HydratedMatchUp = {
  ...context,
  matchUpId: 'round-3',
  sides: [
    { sideNumber: 1, drawPosition: 8 },
    { sideNumber: 2, drawPosition: 21 },
  ],
};
const feeder: HydratedMatchUp = {
  ...context,
  matchUpId: 'round-2/7',
  winnerMatchUpId: receiver.matchUpId,
  drawPositions: [21],
  roundPosition: 7,
};
const other: HydratedMatchUp = {
  ...context,
  matchUpId: 'round-2/8',
  winnerMatchUpId: receiver.matchUpId,
  drawPositions: [8],
  roundPosition: 8,
};
const structure: Structure = { structureId: context.structureId, matchUps: [feeder, other, receiver] };
const receipt = {
  sourceMatchUpId: 'round-1/7',
  matchUpStatus: WALKOVER,
  previousMatchUpStatus: DOUBLE_WALKOVER,
} as const;

it('a relayed exit stays on its immediate feeder and projects onto whichever side that feeder now serves', () => {
  const stored = keyWinnerFeederReceipt({ provenance: { 2: receipt }, structure, receiver, feeder, sideNumber: 2 });
  const key = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  expect(stored).toEqual({ [key]: receipt });
  const occupied = { ...receiver, sideExitProvenance: structuredClone(stored) };
  projectExitReceiptSides(occupied, structure);
  expect(occupied.sideExitProvenance).toEqual({ 2: receipt });

  const vacant = {
    ...receiver,
    sides: [{ sideNumber: 2, drawPosition: 8 }],
    sideExitProvenance: structuredClone(stored),
  };
  projectExitReceiptSides(vacant, structure);
  expect(vacant.sideExitProvenance).toEqual({ 1: receipt });
  expect(stored).toEqual({
    [key]: { sourceMatchUpId: 'round-1/7', matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER },
  });
});

it('a BYE withdraws an ordinary arrival on either representation and preserves the separate carried exit', () => {
  const carriedKey = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  const arrivalKey = JSON.stringify(['winner', context.structureId, other.matchUpId]);
  const arrival = { previousMatchUpStatus: COMPLETED, sourceMatchUpId: other.matchUpId } as const;
  for (const key of ['1', arrivalKey]) {
    const bye: HydratedMatchUp = {
      ...receiver,
      matchUpStatus: BYE,
      sideExitProvenance: { [key]: arrival, [carriedKey]: receipt },
    };
    withdrawArrivalsByResult(bye);
    expect(bye.sideExitProvenance).toEqual({ [carriedKey]: receipt });
  }
});

it('a stored qualified exit and an ordinary arrival can be identified without resolving their sides', () => {
  const key = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  const arrival = { sourceMatchUpId: feeder.matchUpId, previousMatchUpStatus: COMPLETED } as const;
  const matchUp = { ...receiver, sideExitProvenance: { [key]: receipt, 1: arrival } };
  expect(isPropagatedExit({ matchUp })).toBe(true);
  expect(exitCarriedFrom({ matchUp, sourceMatchUpId: receipt.sourceMatchUpId })).toBe(true);
  expect(exitCarriedFrom({ matchUp, sourceMatchUpId: arrival.sourceMatchUpId })).toBe(false);
  expect(isPropagatedExit({ matchUp: { ...receiver, sideExitProvenance: { [key]: arrival } } })).toBe(false);
});

it('one actual advancing feeder keeps its key through an empty, singly occupied, or fully occupied feed round', () => {
  const target = { ...receiver, feedRound: true, roundNumber: 3, roundPosition: 4, drawPositions: [] };
  const advancing = { ...feeder, roundNumber: 2, roundPosition: 4, drawPositions: [8, 12] };
  const structure: Structure = { structureId: context.structureId, matchUps: [advancing, target] };
  const empty = { ...target, sides: [] };
  const stored = keyWinnerFeederReceipt({
    provenance: { 2: receipt },
    receiver: empty,
    feeder: advancing,
    structure,
    sideNumber: 2,
  });
  const key = JSON.stringify(['winner', context.structureId, advancing.matchUpId]);
  expect(stored).toEqual({ [key]: receipt });
  const single = {
    ...target,
    drawPositions: [21],
    sides: [{ sideNumber: 1, drawPosition: 21 }],
    sideExitProvenance: stored,
  };
  projectExitReceiptSides(single, structure);
  expect(single.sideExitProvenance).toEqual({ 2: receipt });
  const unsupported = {
    ...target,
    drawPositions: [21],
    sides: [{ sideNumber: 2, drawPosition: 21 }],
    sideExitProvenance: stored,
  };
  projectExitReceiptSides(unsupported, structure);
  expect(unsupported.sideExitProvenance).toBe(stored);
  const full = { ...target, drawPositions: [8, 21], sideExitProvenance: stored };
  projectExitReceiptSides(full, structure);
  expect(full.sideExitProvenance).toEqual({ 1: receipt });
  const ambiguous = {
    ...full,
    sideExitProvenance: stored,
    sides: [
      { sideNumber: 1, drawPosition: 8 },
      { sideNumber: 2, drawPosition: 12 },
    ],
    drawPositions: [8, 12],
  };
  projectExitReceiptSides(ambiguous, structure);
  expect(ambiguous.sideExitProvenance).toBe(stored);
});

function linkedFinal() {
  const final = {
    ...receiver,
    feedRound: true,
    roundNumber: 4,
    roundPosition: 1,
    drawPositions: [8, 21],
  };
  const domestic = { ...feeder, roundNumber: 3, roundPosition: 1 };
  const external = { ...other, structureId: 'Backdraw', roundNumber: 5, roundPosition: 1 };
  const destination: Structure = { structureId: final.structureId, matchUps: [domestic, final] };
  const source: Structure = { structureId: external.structureId, matchUps: [external] };
  const link: DrawLink = {
    linkType: 'WINNER',
    source: { structureId: source.structureId, roundNumber: 5 },
    target: { structureId: destination.structureId, roundNumber: 4, feedProfile: 'TOP_DOWN' },
  };
  const key = JSON.stringify(['winner', source.structureId, external.matchUpId]);
  const drawDefinition = { drawId: 'draw', structures: [source, destination], links: [link] };
  return { final, domestic, external, destination, source, link, key, drawDefinition };
}

it('a final reached by a unique winner link keeps the external feeder distinct from the domestic winner', () => {
  const { final, external, destination, link, key, drawDefinition } = linkedFinal();
  const keyed = keyWinnerFeederReceipt({
    drawDefinition,
    structure: destination,
    receiver: final,
    feeder: external,
    provenance: { 1: receipt },
    sideNumber: 1,
  });
  expect(keyed).toEqual({ [key]: receipt });
  const target = { ...final, sideExitProvenance: keyed };
  projectExitReceiptSides(target, destination, drawDefinition);
  expect(target.sideExitProvenance).toEqual({ 1: receipt });

  for (const links of [[], [link, link], [{ ...link, linkCondition: 'conditional' }]]) {
    const unresolved = { ...final, sideExitProvenance: keyed };
    projectExitReceiptSides(unresolved, destination, { ...drawDefinition, links });
    expect(unresolved.sideExitProvenance).toEqual({ [key]: receipt });
  }
});

it('a reversed receipt crossing a structure follows its source through the linked winner', () => {
  const { final, external, destination, key, drawDefinition } = linkedFinal();
  const arrival = { ...receipt, sourceMatchUpId: external.matchUpId };
  const reversed = { 2: arrival };
  const mark = (provenance: SideExitProvenance) =>
    keyWinnerFeederReceipt({
      drawDefinition,
      structure: destination,
      receiver: final,
      feeder: external,
      provenance,
      sideNumber: 2,
    });
  const stored = mark(reversed);
  expect(stored).toEqual({ [key]: arrival });
  expect(reversed).toEqual({ 2: arrival });
  const target = { ...final, sideExitProvenance: stored };
  projectExitReceiptSides(target, destination, drawDefinition);
  expect(target.sideExitProvenance).toEqual({ 1: arrival });
  const unrelated = { 2: receipt };
  expect(mark(unrelated)).toBe(unrelated);
});

it('a linked final needs one domestic winner and a matching external donor', () => {
  const { final, domestic, external, destination, source, key, drawDefinition } = linkedFinal();
  const away = { ...source, matchUps: [{ ...external, winnerMatchUpId: 'elsewhere' }] };
  const missing = { ...destination, matchUps: [final] };
  const unrelated = JSON.stringify(['winner', source.structureId, domestic.matchUpId]);
  expect(sideOfWinnerFeederKey(key, final, destination, drawDefinition)).toBe(1);
  expect(sideOfWinnerFeederKey(key, final, source, drawDefinition)).toBeUndefined();
  expect(sideOfWinnerFeederKey(unrelated, final, destination, drawDefinition)).toBeUndefined();
  expect(
    sideOfWinnerFeederKey(key, final, destination, { ...drawDefinition, structures: [away, destination] }),
  ).toBeUndefined();
  expect(
    sideOfWinnerFeederKey(key, final, missing, { ...drawDefinition, structures: [source, missing] }),
  ).toBeUndefined();
});

it('a missing feeder ID can be inferred for reading a unique pair but cannot certify a reversed write', () => {
  const final = { ...receiver, roundNumber: 3, roundPosition: 4 };
  const a = { ...feeder, roundNumber: 2, winnerMatchUpId: undefined };
  const b = { ...other, roundNumber: 2, winnerMatchUpId: undefined };
  const key = JSON.stringify(['winner', final.structureId, feeder.matchUpId]);
  const legacy = { ...structure, matchUps: [a, b, final] };
  expect(sideOfWinnerFeederKey(key, final, legacy)).toBe(2);
  const pair = {
    1: { ...receipt, sourceMatchUpId: feeder.matchUpId },
    2: { ...receipt, sourceMatchUpId: other.matchUpId },
  };
  expect(keyReversedWinnerPair(pair, final, legacy, feeder, other, 1)).toBe(pair);
  for (const matchUps of [
    [a, final],
    [a, b, final, { ...final, matchUpId: 'duplicate' }],
    [a, { ...b, winnerMatchUpId: 'elsewhere' }, final],
  ]) {
    expect(sideOfWinnerFeederKey(key, final, { ...structure, matchUps })).toBeUndefined();
  }
});

it('a pair of winner edges cannot assign a receipt to two occupied seats from one feeder or to unrelated occupants', () => {
  const key = JSON.stringify(['winner', feeder.structureId, feeder.matchUpId]);
  const stored = { [key]: receipt };
  for (const positions of [
    [8, 21],
    [33, 34],
  ]) {
    const donors = {
      ...structure,
      matchUps: [{ ...feeder, drawPositions: [8, 21] }, { ...other, drawPositions: [10] }, receiver],
    };
    const occupied = {
      ...receiver,
      drawPositions: positions,
      sides: positions.map((drawPosition, i) => ({ sideNumber: i + 1, drawPosition })),
      sideExitProvenance: stored,
    };
    projectExitReceiptSides(occupied, donors);
    expect(occupied.sideExitProvenance).toBe(stored);
  }
});

it('a mutation re-reading a receipt after both positions arrive uses the stored positions and current sides', () => {
  const key = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  const earlierView = { ...receiver, drawPositions: [8], sides: [{ sideNumber: 2, drawPosition: 8 }] };
  const stored = { ...receiver, drawPositions: [8, 21], sideExitProvenance: { [key]: receipt } };
  expect(currentSideReceipts(stored, earlierView, { drawId: context.drawId, structures: [structure] })).toEqual({
    2: receipt,
  });
  const draw = { drawId: context.drawId, structures: [structure] };
  expect(currentReceiptKey(stored, earlierView, draw, 2)).toBe(key);
  expect(currentReceiptKey(stored, earlierView, draw, 1)).toBeUndefined();
  expect(
    currentReceiptKey({ ...stored, sideExitProvenance: { 2: receipt, [key]: receipt } }, earlierView, draw, 2),
  ).toBe('2');
  expect(stored.sideExitProvenance).toEqual({ [key]: receipt });
});

it('an origin or a position without a witnessed incoming winner edge cannot supply a feeder key', () => {
  const existing = { 2: receipt };
  const origin = { ...feeder, matchUpId: receipt.sourceMatchUpId, winnerMatchUpId: feeder.matchUpId };
  expect(keyWinnerFeederReceipt({ provenance: existing, structure, receiver, feeder: origin, sideNumber: 2 })).toBe(
    existing,
  );
  const wrongSide = { ...receiver, sides: [{ sideNumber: 1, drawPosition: 21 }] };
  expect(keyWinnerFeederReceipt({ provenance: existing, structure, receiver: wrongSide, feeder, sideNumber: 2 })).toBe(
    existing,
  );
});

function prepareLinkedDraw(drawId: string) {
  const config = {
    drawType: MODIFIED_FEED_IN_CHAMPIONSHIP,
    drawSize: 32,
    participantsCount: 32,
    propagateExitStatus: true,
    seed: 30030527,
  };
  expect(prepareDraw(config, drawId, { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } })).toBe(true);
  const matchUps = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'matchUps');
  return (name: string, round: number, position: number) =>
    defined(
      matchUps().find((m) => m.structureName === name && m.roundNumber === round && m.roundPosition === position),
      'matchUp',
    );
}

it('a BYE and a pending exit keep the reason for the qualified side that still carries an exit', () => {
  const drawId = 'qualified-reasons';
  const at = prepareLinkedDraw(drawId);
  const donor = at('Main', 1, 3);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: donor.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: DOUBLE_WALKOVER },
    }).success,
  ).toBe(true);
  const receiver = at('Main', 2, 2);
  const draw = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  const owner = defined(
    draw.structures?.find((candidate) => candidate.structureId === receiver.structureId),
    'structure',
  );
  const raw = defined(
    matchUpsOf(owner)?.find((candidate) => candidate.matchUpId === receiver.matchUpId),
    'receiver',
  );
  const side = [1, 2].find((number) => receiver.sideExitProvenance?.[number]?.matchUpStatus === WALKOVER);
  expect(side).toBeDefined();
  expect(raw.sideExitProvenance?.[JSON.stringify(['winner', donor.structureId, donor.matchUpId])]).toBeDefined();
  for (const status of [BYE, WALKOVER] as const) {
    raw.matchUpStatus = status;
    delete raw.winningSide;
    raw.sideStatusCodes = { 1: 'DM', 2: 'WD' };
    if (status === BYE) dropStaleStatusReasons(raw, draw);
    else dropWithdrawnExitReasons(raw, draw, owner.structureId);
    expect(raw.sideStatusCodes).toEqual(side === 1 ? { 1: 'DM' } : { 2: 'WD' });
  }
});

it('the direct loser of Main 1/16 is stored and projected onto the verified first-round consolation seat', () => {
  const drawId = 'linked-first-round-receipt';
  const at = prepareLinkedDraw(drawId);
  const first = at('Main', 1, 3);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: first.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: DOUBLE_WALKOVER },
    }).success,
  ).toBe(true);
  const sourceReceipt = {
    sourceMatchUpId: first.matchUpId,
    previousMatchUpStatus: DOUBLE_WALKOVER,
    matchUpStatus: WALKOVER,
  };
  const afterFirst = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  for (const [role, landing] of [
    ['winner', at('Main', 2, 2)],
    ['loser', at('Consolation', 1, 2)],
  ] as const) {
    const stored = afterFirst.structures
      ?.flatMap((s) => matchUpsOf(s) ?? [])
      .find((m) => m.matchUpId === landing.matchUpId);
    expect(stored?.sideExitProvenance).toEqual({
      [JSON.stringify([role, first.structureId, first.matchUpId])]: sourceReceipt,
    });
    expect(landing.sideExitProvenance).toEqual({ 1: sourceReceipt });
  }
  const donor = at('Main', 1, 16);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: donor.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
    }).success,
  ).toBe(true);
  const receiver = at('Consolation', 1, 8);
  const draw = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  const stored = draw.structures?.flatMap((s) => matchUpsOf(s) ?? []).find((m) => m.matchUpId === receiver.matchUpId);
  const key = JSON.stringify(['loser', donor.structureId, donor.matchUpId]);
  const receipt = { sourceMatchUpId: donor.matchUpId, previousMatchUpStatus: DEFAULTED, matchUpStatus: DEFAULTED };
  expect(stored?.sideExitProvenance).toEqual({ [key]: receipt });
  expect(receiver.sideExitProvenance).toEqual({ 2: receipt });
});

it.each([false, true])('a double default and its relays store both independent edges, forced=%s', (force) => {
  const drawId = 'produced-double-default-edges';
  const at = prepareLinkedDraw(drawId);
  const donor = at('Main', 1, 14);
  for (const [position, outcome] of [
    [3, { matchUpStatus: DOUBLE_WALKOVER }],
    [16, { matchUpStatus: DEFAULTED, winningSide: 1 }],
    [1, { winningSide: 1 }],
    [14, { matchUpStatus: DOUBLE_DEFAULT }],
  ] as const) {
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId: at('Main', 1, position).matchUpId,
        propagateExitStatus: true,
        outcome,
      }).success,
    ).toBe(true);
  }
  const draw = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  for (const [kind, receiver] of [
    ['winner', at('Main', 2, 7)],
    ['loser', at('Consolation', 1, 7)],
  ] as const) {
    const stored = draw.structures?.flatMap((s) => matchUpsOf(s) ?? []).find((m) => m.matchUpId === receiver.matchUpId);
    const expected = {
      sourceMatchUpId: donor.matchUpId,
      previousMatchUpStatus: DOUBLE_DEFAULT,
      matchUpStatus: DEFAULTED,
    };
    expect(stored?.sideExitProvenance).toEqual({
      [JSON.stringify([kind, donor.structureId, donor.matchUpId])]: expected,
    });
    expect(receiver.sideExitProvenance).toEqual({ 2: expected });
  }
  const first = at('Main', 1, 16);
  const second = at('Main', 1, 15);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: second.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    }).success,
  ).toBe(true);
  const landing = at('Consolation', 1, 8);
  const stored = engine
    .getEvent({ drawId })
    .drawDefinition?.structures?.flatMap((s) => matchUpsOf(s) ?? [])
    .find((m) => m.matchUpId === landing.matchUpId);
  const firstReceipt = { sourceMatchUpId: first.matchUpId, previousMatchUpStatus: DEFAULTED, matchUpStatus: DEFAULTED };
  const secondReceipt = { sourceMatchUpId: second.matchUpId, previousMatchUpStatus: WALKOVER, matchUpStatus: WALKOVER };
  expect(stored?.sideExitProvenance).toEqual({
    [JSON.stringify(['loser', first.structureId, first.matchUpId])]: firstReceipt,
    [JSON.stringify(['loser', second.structureId, second.matchUpId])]: secondReceipt,
  });
  expect(landing.sideExitProvenance).toEqual({ 1: secondReceipt, 2: firstReceipt });
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: at('Main', 1, 13).matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: DOUBLE_WALKOVER },
    }).success,
  ).toBe(true);
  const origin = at('Consolation', 1, 7);
  const joined = [at('Main', 1, 13), at('Main', 1, 14)];
  const ownLanding = engine
    .getEvent({ drawId })
    .drawDefinition?.structures?.flatMap((s) => matchUpsOf(s) ?? [])
    .find((m) => m.matchUpId === origin.matchUpId);
  expect(ownLanding?.sideExitProvenance).toEqual({
    [JSON.stringify(['loser', joined[0].structureId, joined[0].matchUpId])]: {
      matchUpStatus: WALKOVER,
      previousMatchUpStatus: DOUBLE_WALKOVER,
      sourceMatchUpId: joined[0].matchUpId,
    },
    [JSON.stringify(['loser', joined[1].structureId, joined[1].matchUpId])]: {
      matchUpStatus: DEFAULTED,
      previousMatchUpStatus: DOUBLE_DEFAULT,
      sourceMatchUpId: joined[1].matchUpId,
    },
  });
  const immediate = at('Consolation', 2, 7);
  const beyond = at('Consolation', 3, 4);
  const raw = engine
    .getEvent({ drawId })
    .drawDefinition?.structures?.flatMap((s) => matchUpsOf(s) ?? [])
    .find((m) => m.matchUpId === beyond.matchUpId);
  const relayed = {
    sourceMatchUpId: origin.matchUpId,
    previousMatchUpStatus: DOUBLE_WALKOVER,
    matchUpStatus: WALKOVER,
  };
  expect(raw?.sideExitProvenance).toEqual({
    [JSON.stringify(['winner', immediate.structureId, immediate.matchUpId])]: relayed,
  });
  expect(beyond.sideExitProvenance).toEqual({ 1: relayed });
  const other = at('Consolation', 2, 8);
  const otherOrigin = at('Consolation', 1, 8);
  const probe = at('Main', 1, 2);
  if (force) {
    const record = engine.getTournament().tournamentRecord;
    const draw = defined(defined(record.events, 'events')[0].drawDefinitions, 'draws')[0];
    const stored = defined(
      draw.structures?.flatMap((s) => matchUpsOf(s) ?? []).find((m) => m.matchUpId === beyond.matchUpId),
      'receiver',
    );
    stored.sideExitProvenance = {
      ...stored.sideExitProvenance,
      2: { previousMatchUpStatus: COMPLETED, sourceMatchUpId: probe.matchUpId },
    };
    expect(engine.setState(record).success).toBe(true);
  }
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: probe.matchUpId,
      propagateExitStatus: true,
      force,
      outcome: { matchUpStatus: DOUBLE_WALKOVER },
    }).success,
  ).toBe(true);
  const readStored = () =>
    engine
      .getEvent({ drawId })
      .drawDefinition?.structures?.flatMap((s) => matchUpsOf(s) ?? [])
      .find((m) => m.matchUpId === beyond.matchUpId)?.sideExitProvenance;
  expect(readStored()).toEqual({
    [JSON.stringify(['winner', immediate.structureId, immediate.matchUpId])]: relayed,
    [JSON.stringify(['winner', other.structureId, other.matchUpId])]: {
      ...relayed,
      sourceMatchUpId: otherOrigin.matchUpId,
    },
  });
  expect(
    engine.setMatchUpStatus({ drawId, matchUpId: probe.matchUpId, propagateExitStatus: true, outcome: clearOutcome })
      .success,
  ).toBe(true);
  expect(readStored()).toEqual({ [JSON.stringify(['winner', immediate.structureId, immediate.matchUpId])]: relayed });
  const final = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  for (const structure of final.structures ?? []) {
    for (const matchUp of matchUpsOf(structure) ?? []) {
      const keys = Object.keys(matchUp.sideExitProvenance ?? {});
      expect(
        keys.filter((key) => key === '1' || key === '2'),
        `${structure.structureName} ${matchUp.roundNumber}/${matchUp.roundPosition}`,
      ).toEqual([]);
    }
  }
});

it('a winner joining a pending exit records its own edge beside the still-standing double default', () => {
  const drawId = 'winner-joins-pending-exit';
  const at = prepareLinkedDraw(drawId);
  const exited = at('Main', 1, 9);
  const played = at('Main', 1, 10);
  for (const [matchUpId, outcome] of [
    [exited.matchUpId, { matchUpStatus: DOUBLE_DEFAULT }],
    [played.matchUpId, { winningSide: 1 }],
  ] as const) {
    expect(engine.setMatchUpStatus({ drawId, matchUpId, propagateExitStatus: true, outcome }).success).toBe(true);
  }
  const receiver = at('Main', 2, 5);
  const stored = engine
    .getEvent({ drawId })
    .drawDefinition?.structures?.flatMap((s) => matchUpsOf(s) ?? [])
    .find((m) => m.matchUpId === receiver.matchUpId);
  const arrival = { sourceMatchUpId: played.matchUpId, previousMatchUpStatus: COMPLETED };
  const exit = { sourceMatchUpId: exited.matchUpId, previousMatchUpStatus: DOUBLE_DEFAULT, matchUpStatus: DEFAULTED };
  expect(stored?.sideExitProvenance).toEqual({
    [JSON.stringify(['winner', exited.structureId, exited.matchUpId])]: exit,
    [JSON.stringify(['winner', played.structureId, played.matchUpId])]: arrival,
  });
  expect(receiver.sideExitProvenance).toEqual({ 1: exit, 2: arrival });
});

it('withdrawing one qualified exit preserves the other edge and withdrawing the last clears the result', () => {
  const drawId = 'withdraw-one-qualified-exit';
  const at = prepareLinkedDraw(drawId);
  const first = at('Main', 1, 16);
  const second = at('Main', 1, 15);
  for (const [matchUpId, matchUpStatus] of [
    [first.matchUpId, DEFAULTED],
    [second.matchUpId, WALKOVER],
  ] as const)
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId,
        propagateExitStatus: true,
        outcome: { matchUpStatus, winningSide: 1 },
      }).success,
    ).toBe(true);
  const receiver = at('Consolation', 1, 8);
  const drawDefinition = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  const matchUp = defined(
    drawDefinition.structures?.flatMap((s) => matchUpsOf(s) ?? []).find((m) => m.matchUpId === receiver.matchUpId),
    'stored',
  );
  const key = JSON.stringify(['loser', first.structureId, first.matchUpId]);
  const kept = defined(matchUp.sideExitProvenance?.[key], 'first receipt');
  const withdraw = (sourceMatchUpId: string) =>
    withdrawRelayedExit({ sourceMatchUpId, drawDefinition, matchUp, structureId: receiver.structureId });
  withdraw(second.matchUpId);
  expect(matchUp.sideExitProvenance).toEqual({ [key]: kept });
  expect(matchUp.sideExitProvenance?.[key]).toBe(kept);
  expect(matchUp.matchUpStatus).toBe(DEFAULTED);
  expect(withdraw(second.matchUpId)).toEqual([]);
  withdraw(first.matchUpId);
  expect(matchUp.sideExitProvenance).toBeUndefined();
  expect(matchUp.matchUpStatus).toBe('TO_BE_PLAYED');
});

it('the loser of a later Main round is recorded on the consolation seat reserved for that feed', () => {
  const drawId = 'linked-later-round-receipt';
  const at = prepareLinkedDraw(drawId);
  for (const position of [13, 14]) {
    const matchUpId = at('Main', 1, position).matchUpId;
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
  }
  const donor = at('Main', 2, 7);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: donor.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    }).success,
  ).toBe(true);
  const landing = at('Consolation', 2, 2);
  const raw = engine
    .getEvent({ drawId })
    .drawDefinition?.structures?.flatMap((s) => matchUpsOf(s) ?? [])
    .find((m) => m.matchUpId === landing.matchUpId);
  const exit = { sourceMatchUpId: donor.matchUpId, previousMatchUpStatus: WALKOVER, matchUpStatus: WALKOVER };
  const key = JSON.stringify(['loser', donor.structureId, donor.matchUpId]);
  expect(donor.loserMatchUpId).toBe(landing.matchUpId);
  expect(landing.hasFedDrawPosition).toBe(true);
  expect(raw?.sideExitProvenance).toEqual({ [key]: exit });
  expect(landing.sideExitProvenance).toEqual({ 1: exit });
});

it('a first-match loser carried past a BYE records both the admitted loser edge and the immediate winner relay', () => {
  const drawId = 'first-match-loser-past-bye';
  expect(
    prepareDraw(
      {
        seed: 9000341,
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        drawSize: 8,
        participantsCount: 5,
        propagateExitStatus: true,
      },
      drawId,
    ),
  ).toBe(true);
  const all = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'matchUps');
  const source = defined(
    all().find((m) => m.structureName === 'Main' && m.roundNumber === 2 && m.roundPosition === 2),
    'Main 2/2',
  );
  const relay = defined(
    all().find((m) => m.matchUpId === source.loserMatchUpId),
    'first-match landing',
  );
  const onward = defined(
    all().find((m) => m.matchUpId === relay.winnerMatchUpId),
    'winner landing',
  );
  const loserKey = JSON.stringify(['loser', source.structureId, source.matchUpId]);
  const relayKey = JSON.stringify(['winner', relay.structureId, relay.matchUpId]);
  for (const status of [WALKOVER, DEFAULTED]) {
    const record = status === DEFAULTED ? vi.spyOn(recording, 'recordWholeCall') : undefined;
    const result = engine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: status, winningSide: 2 },
    });
    expect(result.success).toBe(true);
    const stored = defined(engine.getEvent({ drawId }).drawDefinition, 'draw').structures?.flatMap(
      (s) => matchUpsOf(s) ?? [],
    );
    const receipt = { sourceMatchUpId: source.matchUpId, previousMatchUpStatus: status, matchUpStatus: status };
    expect(stored?.find((m) => m.matchUpId === relay.matchUpId)?.sideExitProvenance).toEqual({ [loserKey]: receipt });
    const seated = defined(
      all().find((m) => m.matchUpId === relay.matchUpId),
      'linked receiver',
    );
    expect(seated.sideExitProvenance).toEqual({ 1: receipt });
    expect(stored?.find((m) => m.matchUpId === onward.matchUpId)?.sideExitProvenance).toEqual({ [relayKey]: receipt });
    if (record) {
      expect(record).not.toHaveBeenCalled();
      record.mockRestore();
    }
  }

  const before = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  const assignments = structuredClone(before.structures?.map((s) => s.positionAssignments));
  const record = vi.spyOn(recording, 'recordWholeCall');
  const corrected = engine.setMatchUpStatus({
    drawId,
    matchUpId: source.matchUpId,
    propagateExitStatus: true,
    outcome: { winningSide: 2 },
  });
  expect(corrected.success).toBe(true);
  expect(record).not.toHaveBeenCalled();
  const after = defined(engine.getEvent({ drawId }).drawDefinition, 'draw');
  expect(after.structures?.map((s) => s.positionAssignments)).toStrictEqual(assignments);
  const seen = after.structures?.flatMap((s) => matchUpsOf(s) ?? []);
  const besideBye = defined(seen?.find((m) => m.matchUpId === relay.matchUpId));
  const beyond = defined(seen?.find((m) => m.matchUpId === onward.matchUpId));
  expect(besideBye.matchUpStatus).toBe(BYE);
  expect(besideBye.sideExitProvenance).toBeUndefined();
  expect(beyond.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(beyond.sideExitProvenance).toBeUndefined();
  expect(beyond.winningSide).toBeUndefined();
});

it('a direct loser seat verifies its position and requires a witnessed placement on a first-match link', () => {
  const target = { ...receiver, roundNumber: 1, drawPositions: [8, 21] };
  const donor = { ...feeder, structureId: 'Main', roundNumber: 1, loserMatchUpId: target.matchUpId };
  const link: DrawLink = {
    linkType: 'LOSER',
    source: { structureId: 'Main', roundNumber: 1 },
    target: { structureId: target.structureId, roundNumber: 1, feedProfile: 'TOP_DOWN' },
  };
  expect(directLoserSeat(donor, target, link, 21)).toEqual({
    matchUpId: target.matchUpId,
    key: JSON.stringify(['loser', 'Main', donor.matchUpId]),
    sideNumber: 2,
  });
  expect(directLoserSeat(donor, { ...target, sides: [] }, link, 21)).toBeUndefined();
  expect(
    directLoserSeat(
      donor,
      {
        ...target,
        sides: [
          { drawPosition: 21, sideNumber: 1 },
          { drawPosition: 21, sideNumber: 2 },
        ],
      },
      link,
      21,
    ),
  ).toBeUndefined();
  expect(
    directLoserSeat(
      donor,
      {
        ...target,
        sides: [
          { drawPosition: 8, sideNumber: 2 },
          { drawPosition: 21, sideNumber: 2 },
        ],
      },
      link,
      21,
    ),
  ).toBeUndefined();
  expect(directLoserSeat(donor, target, link, 16)).toBeUndefined();
  expect(directLoserSeat({ ...donor, loserMatchUpId: 'another-match' }, target, link, 21)).toBeUndefined();
  expect(directLoserSeat(donor, target, { ...link, linkCondition: 'conditional' }, 21)).toBeUndefined();
  const firstMatch = { ...link, linkCondition: 'FIRST_MATCHUP' };
  expect(directLoserSeat(donor, target, firstMatch, 21)).toBeUndefined();
  expect(directLoserSeat(donor, target, firstMatch, 21, true)).toEqual(directLoserSeat(donor, target, link, 21));
  expect(directLoserSeat(donor, target, { ...link, linkCondition: 'conditional' }, 21, true)).toBeUndefined();
  expect(
    directLoserSeat(donor, target, { ...link, target: { ...link.target, feedProfile: 'RANDOM' } }, 21),
  ).toBeUndefined();
});

it('the record schema admits positional and qualified keys, including escaped IDs, and rejects malformed keys', () => {
  const schema = JSON.parse(readFileSync('./src/global/schema/tournament.schema.json', 'utf8'));
  const validate = new Ajv().compile(schema.definitions.SideExitProvenance.propertyNames);
  expect(validate('1')).toBe(true);
  expect(validate('2')).toBe(true);
  for (const role of ['winner', 'loser'])
    expect(validate(JSON.stringify([role, 'structure, "red"', 'feeder\n/7']))).toBe(true);
  for (const key of [
    '0',
    '3',
    'source',
    '["other","a","b"]',
    '["winner","","b"]',
    '["loser","source"]',
    '["loser","a","line\nnot-escaped"]',
  ]) {
    expect(validate(key)).toBe(false);
  }
});

it('a side swap moves positional entries and leaves existing feeder keys and their origins intact', () => {
  const key = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  const stable = { [key]: receipt };
  const matchUp: HydratedMatchUp = { ...receiver, sideExitProvenance: stable, winningSide: 1 };
  swapSideFacts(matchUp, true);
  expect(matchUp.winningSide).toBe(2);
  expect(matchUp.sideExitProvenance).toBe(stable);
  const second = { sourceMatchUpId: other.matchUpId, previousMatchUpStatus: DEFAULTED } as const;
  matchUp.sideExitProvenance = { [key]: receipt, 1: second };
  swapSideFacts(matchUp, false);
  expect(matchUp.sideExitProvenance).toEqual({ [key]: receipt, 2: second });
  expect(matchUp.sideExitProvenance?.[key]).toBe(receipt);
});

it('a cold linked receipt resolves through its actual donor even when its recorded origin is elsewhere', () => {
  const drawId = 'cold-linked-receipt';
  prepareLinkedDraw(drawId);
  const { tournamentRecord } = engine.getTournament();
  const event = defined(tournamentRecord.events, 'events')[0];
  const draw = defined(event.drawDefinitions, 'draws')[0];
  const at = (name: string, position: number) => {
    const structure = defined(
      draw.structures?.find((s) => s.structureName === name),
      'structure',
    );
    const matchUp = defined(
      matchUpsOf(structure)?.find((m) => m.roundNumber === 1 && m.roundPosition === position),
      'match',
    );
    return { structure, matchUp };
  };
  const donor = at('Main', 16);
  const receiver = at('Consolation', 8);
  const origin = at('Main', 3);
  const receipt = {
    sourceMatchUpId: origin.matchUp.matchUpId,
    matchUpStatus: WALKOVER,
    previousMatchUpStatus: DOUBLE_WALKOVER,
  } as const;
  const key = JSON.stringify(['loser', donor.structure.structureId, donor.matchUp.matchUpId]);
  receiver.matchUp.sideExitProvenance = { [key]: receipt };
  const stored = structuredClone(tournamentRecord);
  engine.setState(tournamentRecord);
  const publicMatch = engine.findMatchUp({ drawId, matchUpId: receiver.matchUp.matchUpId, inContext: true }).matchUp;
  expect(publicMatch?.sideExitProvenance).toEqual({ 2: receipt });
  expect(engine.getTournament().tournamentRecord).toEqual(stored);
  const link = defined(
    draw.links?.find(
      (candidate) =>
        candidate.linkType === 'LOSER' &&
        candidate.source.structureId === donor.structure.structureId &&
        candidate.source.roundNumber === 1 &&
        candidate.target.structureId === receiver.structure.structureId &&
        candidate.target.roundNumber === 1,
    ),
    'source link',
  );
  const collision = { ...defined(publicMatch, 'receiver'), sideExitProvenance: { [key]: receipt } };
  projectExitReceiptSides(collision, receiver.structure, { ...draw, links: [...(draw.links ?? []), link] });
  expect(collision.sideExitProvenance).toEqual({ [key]: receipt });
});

it('re-scoring or withdrawing an arrival follows the recorded origin across both key forms', () => {
  const key = JSON.stringify(['winner', context.structureId, feeder.matchUpId]);
  const matchUp: HydratedMatchUp = {
    ...receiver,
    sideExitProvenance: {
      [key]: { sourceMatchUpId: feeder.matchUpId, previousMatchUpStatus: DEFAULTED },
      1: receipt,
    },
  };
  expect(refreshArrivalsFrom({ matchUpId: feeder.matchUpId, matchUps: [matchUp], matchUpStatus: COMPLETED })).toEqual([
    matchUp,
  ]);
  expect(matchUp.sideExitProvenance?.[key]).toEqual({
    sourceMatchUpId: feeder.matchUpId,
    previousMatchUpStatus: COMPLETED,
  });
  expect(matchUp.sideExitProvenance?.[1]).toBe(receipt);
  withdrawArrivalFrom({ sourceMatchUpId: feeder.matchUpId, matchUp });
  expect(matchUp.sideExitProvenance).toEqual({ 1: receipt });
  matchUp.sideExitProvenance = {
    [key]: { sourceMatchUpId: feeder.matchUpId, matchUpStatus: BYE, previousMatchUpStatus: BYE },
  };
  withdrawArrivalFrom({ sourceMatchUpId: feeder.matchUpId, matchUp });
  expect(matchUp.sideExitProvenance).toBeUndefined();
});

it('a held exit uses the arriving position after it reorders the final beyond the BYE', () => {
  const drawId = 'held-exit-after-placement';
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, participantsCount: 5, drawId }],
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false, propagateExitStatus: true } },
    nonRandom: 9000230,
  });
  engine.setState(tournamentRecord);
  const all = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'draw matchUps');
  const at = (name: string, round: number, position: number) =>
    defined(
      all().find((m) => m.structureName === name && m.roundNumber === round && m.roundPosition === position),
      'matchUp',
    );
  const source = at('Main', 1, 2);
  const feeder = at('Consolation', 2, 1);
  const final = at('Consolation', 3, 1);
  expect(feeder.winnerMatchUpId).toBe(final.matchUpId);
  expect(final.drawPositions).toEqual([2]);
  expect(
    engine.setMatchUpStatus({ drawId, matchUpId: source.matchUpId, outcome: { matchUpStatus: DOUBLE_DEFAULT } })
      .success,
  ).toBe(true);
  const after = at('Consolation', 3, 1);
  const receipt = {
    sourceMatchUpId: source.matchUpId,
    previousMatchUpStatus: DOUBLE_DEFAULT,
    matchUpStatus: DEFAULTED,
  };
  expect(after.drawPositions).toEqual([2, 4]);
  expect(after.sideExitProvenance).toEqual({ 2: receipt });
  const raw = engine
    .getEvent({ drawId })
    .drawDefinition?.structures?.flatMap((s) => matchUpsOf(s) ?? [])
    .find((m) => m.matchUpId === final.matchUpId);
  expect(raw?.sideExitProvenance).toEqual({
    [JSON.stringify(['winner', feeder.structureId, feeder.matchUpId])]: receipt,
  });
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
    }).success,
  ).toBe(true);
});

it.each([1, 2])('stores and clears a carried walkover when side %i wins before a final rematch', (winningSide) => {
  const drawId = 'backdraw-rematch';
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: 'DOUBLE_ELIMINATION', drawSize: 8, participantsCount: 2, drawId }],
    nonRandom: 1,
    setState: true,
  });
  const at = (name: string, round: number) =>
    defined(
      engine
        .allDrawMatchUps({ drawId, inContext: true })
        .matchUps?.find((m) => m.structureName === name && m.roundNumber === round && m.roundPosition === 1),
      'matchUp',
    );
  const source = at('Main', 3);
  const record = vi.spyOn(recording, 'recordWholeCall');
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: WALKOVER, winningSide },
    }).success,
  ).toBe(true);
  expect(record).not.toHaveBeenCalled();
  const donor = at('Backdraw', 4);
  const final = at('Main', 4);
  const stored = () =>
    engine
      .getEvent({ drawId })
      .drawDefinition?.structures?.flatMap((structure) => matchUpsOf(structure) ?? [])
      .find((m) => m.matchUpId === final.matchUpId);
  const entry = { matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER, sourceMatchUpId: source.matchUpId };
  const key = JSON.stringify(['winner', donor.structureId, donor.matchUpId]);
  expect(stored()?.sideExitProvenance).toEqual({ [key]: entry });
  expect(final.sideExitProvenance).toEqual({ [3 - winningSide]: entry });
  expect(
    engine.findMatchUp({ drawId, matchUpId: final.matchUpId, inContext: true }).matchUp?.sideExitProvenance,
  ).toEqual({ [3 - winningSide]: entry });
  expect(engine.setMatchUpStatus({ drawId, matchUpId: source.matchUpId, outcome: clearOutcome }).success).toBe(true);
  expect(stored()?.sideExitProvenance).toBeUndefined();
});

it.each([1, 2])('anchors both reversed arrivals to the donating winner IDs in orientation %s', (side) => {
  const [first, second] = side === 1 ? [feeder, other] : [other, feeder];
  const entries: SideExitProvenance = {
    [side]: { sourceMatchUpId: first.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER },
    [3 - side]: { sourceMatchUpId: second.matchUpId, previousMatchUpStatus: BYE },
  };
  const verified = keyReversedWinnerPair(entries, receiver, structure, first, second, side);
  const expected = Object.fromEntries(
    [first, second].map((donor, index) => {
      expect(donor.winnerMatchUpId).toBe(receiver.matchUpId);
      const entry = entries[index === 0 ? side : 3 - side];
      return [JSON.stringify(['winner', context.structureId, donor.matchUpId]), entry];
    }),
  );
  expect(verified).toEqual(expected);
  const hydrated = { ...receiver, sideExitProvenance: verified };
  projectExitReceiptSides(hydrated, structure);
  expect(hydrated.sideExitProvenance).toEqual({ [3 - side]: entries[side], [side]: entries[3 - side] });
});

it.each([
  { name: 'only the first reverses', first: [21], second: [21] },
  { name: 'first donor ambiguous', first: [8, 21], second: [8] },
  { name: 'second donor ambiguous', first: [21], second: [8, 21] },
  { name: 'both donors ambiguous', first: [8, 21], second: [8, 21] },
])('refuses the whole planned write when $name', ({ first, second }) => {
  const a = { ...feeder, drawPositions: first };
  const b = { ...other, drawPositions: second };
  const draw = { drawId: 'd', structures: [{ ...structure, matchUps: [a, b, receiver] }] };
  const entries: SideExitProvenance = {
    1: { sourceMatchUpId: a.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER },
    2: { sourceMatchUpId: b.matchUpId, previousMatchUpStatus: BYE },
  };
  const unresolved = keyReversedWinnerPair(entries, receiver, draw.structures[0], a, b, 1);
  expect(unresolved).toBe(entries);
  for (const force of [false, true]) {
    const before = structuredClone(draw);
    const notices = captureNotices(() => {
      const result = applyOwnedPlan({
        shape: 'direction',
        args: { drawDefinition: draw, request: { flags: { propagateRetirementAsExit: false } }, force },
        ops: [
          { op: 'setMatchUpDrawPositions', matchUpId: a.matchUpId, drawPositions: [] },
          { op: 'setSideExitProvenance', matchUpId: receiver.matchUpId, provenance: unresolved },
        ],
      });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.info).toContain(receiver.matchUpId);
    });
    expect(notices).toEqual([]);
    expect(draw).toEqual(before);
  }
});

it('leaves an ordinary two-winner assignment and mismatched historical origins alone', () => {
  const entries: SideExitProvenance = {
    1: { sourceMatchUpId: other.matchUpId, previousMatchUpStatus: BYE },
    2: { sourceMatchUpId: feeder.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER },
  };
  expect(keyReversedWinnerPair(entries, receiver, structure, other, feeder, 1)).toBe(entries);
  expect(keyReversedWinnerPair(entries, receiver, structure, feeder, other, 1)).toBe(entries);
  const first = keyWinnerFeederReceipt({ provenance: entries, receiver, structure, feeder: other, sideNumber: 1 });
  const result = keyWinnerFeederReceipt({ provenance: first, receiver, structure, feeder, sideNumber: 2 });
  expect(result).toEqual({
    [JSON.stringify(['winner', context.structureId, other.matchUpId])]: entries[1],
    [JSON.stringify(['winner', context.structureId, feeder.matchUpId])]: entries[2],
  });
});

it.each([true, false])(
  'keeps the other stored receipt intact when a single winner side reverses (direct origin %s)',
  (direct) => {
    const relay = { ...context, matchUpId: 'relay', winnerMatchUpId: feeder.matchUpId };
    const origin = { ...context, matchUpId: receipt.sourceMatchUpId, winnerMatchUpId: relay.matchUpId };
    const history = { ...receipt, sourceMatchUpId: direct ? feeder.matchUpId : origin.matchUpId };
    const otherKey = JSON.stringify(['winner', context.structureId, other.matchUpId]);
    const originalOther = { previousMatchUpStatus: COMPLETED, sourceMatchUpId: 'independent-history' } as const;
    const before = JSON.stringify(originalOther);
    const provenance = { 1: history, [otherKey]: originalOther };
    const keyed = keyWinnerFeederReceipt({
      provenance,
      receiver,
      feeder,
      sideNumber: 1,
      structure: { ...structure, matchUps: [receiver, feeder, other, origin, relay] },
    });
    expect(keyed).toEqual({
      [JSON.stringify(['winner', context.structureId, feeder.matchUpId])]: history,
      [otherKey]: originalOther,
    });
    expect(keyed[otherKey]).toBe(originalOther);
    expect(JSON.stringify(keyed[otherKey])).toBe(before);
  },
);

it.each([
  'missing origin',
  'duplicate origin',
  'cycle',
  'origin passes through receiver',
  'other donor also occupies the receiving seat',
  'two pending sides',
  'key already occupied',
] as const)('leaves the proposed receipt unqualified for %s', (reason) => {
  const origin = { ...context, matchUpId: receipt.sourceMatchUpId, winnerMatchUpId: feeder.matchUpId };
  const companion = { ...other, drawPositions: [8] };
  const members: HydratedMatchUp[] = [feeder, companion, receiver];
  const provenance: SideExitProvenance = { 1: receipt };
  if (reason !== 'missing origin') members.push(origin);
  if (reason === 'duplicate origin') members.push({ ...origin });
  if (reason === 'cycle') origin.winnerMatchUpId = origin.matchUpId;
  if (reason === 'origin passes through receiver') origin.winnerMatchUpId = receiver.matchUpId;
  if (reason === 'other donor also occupies the receiving seat') companion.drawPositions = [8, 21];
  if (reason === 'two pending sides') provenance[2] = { sourceMatchUpId: other.matchUpId };
  if (reason === 'key already occupied')
    provenance[JSON.stringify(['winner', context.structureId, feeder.matchUpId])] = { sourceMatchUpId: 'existing' };
  expect(
    keyWinnerFeederReceipt({
      provenance,
      receiver,
      feeder,
      sideNumber: 1,
      structure: { ...structure, matchUps: members },
    }),
  ).toBe(provenance);
});
