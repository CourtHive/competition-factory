import { stripDrawRebuildEvidence } from './stripDrawRebuildEvidence.mjs';
// One draw per line, optionally paired with an independent current-writer reference.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const [inputPath, factoryPath] = args.filter((arg) => !arg.startsWith('--'));
const flags = args.filter((arg) => arg.startsWith('--'));
if (!inputPath || flags.some((flag) => !['--integrity', '--allow-unverified-score-format'].includes(flag)))
  throw new Error(
    'Usage: node assessDrawRebuild.mjs draws.jsonl [factory.cjs] [--integrity] [--allow-unverified-score-format]',
  );
const require = createRequire(import.meta.url);
const { drawsGovernor, rebuildDrawDefinition } = require(factoryPath ? resolve(factoryPath) : '../../dist/index.js');
const counts = {
  draws: 0,
  candidates: 0,
  normalized: 0,
  referenceCoordinateChecks: 0,
  referenceCoordinateMismatches: 0,
  unverifiedScoreFormats: 0,
  unresolved: {},
  referencedCandidates: 0,
  exactProvenanceMaps: 0,
  referenceEntries: 0,
  wrongEntries: 0,
  missingEntries: 0,
  additionalEntries: 0,
  annotationOrSportingChanges: 0,
  newIntegrityErrors: 0,
};

function provenance(draw) {
  const facts = new Map();
  function matchFacts(match) {
    for (const [key, entry] of Object.entries(match.sideExitProvenance ?? {}))
      facts.set(JSON.stringify(['match', match.matchUpId, key]), entry);
    match.tieMatchUps?.forEach(matchFacts);
  }
  function visit(structure) {
    for (const a of structure.positionAssignments ?? []) {
      for (const key of ['byeFromPropagation', 'declinedMatchUpId', 'declinedParticipantId'])
        if (a[key] !== undefined)
          facts.set(JSON.stringify(['position', structure.structureId, a.drawPosition, key]), a[key]);
    }
    structure.matchUps?.forEach(matchFacts);
    structure.structures?.forEach(visit);
  }
  visit(draw);
  return facts;
}

function knockoutCoordinates(draw) {
  return new Map(
    draw.structures.map((structure) => [
      structure.structureId,
      {
        matches: new Map(
          structure.matchUps.map((m) => [
            m.matchUpId,
            [m.roundPosition, m.winnerMatchUpId, m.loserMatchUpId, (m.drawPositions ?? []).filter(Number.isInteger)],
          ]),
        ),
        assignments: new Map(structure.positionAssignments.map((a) => [a.drawPosition, [a.participantId, !!a.bye]])),
      },
    ]),
  );
}

function integrityErrors(drawDefinition) {
  const result = drawsGovernor.getDrawInconsistencies({ drawDefinition });
  if (result.error) throw new Error(JSON.stringify(result.error));
  return new Set((result.inconsistencies ?? []).filter((i) => i.severity === 'error').map((i) => i.fingerprint));
}

// Coordinate inference can add a handful of geometry fields to structures. Compare everything else,
// including any coordinates the source actually supplied and every stored side annotation.
function annotationsPreserved(input, result) {
  const output = stripDrawRebuildEvidence(result.drawDefinition, { timestamps: false });
  if (result.normalizedStructureIds?.length)
    for (const normalized of output.structures) {
      const original = input.structures.find((s) => s.structureId === normalized.structureId);
      for (const key of ['stage', 'stageSequence', 'finishingPosition', 'positionAssignments']) {
        if (!Object.hasOwn(original, key)) delete normalized[key];
        else if (key === 'positionAssignments' && original[key].length === 0) normalized[key] = [];
      }
      const byId = new Map(original.matchUps.map((m) => [m.matchUpId, m]));
      for (const match of normalized.matchUps)
        for (const key of ['roundPosition', 'drawPositions', 'winnerMatchUpId', 'loserMatchUpId']) {
          if (!Object.hasOwn(byId.get(match.matchUpId), key)) delete match[key];
        }
    }
  return isDeepStrictEqual(input, output);
}
const lines = createInterface({ input: createReadStream(inputPath), crlfDelay: Infinity });
for await (const line of lines) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  const input = stripDrawRebuildEvidence(row.drawDefinition ?? row);
  const result = rebuildDrawDefinition(input, {
    allowUnverifiedScoreFormat: flags.includes('--allow-unverified-score-format'),
  });
  counts.draws++;
  if (result.status === 'unresolved') {
    counts.unresolved[result.reason] = (counts.unresolved[result.reason] ?? 0) + 1;
    continue;
  }
  counts.candidates++;
  if (result.normalizedStructureIds?.length) counts.normalized++;
  counts.unverifiedScoreFormats += result.directives.filter((d) => d.params.disableScoreValidation).length;
  if (!annotationsPreserved(input, result)) counts.annotationOrSportingChanges++;
  if (flags.includes('--integrity')) {
    const before = integrityErrors(input);
    for (const fingerprint of integrityErrors(result.drawDefinition))
      if (!before.has(fingerprint)) counts.newIntegrityErrors++;
  }
  if (!row.referenceDraw) continue;
  if (row.verifyCoordinates) {
    counts.referenceCoordinateChecks++;
    if (!isDeepStrictEqual(knockoutCoordinates(result.drawDefinition), knockoutCoordinates(row.referenceDraw)))
      counts.referenceCoordinateMismatches++;
  }
  const expected = provenance(row.referenceDraw);
  const actual = provenance(result.drawDefinition);
  counts.referencedCandidates++;
  counts.referenceEntries += expected.size;
  if (isDeepStrictEqual(expected, actual)) counts.exactProvenanceMaps++;
  for (const [key, value] of expected) {
    if (!actual.has(key)) counts.missingEntries++;
    else if (!isDeepStrictEqual(value, actual.get(key))) counts.wrongEntries++;
  }
  for (const key of actual.keys()) if (!expected.has(key)) counts.additionalEntries++;
}
console.log(JSON.stringify(counts, null, 2));
if (
  counts.referenceCoordinateMismatches ||
  counts.annotationOrSportingChanges ||
  counts.newIntegrityErrors ||
  counts.exactProvenanceMaps < counts.referencedCandidates
)
  process.exitCode = 1;
