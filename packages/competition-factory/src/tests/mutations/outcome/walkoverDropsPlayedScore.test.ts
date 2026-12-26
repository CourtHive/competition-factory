import mocks from '@Assemblies/engines/mock';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { CURTIS_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';

const drawId = 'walkover-drops-score';

// The next match already holds the exit of a double walkover, so its award is settled again with the corrected result.
it.each([
  [SINGLE_ELIMINATION, 1],
  [SINGLE_ELIMINATION, 2],
  [CURTIS_CONSOLATION, 1],
  [CURTIS_CONSOLATION, 2],
])('%s: a played match corrected to a walkover for side %i keeps nothing it had scored', (drawType, winningSide) => {
  mocks.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, drawType, drawId }], nonRandom: 5, setState: true });
  const read = () => defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
  const [first, second] = read().filter(({ roundNumber }) => roundNumber === 1);
  const { outcome } = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
  const correction = { matchUpStatus: WALKOVER, winningSide };
  for (const [matchUpId, entered] of [
    [second.matchUpId, { matchUpStatus: DOUBLE_WALKOVER }],
    [first.matchUpId, outcome],
    [first.matchUpId, correction],
  ] as const) {
    expect(engine.setMatchUpStatus({ outcome: entered, matchUpId, drawId } as any).success).toBe(true);
  }
  const corrected = defined(read().find(({ matchUpId }) => matchUpId === first.matchUpId));
  expect(corrected).toMatchObject(correction);
  expect(checkScoreHasValue({ score: corrected.score })).toBe(false);
  expect(engine.getDrawInconsistencies({ drawId }).inconsistencies).toEqual([]);
});
