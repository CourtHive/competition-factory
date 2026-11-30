import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { addFinishingRounds as esm } from 'tods-competition-factory/finishing-rounds';

const require = createRequire(import.meta.url);
const { addFinishingRounds: cjs } = require('tods-competition-factory/finishing-rounds');
for (const stamp of [esm, cjs]) {
  const matchUps = [{ matchUpId: 'playoff', roundNumber: 1, roundPosition: 1 }];
  assert.equal(stamp({ matchUps, finishingPositionOffset: 2 }), matchUps);
  assert.deepEqual(matchUps[0].finishingPositionRange, { winner: [3, 3], loser: [4, 4] });
  assert.equal(stamp({}).error.code, 'ERR_MISSING_MATCHUPS');
}
assert.ok(
  !Object.keys(require.cache).some((file) => /tods-competition-factory\.(development|production)\.cjs/.test(file)),
);

// Load the engines after their subpaths. Each engine's copy provider must still see exactly the rounds passed to it.
for (const [stamp, root] of [
  [esm, await import('tods-competition-factory')],
  [cjs, require('tods-competition-factory')],
]) {
  const previous = root.globalState.getProvider();
  const counts = [];
  const provider = Object.create(previous);
  provider.makeDeepCopy = (value) => {
    counts.push(value.matchUpsCount);
    return value;
  };
  try {
    root.globalState.setStateProvider(provider);
    stamp({ matchUps: [{ matchUpId: 'final', roundNumber: 1, roundPosition: 1 }] });
    assert.deepEqual(counts, [1]);
  } finally {
    root.globalState.setStateProvider(previous);
  }
}
