import { getStructureReports } from '@Query/structure/structureReport';
import { generateReport } from '@Query/reports/generateReport';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { STRUCTURE_REPORT } from '@Constants/reportConstants';

/**
 * A drawDefinition with no `structures` has nothing to report: it is skipped,
 * rather than contributing an `undefined` entry that the unified structure
 * report then dereferences and throws on.
 */
describe('Structure report — a draw with no structures', () => {
  const getRecord = () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }, { drawSize: 4 }],
    });
    const [strippedDraw, intactDraw] = (tournamentRecord.events ?? []).map(
      (event) => event.drawDefinitions?.[0] as any,
    );
    delete strippedDraw.structures;
    return { tournamentRecord, strippedDraw, intactDraw };
  };

  it('getStructureReports skips the draw and still reports the others', () => {
    const { tournamentRecord, strippedDraw, intactDraw } = getRecord();
    const result = getStructureReports({ tournamentRecord });

    expect(result.structureReports?.length).toBeGreaterThan(0);
    expect(result.structureReports?.every((report) => typeof report === 'object' && report !== null)).toBe(true);
    expect(result.structureReports?.some((report) => report?.drawId === strippedDraw.drawId)).toBe(false);
    expect(result.structureReports?.some((report) => report?.drawId === intactDraw.drawId)).toBe(true);
  });

  it('generateReport returns a structure report without throwing', () => {
    const { tournamentRecord, intactDraw } = getRecord();
    const result: any = generateReport({ tournamentRecord, reportId: STRUCTURE_REPORT });

    expect(result.error).toBeUndefined();
    expect(result.rows.map((row: any) => row.drawId)).toEqual([intactDraw.drawId]);
  });
});
