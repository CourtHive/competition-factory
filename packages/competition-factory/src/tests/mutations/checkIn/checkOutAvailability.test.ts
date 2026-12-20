import { getMatchUpCheckInState } from '@Query/matchUp/getMatchUpCheckInState';
import { expect, it } from 'vitest';

// constants and types
import { COMPLETED, IN_PROGRESS, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

it('exposes the match-level checkout restriction for play and recorded scores', () => {
  for (const [matchUpStatus, score, checkOutAllowed] of [
    [TO_BE_PLAYED, undefined, true],
    [IN_PROGRESS, undefined, false],
    [COMPLETED, undefined, false],
    [TO_BE_PLAYED, { sets: [{ side1Score: 1 }] }, false],
    [TO_BE_PLAYED, { side2PointScore: '15' }, false],
  ] as const) {
    const matchUp = { matchUpId: 'm', hasContext: true, matchUpStatus, score } as HydratedMatchUp;
    expect(getMatchUpCheckInState({ matchUp })).toMatchObject({ checkOutAllowed });
  }
});
