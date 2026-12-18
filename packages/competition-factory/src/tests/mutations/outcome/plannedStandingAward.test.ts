import { retractStandingAward } from '@Mutate/matchUps/outcome/plan/standingAward';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { currentReceiptKey } from '@Query/matchUps/exitReceiptSides';
import { applyOutcomeOps } from '@Mutate/matchUps/outcome/ops';
import { defined } from '@Tests/helpers/defined';
import { expect, it } from 'vitest';

// constants and types
import {
  COMPLETED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  WALKOVER,
  DEFAULTED,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import { WINNER, TOP_DOWN } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, MatchUp } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

const kept = feederReceiptKey('winner', 'main', 'other');
const arrival = feederReceiptKey('winner', 'main', 'from');
const scoredTime = '2026-01-02T03:04:05.000Z';

function fixture(path: 'terminal' | 'same' | 'linked' = 'same') {
  const origin: MatchUp = {
    matchUpId: 'other',
    roundNumber: 1,
    roundPosition: 2,
    matchUpStatus: DOUBLE_DEFAULT,
    winnerMatchUpId: 'award',
    drawPositions: [5, 6],
  };
  const from: MatchUp = {
    matchUpId: 'from',
    roundNumber: 1,
    roundPosition: 1,
    matchUpStatus: COMPLETED,
    winningSide: 1,
    winnerMatchUpId: 'award',
    drawPositions: [3, 4],
  };
  const receipt = {
    sourceMatchUpId: origin.matchUpId,
    previousMatchUpStatus: DOUBLE_DEFAULT,
    matchUpStatus: DEFAULTED,
  } as const;
  const award: MatchUp = {
    matchUpId: 'award',
    roundNumber: 2,
    roundPosition: 1,
    matchUpStatus: DEFAULTED,
    winningSide: 1,
    drawPositions: [3],
    schedule: { scoredTime },
    ...(path === 'terminal' ? {} : { winnerMatchUpId: 'next' }),
    sideExitProvenance: {
      [kept]: receipt,
      [arrival]: { sourceMatchUpId: 'from', previousMatchUpStatus: COMPLETED },
    },
  };
  const linked = path === 'linked';
  const position = linked ? 2 : 3;
  const next: MatchUp = {
    matchUpId: 'next',
    roundNumber: linked ? 1 : 3,
    roundPosition: 1,
    matchUpStatus: TO_BE_PLAYED,
    drawPositions: [position],
  };
  const drawDefinition: DrawDefinition = {
    drawId: 'draw',
    structures: [{ structureId: 'main', matchUps: [origin, from, award, ...(path === 'same' ? [next] : [])] }],
  };
  if (linked) {
    drawDefinition.structures?.push({ structureId: 'decider', matchUps: [next] });
    drawDefinition.links = [
      {
        linkType: WINNER,
        source: { structureId: 'main', roundNumber: 2 },
        target: { structureId: 'decider', roundNumber: 1, feedProfile: TOP_DOWN },
      },
    ];
  }
  const read = (
    { tieMatchUps: _lines, ...raw }: MatchUp,
    drawPosition: number,
    structureId = 'main',
  ): HydratedMatchUp => ({
    ...raw,
    structureId,
    drawId: 'draw',
    eventId: 'event',
    tournamentId: 'tournament',
    sides: [
      { sideNumber: 1, drawPosition, participantId: raw.matchUpId === 'other' ? 'absent' : 'player' },
      { sideNumber: 2 },
    ],
  });
  const target = read(next, position, linked ? 'decider' : 'main');
  const view = {
    drawDefinition,
    isTeam: false,
    inContextDrawMatchUps: [read(from, 3), read(origin, 5), read(award, 3), ...(path === 'terminal' ? [] : [target])],
    retainedReceiptKey: (entry: HydratedMatchUp, side: number) => currentReceiptKey(award, entry, drawDefinition, side),
  };
  const withdrawn = new Set(['from']);
  const plan = () => retractStandingAward(view, 'from', 'award', withdrawn);
  return { plan, view, drawDefinition, origin, from, award, next, target, receipt, withdrawn };
}

