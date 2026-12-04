import { getStructureReports } from '@Query/structure/structureReport';
import { expect, it } from 'vitest';

// constants
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';

it('getStructureReports without a tournamentRecord refuses with MISSING_TOURNAMENT_RECORD, as every report does', () => {
  const result: any = getStructureReports({} as any);
  expect(result.error).toEqual(MISSING_TOURNAMENT_RECORD);
});
