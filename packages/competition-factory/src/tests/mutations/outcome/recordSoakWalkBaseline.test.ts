import { runRecordSoak, soakOptions } from '@Tests/testHarness/outcome/recordSoak';
import { afterEach, expect, test, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

// constants
import { COMPLETED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

// the soak's draw preparation (drawSize 0) loads the record under soak; every other call builds a mock as usual
vi.mock('@Assemblies/engines/mock', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { soakDraw } = await import('@Tests/testHarness/outcome/recordSoakState');
  return {
    default: {
      ...actual.default,
      generateTournamentRecord: (args: any) =>
        args?.drawProfiles?.[0]?.drawSize === 0 ? soakDraw.load() : actual.default.generateTournamentRecord(args),
    },
  };
});

let outDir: string | undefined;
afterEach(() => {
  if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
  outDir = undefined;
});

/**
 * Arm (a) writes each decided matchUp's own outcome over itself. A walkover stored with a legacy `matchUpStatusCodes`
 * array that puts its code on the winner's side is an inconsistency on the record as loaded; arm (a)'s rewrite drops
 * the array, so the draw it leaves behind is consistent. The walks' baseline names what fails before any walk, so it
 * must be read from the record as loaded.
 */
test('the walk baseline is read from the record as loaded, not from what the own-outcome arm left', () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: SINGLE_ELIMINATION, drawSize: 4 }],
    completeAllMatchUps: true,
  });
  const drawDefinition: any = tournamentRecord.events?.[0].drawDefinitions?.[0];
  const final = drawDefinition.structures[0].matchUps.find((matchUp: any) => matchUp.roundNumber === 2);
  expect(final.matchUpStatus).toEqual(COMPLETED);
  final.matchUpStatus = WALKOVER;
  final.score = undefined;
  // the legacy positional array: index 0 is side 1, here the winner's side
  // a record written before 8.0.0: a call refuses `matchUpStatusCodes`, send `sideStatusCodes` or `matchUpStatusCode`
  final.matchUpStatusCodes = final.winningSide === 1 ? ['W3'] : [undefined, 'W3'];

  tournamentEngine.setState(structuredClone(tournamentRecord));
  const { matchUp: loaded } = tournamentEngine.findMatchUp({ drawId, matchUpId: final.matchUpId });
  expect(loaded.matchUpStatusCodes).toBeDefined();

  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'record-soak-baseline-'));
  const recordsFile = path.join(outDir, 'records.jsonl');
  const line = { tournamentId: tournamentRecord.tournamentId, provider: 'TEST', record: tournamentRecord };
  fs.writeFileSync(recordsFile, JSON.stringify(line) + '\n');

  const options = { ...soakOptions(), recordsFile, outDir, arms: 'ab', seeds: 1, steps: 1, relational: false };
  runRecordSoak(options);

  const events = fs
    .readFileSync(path.join(outDir, 'records.ab.v2.events.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((text) => JSON.parse(text));
  const reapplied = events.filter((event) => event.op === 'reapply' && event.matchUpId === final.matchUpId);
  expect(reapplied.map((event) => event.class)).toEqual(['ok']);
  const baselines = events.filter((event) => event.op === 'baseline');
  expect(baselines.length).toEqual(1);
  expect(baselines[0].failingBefore).toContain('DRAW_INCONSISTENCY');
});
