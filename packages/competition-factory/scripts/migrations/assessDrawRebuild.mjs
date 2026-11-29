// One JSONL row per draw. An optional referenceDraw holds receipts from a known 8.x command replay.
// Only the snapshot reaches the method under test. This runner never writes to the input file.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';

const [inputPath, factoryPath] = process.argv.slice(2);
if (!inputPath) throw new Error('Usage: node assessDrawRebuild.mjs snapshots.jsonl [factory.cjs]');
const require = createRequire(import.meta.url);
const { rebuildDrawDefinition } = require(factoryPath ? resolve(factoryPath) : '../../dist/index.js');
const counts = {
  draws: 0,
  candidates: 0,
  unresolved: {},
  referencedCandidates: 0,
  exactReceiptMaps: 0,
  candidatesWithReferenceReceipts: 0,
  referenceReceiptsOnCandidates: 0,
  wrongReceipts: 0,
  missingReceipts: 0,
  additionalReceipts: 0,
  annotationOrSportingChanges: 0,
};
function splitReceipts(draw) {
  const rest = structuredClone(draw);
  const receipts = new Map();
  function visit(structure) {
    for (const match of structure.matchUps ?? []) {
      for (const [seat, entry] of Object.entries(match.sideExitProvenance ?? {})) {
        receipts.set(JSON.stringify([match.matchUpId, seat]), entry);
      }
      delete match.sideExitProvenance;
    }
    for (const child of structure.structures ?? []) visit(child);
  }
  visit(rest);
  return { rest, receipts };
}
const lines = createInterface({ input: createReadStream(inputPath), crlfDelay: Infinity });
for await (const line of lines) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  const { rest } = splitReceipts(row.drawDefinition ?? row);
  const result = rebuildDrawDefinition(rest);
  counts.draws++;
  if (result.status === 'unresolved') {
    counts.unresolved[result.reason] = (counts.unresolved[result.reason] ?? 0) + 1;
    continue;
  }
  counts.candidates++;
  const output = splitReceipts(result.drawDefinition);
  if (!isDeepStrictEqual(rest, output.rest)) counts.annotationOrSportingChanges++;
  if (!row.referenceDraw) continue;
  const reference = splitReceipts(row.referenceDraw).receipts;
  counts.referencedCandidates++;
  if (reference.size) counts.candidatesWithReferenceReceipts++;
  counts.referenceReceiptsOnCandidates += reference.size;
  if (isDeepStrictEqual(reference, output.receipts)) counts.exactReceiptMaps++;
  for (const [key, receipt] of reference) {
    if (!output.receipts.has(key)) counts.missingReceipts++;
    else if (!isDeepStrictEqual(receipt, output.receipts.get(key))) counts.wrongReceipts++;
  }
  for (const key of output.receipts.keys()) if (!reference.has(key)) counts.additionalReceipts++;
}
console.log(JSON.stringify(counts, null, 2));
if (counts.annotationOrSportingChanges || counts.exactReceiptMaps < counts.referencedCandidates) process.exitCode = 1;