it.each(['same', 'linked', 'terminal'] as const)('withdraws just the awarded position on a %s path', (path) => {
  const { plan, drawDefinition, award, next, receipt } = fixture(path);
  const before = structuredClone(drawDefinition);
  const onwardBefore = structuredClone(next);
  const { ops, onward } = defined(plan(), 'standing award');
  expect(drawDefinition).toStrictEqual(before);
  if (path === 'terminal') expect(onward).toBeUndefined();
  else
    expect(onward).toStrictEqual({
      matchUpId: 'next',
      participantId: 'player',
      drawPosition: path === 'linked' ? 2 : 3,
      linked: path === 'linked',
    });
  expect(ops.map(({ op }) => op)).toEqual(['setMatchUpDrawPositions', 'setSideExitProvenance', 'stampUpdatedAt']);
  expect(applyOutcomeOps(drawDefinition, ops)).toEqual({});
  expect(award.matchUpStatus).toBe(DEFAULTED);
  expect(award.drawPositions).toEqual([]);
  expect(award.schedule).toStrictEqual({ scoredTime });
  expect(award.sideExitProvenance).toStrictEqual({ [kept]: receipt });
  expect(award).not.toHaveProperty('winningSide');
  expect(award).not.toHaveProperty('score');
  expect(next).toStrictEqual(onwardBefore);
});

type Fixture = ReturnType<typeof fixture>;
const invalid: [string, (f: Fixture) => void][] = [
  [
    'missing incoming winner link',
    ({ from }) => {
      delete from.winnerMatchUpId;
    },
  ],
  [
    'missing outgoing winner link',
    ({ award }) => {
      delete award.winnerMatchUpId;
    },
  ],
  [
    'missing origin link',
    ({ origin }) => {
      delete origin.winnerMatchUpId;
    },
  ],
  [
    'missing receiver status',
    ({ award }) => {
      delete award.matchUpStatus;
    },
  ],
  [
    'missing next status',
    ({ next }) => {
      delete next.matchUpStatus;
    },
  ],
  [
    'missing time',
    ({ award }) => {
      delete award.schedule;
    },
  ],
  [
    'withdrawn origin',
    ({ withdrawn }) => {
      withdrawn.add('other');
    },
  ],
  [
    'uncertain receipt',
    ({ view }) => {
      view.retainedReceiptKey = () => undefined;
    },
  ],
  [
    'different winner',
    ({ target }) => {
      target.sides = [{ sideNumber: 1, drawPosition: 3, participantId: 'someone' }];
    },
  ],
  [
    'team',
    ({ view }) => {
      view.isTeam = true;
    },
  ],
];
it.each(invalid)('declines a %s without writing', (_name, change) => {
  const f = fixture();
  change(f);
  const before = structuredClone(f.drawDefinition);
  expect(f.plan()).toBeUndefined();
  expect(f.drawDefinition).toStrictEqual(before);
});

it('cannot follow a linked player by a coincident position or a missing draw link', () => {
  const f = fixture('linked');
  f.target.sides = [{ sideNumber: 1, participantId: 'someone', drawPosition: 3 }];
  expect(f.plan()).toBeUndefined();
  const other = fixture('linked');
  delete other.drawDefinition.links;
  expect(other.plan()).toBeUndefined();
});

it('keeps a walkover, the other position and its original time when only the exit was recorded', () => {
  const { plan, drawDefinition, view, origin, award } = fixture();
  const receipt = {
    sourceMatchUpId: origin.matchUpId,
    previousMatchUpStatus: DOUBLE_WALKOVER,
    matchUpStatus: WALKOVER,
  } as const;
  origin.matchUpStatus = DOUBLE_WALKOVER;
  award.matchUpStatus = WALKOVER;
  award.drawPositions = [3, 5];
  award.sideExitProvenance = { [kept]: receipt };
  const [, other, target] = view.inContextDrawMatchUps;
  other.matchUpStatus = DOUBLE_WALKOVER;
  target.matchUpStatus = WALKOVER;
  target.drawPositions = [3, 5];
  target.sides = [
    { sideNumber: 1, drawPosition: 3, participantId: 'player' },
    { sideNumber: 2, drawPosition: 5 },
  ];
  const { ops } = defined(plan(), 'walkover');
  expect(applyOutcomeOps(drawDefinition, ops)).toEqual({});
  expect(award.drawPositions).toEqual([5]);
  expect(award.matchUpStatus).toBe(WALKOVER);
  expect(award.sideExitProvenance).toStrictEqual({ [kept]: receipt });
  expect(award.schedule).toStrictEqual({ scoredTime });
  expect(award).not.toHaveProperty('winningSide');
});

it('does not infer a terminal award when the stored and hydrated link are both missing', () => {
  const { view, award, plan } = fixture();
  delete award.winnerMatchUpId;
  delete view.inContextDrawMatchUps[2].winnerMatchUpId;
  expect(plan()).toBeUndefined();
});
