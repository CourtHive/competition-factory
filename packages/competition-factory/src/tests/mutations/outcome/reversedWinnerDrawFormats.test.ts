import { CURTIS_CONSOLATION, DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP_TO_SF } from '@Constants/drawDefinitionConstants';
import { keyReversedWinnerPair, keyWinnerFeederReceipt } from '@Helpers/drawTopology/feederReceipts';
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { captureNotices } from '../notifications/noticeConformance/harness';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { defined } from '@Tests/helpers/defined';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';
import type { MatchUpStatusUnion, SideExitProvenance } from '@Types/tournamentTypes';

type Step = [structure: string, round: number, position: number, winningSide?: number, status?: MatchUpStatusUnion];
type Fixture = {
  drawId: string;
  config: Parameters<typeof prepareDraw>[0];
  steps: Step[];
  structure: string;
  receiver: [number, number];
  donors: [[number, number], [number, number]];
  seats: [number, number];
  arrivingSide: number;
};

const fixtures: Fixture[] = [
  {
    drawId: 'converges-onto-awarded-seat-first',
    config: {
      drawType: DOUBLE_ELIMINATION,
      seed: 20605236,
      drawSize: 16,
      participantsCount: 11,
      propagateExitStatus: true,
    },
    steps: [
      ['Main', 1, 2, 2],
      ['Main', 1, 7, 1],
      ['Main', 1, 4, 1, WALKOVER],
      ['Main', 2, 1, 2],
      ['Main', 2, 2, 2, WALKOVER],
      ['Backdraw', 2, 1, 2],
      ['Main', 2, 4, 1],
      ['Backdraw', 2, 4, undefined, DOUBLE_WALKOVER],
      ['Main', 2, 3, undefined, DOUBLE_DEFAULT],
      ['Main', 3, 1, 1, WALKOVER],
    ],
    structure: 'Backdraw',
    receiver: [5, 1],
    donors: [
      [4, 2],
      [4, 1],
    ],
    seats: [3, 8],
    arrivingSide: 2,
  },
  // Re-pinned for the pending exit (a winner is set only where a seat is held): the early-census schedules no longer
  // seated both reversed arrivals before the deciding score. Found with `generateSchedule` (seeds from 9700000,
  // propagation on) and shrunk to the steps that keep both reversed seats, both feeder-keyed receipts and every refusal.
  {
    drawId: 'sweep-9700212-curtis',
    config: {
      drawType: CURTIS_CONSOLATION,
      seed: 9700212,
      drawSize: 32,
      participantsCount: 32,
      propagateExitStatus: true,
    },
    steps: [
      ['Main', 1, 9, 1, WALKOVER],
      ['Main', 1, 11, 1],
      ['Main', 1, 12, 1],
      ['Main', 1, 6, 2],
      ['Main', 1, 10, 2],
      ['Main', 1, 5, 1],
      ['Main', 1, 7, undefined, DOUBLE_WALKOVER],
      ['Consolation 1', 1, 6, undefined, DOUBLE_WALKOVER],
      ['Main', 2, 3, 1, WALKOVER],
    ],
    structure: 'Consolation 1',
    receiver: [3, 3],
    donors: [
      [2, 6],
      [2, 5],
    ],
    seats: [6, 18],
    arrivingSide: 2,
  },
  {
    drawId: 'sweep-9700212-feed-in',
    config: {
      drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
      seed: 9700212,
      drawSize: 32,
      participantsCount: 32,
      propagateExitStatus: true,
    },
    steps: [
      ['Main', 1, 9, 1, WALKOVER],
      ['Main', 1, 11, 1],
      ['Main', 1, 12, 1],
      ['Main', 1, 6, 2],
      ['Main', 1, 10, 2],
      ['Main', 1, 5, 1],
      ['Main', 1, 7, undefined, DOUBLE_WALKOVER],
      ['Consolation', 1, 6, undefined, DOUBLE_WALKOVER],
      ['Main', 2, 3, 1, WALKOVER],
    ],
    structure: 'Consolation',
    receiver: [3, 3],
    donors: [
      [2, 6],
      [2, 5],
    ],
    seats: [12, 24],
    arrivingSide: 2,
  },
];

afterEach(() => engine.reset());

function prepare(fixture: Fixture) {
  const { drawId, config, steps } = fixture;
  expect(prepareDraw(config, drawId)).toBe(true);
  const matches = defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps, 'draw matches');
  const request = ([name, round, position, winningSide, matchUpStatus]: Step) => {
    const source = defined(
      matches.find((m) => m.structureName === name && m.roundNumber === round && m.roundPosition === position),
      'scheduled match',
    );
    return {
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: config.propagateExitStatus,
      outcome: { ...(winningSide ? { winningSide } : {}), ...(matchUpStatus ? { matchUpStatus } : {}) },
    };
  };
  for (const step of steps.slice(0, -1)) expect(engine.setMatchUpStatus(request(step)).success).toBe(true);
  const params = request(defined(steps.at(-1), 'score to settle both arrivals'));
  return { params, record: structuredClone(engine.getTournament().tournamentRecord) };
}

