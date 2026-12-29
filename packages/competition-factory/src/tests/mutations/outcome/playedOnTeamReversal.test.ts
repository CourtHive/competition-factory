import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

import { setClock } from '@Tools/clock';
import { digest, drawId, dual, fixture, side2, summary } from './teamReversalFixture';

afterEach(() => {
  setClock();
});

const observer = vi.hoisted(() => ({ active: false, changedLiveScore: false }));
vi.mock('@Mutate/matchUps/score/modifyMatchUpScore', async (load) => {
  const actual = await load<typeof import('@Mutate/matchUps/score/modifyMatchUpScore')>();
  return {
    ...actual,
    modifyMatchUpScore(...args: Parameters<typeof actual.modifyMatchUpScore>) {
      if (!observer.active) return actual.modifyMatchUpScore(...args);
      const before = digest();
      const result = actual.modifyMatchUpScore(...args);
      if (digest() !== before) observer.changedLiveScore = true;
      return result;
    },
  };
});

const routes = ['direct', 'queueOff', 'queueOn'] as const;
const cells = routes.map((route) => ({ route }));
type Cell = (typeof cells)[number];

function loadState(played: boolean, competingSeat: boolean) {
  const record = fixture(played);
  const structures = record.events![0].drawDefinitions![0].structures!;
  const main = structures.find((s) => s.stage === 'MAIN')!;
  const back = structures.find((s) => s.stage === 'CONSOLATION')!;
  const team5 = positionAssignmentsOf(main)!.find((a) => a.drawPosition === 5)!.participantId!;
  const seat = positionAssignmentsOf(back)!.find((a) => a.drawPosition === 3)!;
  if (competingSeat) seat.participantId = team5;
  else delete seat.participantId;
  expect(engine.setState(record).success).toBe(true);

  setClock('2026-01-01T00:01:00.000Z');
  expect(summary()).toMatchObject({
    parent: ['WALKOVER', 1],
    semifinal: played ? ['RETIRED', 2] : ['TO_BE_PLAYED', null],
    backdrawTeam5: competingSeat ? [3] : [],
  });
}

function submit({ route }: Cell, clearExit = false) {
  const team = dual(1, 3);
  const params = clearExit
    ? { drawId, matchUpId: team.matchUpId, outcome: { matchUpStatus: 'TO_BE_PLAYED' as const } }
    : { drawId, matchUpId: team.tieMatchUps![1].matchUpId, outcome: side2() };
  return route === 'direct'
    ? engine.setMatchUpStatus(params)
    : engine.executionQueue([{ method: 'setMatchUpStatus', params }], route === 'queueOn');
}

function expectPreflightRefusal(cell: Cell, code: string) {
  expect(submit(cell).success).toBe(true);
  expect(summary()).toMatchObject({ line: ['COMPLETED', 2], parent: ['WALKOVER', 1] });
  const before = digest();
  observer.changedLiveScore = false;
  observer.active = true;
  try {
    const result = submit(cell, true);
    expect.soft(result.error?.code).toBe(code);
  } finally {
    observer.active = false;
    expect.soft(digest(), 'entire record after the call').toBe(before);
    expect.soft(observer.changedLiveScore, 'live score write before refusal or restore').toBe(false);
  }
}

describe('played-on winner reversal', () => {
  for (const competingSeat of [false, true]) {
    it.each(cells)(`preserves the played retirement in $route (competing assignment ${competingSeat})`, (cell) => {
      loadState(true, competingSeat);
      expectPreflightRefusal(cell, 'ERR_RESULTS_DOWNSTREAM');
    });
  }
});

describe('independent duplicate-assignment preflight', () => {
  it.each(cells)('refuses before writing on an unplayed semifinal in $route', (cell) => {
    loadState(false, true);
    expectPreflightRefusal(cell, 'ERR_EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT');
  });

  it.each(cells)('accepts a legal unplayed reversal with a free assignment in $route', (cell) => {
    loadState(false, false);
    expect(submit(cell).success).toBe(true);
    expect(submit(cell, true).success).toBe(true);
    expect(summary()).toMatchObject({
      line: ['COMPLETED', 2],
      parent: ['COMPLETED', 2],
      semifinal: ['TO_BE_PLAYED', null],
      semifinalSeats: [6, 8],
      backdrawTeam5: [4],
      backdrawTeam6: [],
    });
  });
});
