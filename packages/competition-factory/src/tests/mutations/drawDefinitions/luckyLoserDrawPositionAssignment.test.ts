/**
 * Smoke test for the luckyLoserDrawPositionAssignment passthrough mutator.
 */
import { describe, expect, it } from 'vitest';

import { luckyLoserDrawPositionAssignment } from '@Mutate/drawDefinitions/luckyLoserDrawPositionAssignment';

describe('luckyLoserDrawPositionAssignment', () => {
  it('returns an error envelope when required params are missing', () => {
    // Thin passthrough to positionLuckyLoser — without a tournamentRecord / drawId
    // it should return the underlying error envelope rather than throwing.
    // @ts-expect-error -- structureId and drawPosition are required; the call omits them to probe the runtime refusal
    const result: any = luckyLoserDrawPositionAssignment({});
    expect(result).toBeDefined();
    expect(result.error || result.success === false).toBeTruthy();
  });
});