function geometry(fixture: Fixture, record: ReturnType<typeof engine.getTournament>['tournamentRecord']) {
  const draw = defined(
    record.events?.flatMap((e) => e.drawDefinitions ?? []).find((d) => d.drawId === fixture.drawId),
    'draw',
  );
  const structure = defined(
    draw.structures?.find((s) => s.structureName === fixture.structure),
    'receiving structure',
  );
  const matches = defined(matchUpsOf(structure), 'structure matches');
  const at = ([round, position]: [number, number]) =>
    defined(
      matches.find((m) => m.roundNumber === round && m.roundPosition === position),
      'structure match',
    );
  const receiver = at(fixture.receiver);
  const donors = fixture.donors.map(at);
  expect(
    matches
      .filter((m) => m.winnerMatchUpId === receiver.matchUpId)
      .map((m) => m.matchUpId)
      .sort(),
  ).toEqual(donors.map((m) => m.matchUpId).sort());
  expect(donors[0].matchUpId).not.toBe(donors[1].matchUpId);
  return { structure, receiver, donors };
}

it.each(fixtures)('$config.drawType attributes both reversed arrivals to their actual incoming winners', (fixture) => {
  const { params, record } = prepare(fixture);
  const { receiver, donors } = geometry(fixture, record);
  const publicMatch = defined(
    engine
      .allDrawMatchUps({ drawId: fixture.drawId, inContext: true })
      .matchUps?.find((m) => m.matchUpId === receiver.matchUpId),
    'public match',
  );
  // Both occupied seats are visible at arrival. Settling the double exit can subsequently vacate one.
  expect(publicMatch.sides?.map((s) => s.drawPosition)).toEqual(fixture.seats);
  for (const [index, donor] of donors.entries()) {
    const provisional = index === 0 ? fixture.arrivingSide : 3 - fixture.arrivingSide;
    const seat = 3 - provisional;
    const occupied = publicMatch.sides?.filter((s) => s.drawPosition && donor.drawPositions?.includes(s.drawPosition));
    expect(occupied?.map((s) => [s.sideNumber, s.drawPosition])).toEqual([[seat, fixture.seats[seat - 1]]]);
  }
  expect(engine.setMatchUpStatus(params).success).toBe(true);
  const settled = geometry(fixture, engine.getTournament().tournamentRecord);
  const receipts = defined(settled.receiver.sideExitProvenance, 'stored receipts');
  const keys = donors.map((d) => JSON.stringify(['winner', settled.structure.structureId, d.matchUpId]));
  expect(Object.keys(receipts).sort()).toEqual([...keys].sort());
  expect(keys.map((key) => receipts[key]?.sourceMatchUpId)).toEqual(donors.map((d) => d.matchUpId));
});

it.each(fixtures)('$config.drawType keeps ordinary winner arrivals on their proven sides', (fixture) => {
  const { record } = prepare(fixture);
  const { structure, receiver, donors } = geometry(fixture, record);
  const matches = defined(engine.allDrawMatchUps({ drawId: fixture.drawId, inContext: true }).matchUps, 'draw matches');
  const view = (id: string) =>
    defined(
      matches.find((m) => m.matchUpId === id),
      'in-context match',
    );
  const target = view(receiver.matchUpId);
  const [first, second] = donors.map((d) => view(d.matchUpId));
  const firstSide = 3 - fixture.arrivingSide;
  const secondSide = fixture.arrivingSide;
  const provenance: SideExitProvenance = {
    [firstSide]: { sourceMatchUpId: first.matchUpId, matchUpStatus: WALKOVER },
    [secondSide]: { sourceMatchUpId: second.matchUpId, matchUpStatus: WALKOVER },
  };
  expect(keyReversedWinnerPair(provenance, target, structure, first, second, firstSide)).toBe(provenance);
  const one = keyWinnerFeederReceipt({ provenance, structure, receiver: target, feeder: first, sideNumber: firstSide });
  const both = keyWinnerFeederReceipt({
    provenance: one,
    structure,
    receiver: target,
    feeder: second,
    sideNumber: secondSide,
  });
  expect(both).toEqual({
    [JSON.stringify(['winner', structure.structureId, first.matchUpId])]: provenance[firstSide],
    [JSON.stringify(['winner', structure.structureId, second.matchUpId])]: provenance[secondSide],
  });
});

for (const fixture of fixtures) {
  it.each([
    'only the first donor reverses',
    'the first donor occupies both seats',
    'the second donor occupies both seats',
    'both donors occupy both seats',
  ] as const)(fixture.config.drawType + ' refuses the score when %s', (variant) => {
    const { params, record } = prepare(fixture);
    const { donors, receiver } = geometry(fixture, record);
    if (variant === 'only the first donor reverses')
      donors[1].drawPositions = [fixture.seats[2 - fixture.arrivingSide]];
    if (variant === 'the first donor occupies both seats' || variant === 'both donors occupy both seats')
      donors[0].drawPositions = [...fixture.seats];
    if (variant === 'the second donor occupies both seats' || variant === 'both donors occupy both seats')
      donors[1].drawPositions = [...fixture.seats];
    engine.setState(record);
    const before = structuredClone(engine.getTournament().tournamentRecord);
    for (const force of [false, true]) {
      const notices = captureNotices(() => {
        const result = engine.setMatchUpStatus({ ...params, force });
        expect(result.error).toEqual(INVALID_VALUES);
        for (const id of [receiver.matchUpId, ...donors.map((d) => d.matchUpId)]) expect(result.info).toContain(id);
      });
      expect(notices).toEqual([]);
      expect(engine.getTournament().tournamentRecord).toEqual(before);
    }
  });
}
