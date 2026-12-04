#!/usr/bin/env node
/**
 * copySkills — copy the repository's agent skills (REPO_ROOT/skills/<name>/…) into the package as skills/, so the
 * published tarball carries them and an installed package has node_modules/competition-factory/skills/<name>/SKILL.md.
 *
 * The skills have one source of truth, the repository's skills/ folder; the package copy is generated (gitignored) and
 * replaced whole on every run, so a skill removed at the source is removed from the package too. It runs at the end of
 * every build (postbuild.mjs), because the release publishes with --ignore-scripts after building, and as `prepack`
 * for a local pack.
 */
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { PACKAGE_ROOT, REPO_ROOT } from './lib/repoRoot.mjs';
import { join } from 'node:path';

export function copySkills() {
  const source = join(REPO_ROOT, 'skills');
  const target = join(PACKAGE_ROOT, 'skills');
  if (source === target) throw new Error('copySkills: the package is the repository root; nothing to copy');
  if (!existsSync(source)) throw new Error(`copySkills: no skills folder at ${source}`);
  const names = readdirSync(source, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(source, entry.name, 'SKILL.md')))
    .map((entry) => entry.name);
  if (!names.length) throw new Error(`copySkills: no skills/<name>/SKILL.md under ${source}`);
  rmSync(target, { recursive: true, force: true });
  for (const name of names) cpSync(join(source, name), join(target, name), { recursive: true });
  return names;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const names = copySkills();
  console.log(`copySkills: ${names.length} skill(s) copied into the package: ${names.join(', ')}`);
}
