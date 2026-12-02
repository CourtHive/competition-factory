#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { REPO_ROOT } from './lib/repoRoot.mjs';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const target = new URL('documentation/docs/types/typedefs.mdx', pathToFileURL(`${REPO_ROOT}/`));
const sourcePath = 'src/types/tournamentTypes.ts';
const source = ts.createSourceFile(
  sourcePath,
  readFileSync(new URL(sourcePath, root), 'utf8'),
  ts.ScriptTarget.Latest,
  true,
);
const declarations = source.statements.filter(
  (node) =>
    (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&
    node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
);
const groups = [
  ['Common', ['Extension', 'TimeItem']],
  ['Generic', ['Address', 'Category', 'Entry', 'OnlineResource']],
  ['tournament', ['Tournament', 'Organisation', 'RegistrationProfile']],
  ['participant', ['Participant', 'Contact', 'Penalty', 'Person', 'BiographicalInformation']],
  ['event', ['Event']],
  [
    'drawDefinition',
    [
      'DrawDefinition',
      'Structure',
      'StructureBase',
      'ItemStructure',
      'ContainerStructure',
      'PositionAssignment',
      'SeedAssignment',
      'DrawLink',
      'DrawLinkBase',
      'RoundDrawLink',
      'PositionDrawLink',
      'PendingQualifyingDrawLink',
      'DrawLinkSource',
      'DrawLinkTarget',
      'Interleave',
    ],
  ],
  [
    'matchUp',
    [
      'MatchUp',
      'MatchUpSchedule',
      'SideExitProvenance',
      'SideExitProvenanceEntry',
      'MatchUpStatusCodeRecord',
      'MatchUpFinishingPositionRange',
      'Score',
      'Set',
      'Game',
      'Point',
      'Side',
      'Team',
      'TeamCompetitor',
      'CollectionAssignment',
    ],
  ],
  ['tieFormat', ['TieFormat', 'CollectionDefinition', 'CollectionGroup', 'CollectionValueProfile', 'WinCriteria']],
  ['venue', ['Venue', 'Court', 'Availability', 'Booking']],
];
const byName = new Map(declarations.map((node) => [node.name.text, node]));
const used = new Set();
let content = `---\ntitle: Type Definitions\n---\n\n## Overview\n\nThis reference is generated from the factory's canonical TypeScript tournament model, including\noptional markers, arrays, unions and comments. Import the published types instead of copying these\ndeclarations into your application. Referenced enum names are described in [Enums](../enums.mdx).\nReferenced types imported from other modules retain their source names. TypeScript declarations and\nruntime JSON-schema validation are separate contracts: schema acceptance alone does not describe every\noperational field (including exit provenance).\n\n:::info Structure and draw-link variants\nNarrow \`Structure\` by its \`structureType\` before reading variant fields. A \`CONTAINER\` holds child\nstructures. An \`ITEM\`, including a stored item with no tag, holds match-ups and position assignments.\nRound links name a source round. Position links name the round-robin finishing positions and may use\nthe \`POSITION\` or \`WINNER\` label. A pending qualifying link uses \`POSITION\`, source round zero,\na qualifying-place count and the \`DRAW\` target feed profile.\n:::\n\nMaintainers: run \`node scripts/generateModelDocs.mjs\` after model changes, and\n\`node scripts/generateModelDocs.mjs --check\` to verify this page has not drifted.\n`;
function render(names) {
  return names
    .map((name) => {
      const node = byName.get(name);
      if (!node) throw new Error(`Missing canonical declaration: ${name}`);
      used.add(name);
      return `\n#### ${name}\n\n\`\`\`ts\n${node.getFullText(source).trim()}\n\`\`\`\n`;
    })
    .join('');
}
for (const [title, names] of groups) content += `\n### ${title}\n` + render(names);
content += '\n### Supporting declarations\n' + render([...byName.keys()].filter((name) => !used.has(name)));
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== content)
    throw new Error('Model reference drift: run node scripts/generateModelDocs.mjs');
  console.log(`[docs-model] ${declarations.length} canonical declarations match ${fileURLToPath(target)}`);
} else {
  writeFileSync(target, content);
  console.log(`[docs-model] wrote ${declarations.length} declarations`);
}
