import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, mkdtemp, open, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

import { migrateRecord } from './sideExitReceipts.mjs';

function combine(target, counts) {
  for (const [key, value] of Object.entries(counts)) {
    if (key === 'unresolved') combine((target.unresolved ??= {}), value);
    else target[key] = (target[key] ?? 0) + value;
  }
}

function losslessSerialization(line, row) {
  const compact = line.replace(/"(?:[^"\\]|\\.)*"|[ \t\r\n]+/g, (token) => (token.startsWith('"') ? token : ''));
  return compact === JSON.stringify(row);
}

function proposeRow(row, line, readDraw) {
  const { record, counts } = migrateRecord(row?.data, readDraw);
  // JSON.parse may discard repeated object keys or round large numeric literals anywhere in the envelope.
  if (counts.moved && !losslessSerialization(line, row)) {
    counts.unresolved.sourceRoundTripChanged = counts.moved;
    counts.moved = 0;
  }
  return { counts, row: counts.moved ? { ...row, data: record } : row };
}

/** Stream the original {data: tournamentRecord} JSONL export, retaining all envelope fields. */
export async function migrateFile(input, output, readDraw) {
  if (output && resolve(input) === resolve(output)) throw new Error('The output must be a new file');
  const sha = createHash('sha256');
  const summary = { rows: 0, idempotenceCheckedRecords: 0, changedRecords: 0, receipts: {} };
  const temporary = output ? await mkdtemp(join(dirname(output), '.receipt-migration-')) : undefined;
  let file;
  let source;
  try {
    if (temporary) file = await open(join(temporary, 'records'), 'wx', 0o600);
    source = createReadStream(input);
    source.on('data', (bytes) => sha.update(bytes));
    for await (const line of createInterface({ input: source, crlfDelay: Infinity })) {
      const row = JSON.parse(line);
      const { row: proposed, counts } = proposeRow(row, line, readDraw);
      const nextLine = counts.moved ? JSON.stringify(proposed) : line;
      const second = proposeRow(proposed, nextLine, readDraw);
      if (
        second.counts.moved ||
        !isDeepStrictEqual(proposed, second.row) ||
        !isDeepStrictEqual(counts.unresolved, second.counts.unresolved)
      )
        throw new Error('Idempotence check failed');
      summary.idempotenceCheckedRecords++;
      combine(summary.receipts, counts);
      summary.rows++;
      if (counts.moved) summary.changedRecords++;
      if (file) await file.writeFile(nextLine + '\n');
    }
    if (file) {
      await file.close();
      file = undefined;
      // An existing target (including an alias of the input) cannot be replaced.
      await link(join(temporary, 'records'), output);
    }
    return { ...summary, inputSha256: sha.digest('hex'), dryRun: !output };
  } finally {
    source?.destroy();
    await file?.close();
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseArgs({
    allowPositionals: true,
    options: { output: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (args.values.help) {
    process.stdout.write(
      'node migrateSideExitReceipts.mjs <tournament-export.jsonl> [--output <new-file>]\n' +
        'Dry runs print aggregate counts. Each input row must have a data member containing a tournament record.\n' +
        'An explicit output writes a separate complete export. Unverified receipts retain their original form.\n',
    );
    return;
  }
  if (args.positionals.length !== 1) throw new Error('Expected one input export');
  const { matchUpGovernor } = await import('tods-competition-factory/governors');
  const summary = await migrateFile(args.positionals[0], args.values.output, matchUpGovernor.allDrawMatchUps);
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(() => {
    // The JSON parser and filesystem errors may contain private input text or source paths.
    process.stderr.write('Migration did not complete. Check the input JSONL, factory build and output destination.\n');
    process.exitCode = 1;
  });
}
