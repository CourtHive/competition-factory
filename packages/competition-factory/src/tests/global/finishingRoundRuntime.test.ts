import { expect, it, vi } from 'vitest';

it('stamps a standalone draw before the engine installs its logging and copy hooks', async () => {
  vi.resetModules();
  const { addFinishingRounds } = await import('@Query/structure/addFinishingRounds');
  const { finishingRoundRuntime } = await import('@Tools/finishingRoundRuntime');
  expect(finishingRoundRuntime.logger).toBeUndefined();
  const matchUps = [{ matchUpId: 'final', roundNumber: 1 }];
  expect(addFinishingRounds({ matchUps })).toBe(matchUps);
  expect(matchUps[0]).toMatchObject({ finishingRound: 1, finishingPositionRange: { winner: [1, 1], loser: [2, 2] } });
});

it('logs missing round data only when finishing-round diagnostics are enabled', async () => {
  const { getDevContext, setDevContext } = await import('@Global/state/globalState');
  const { getGlobalLog, purgeGlobalLog } = await import('@Functions/global/globalLog');
  const { addFinishingRounds } = await import('@Query/structure/addFinishingRounds');
  const previous = getDevContext();
  const matchUps = [{ matchUpId: 'unassigned' }];
  try {
    purgeGlobalLog();
    for (const context of [false, true, { finishingRound: false }]) {
      setDevContext(context);
      addFinishingRounds({ matchUps });
    }
    expect(getGlobalLog(false)).toEqual([]);
    setDevContext({ finishingRound: true });
    addFinishingRounds({ matchUps });
    expect(getGlobalLog(false)).toEqual([
      { method: 'addFinishingRounds', roundFinishingData: {}, matchUp: matchUps[0] },
    ]);
  } finally {
    setDevContext(previous);
    purgeGlobalLog();
  }
});
