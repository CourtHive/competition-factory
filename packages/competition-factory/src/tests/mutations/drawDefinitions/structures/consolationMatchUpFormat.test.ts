import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { UNRECOGNIZED_MATCHUP_FORMAT } from '@Constants/errorConditionConstants';
import { AD_HOC, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

describe('generateConsolationStructure matchUpFormat', () => {
  it.each([AD_HOC, SINGLE_ELIMINATION])(
    'a %s consolation structure carries the matchUpFormat it is given',
    (structureType) => {
      const matchUpFormat = 'SET1-S:4/TB7';
      const result = tournamentEngine.generateConsolationStructure({ structureType, matchUpFormat, drawSize: 4 });
      expect(result.success).toEqual(true);
      expect(result.structures?.map((structure) => structure.matchUpFormat)).toEqual([matchUpFormat]);
    },
  );

  it('refuses a matchUpFormat that is not valid, rather than ignoring it', () => {
    const result = tournamentEngine.generateConsolationStructure({ structureType: AD_HOC, matchUpFormat: 'BOGUS' });
    expect(result.error).toEqual(UNRECOGNIZED_MATCHUP_FORMAT);
  });
});
