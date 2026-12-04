/**
 * Files for AI agents, written into the built site from the repository's single skills/ source:
 *
 *   /llms.txt                    the llms.txt index: the package, its skills, the key docs pages and the migration guide
 *   /llms-full.txt               the skills and the core API reference as one plain-markdown file
 *   /skills/<name>/SKILL.md      each skill, as it is in the repository and in the npm package
 *
 * Run by the `agent-files` plugin in docusaurus.config.js after every build (so `docpub` publishes them too), or by hand:
 * `node agent-files.cjs <outDir>`. Every docs page this writes a link to, and every docs link inside a skill, must exist
 * in the build: a missing page fails the build, as a broken link does.
 */
const { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join, posix } = require('node:path');
const { assembleGuide } = require('./migration-guide.cjs');

const REPO_ROOT = join(__dirname, '..');
const SKILLS = join(REPO_ROOT, 'skills');
const DOCS = join(__dirname, 'docs');
const GITHUB = 'https://github.com/CourtHive/competition-factory';
const NPM = 'https://www.npmjs.com/package/competition-factory';

// The key pages llms.txt lists, by docs path (the URL below /docs/), in reading order.
const KEY_DOCS = [
  [
    '',
    'Introduction',
    'What the factory is: engines, governors, draw types, scheduling, scoring, publishing, policies',
  ],
  ['installation', 'Installation', 'Installing competition-factory and importing engines, governors and tools'],
  ['engines/mutation-engines', 'Mutation engines', 'State, mutations, rollback, executionQueue and subscriptions'],
  [
    'engines/engine-methods',
    'Engine methods',
    'Engine-level methods: setState, executionQueue, importMethods, devContext',
  ],
  [
    'governors/governors-overview',
    'Governors',
    'The governors that group every engine method, with links to each reference',
  ],
  ['concepts/draws-overview', 'Draws overview', 'Draw definitions, structures, links and draw types'],
  [
    'policies/positionActions',
    'Position actions',
    'What may be done at a draw position, and how to act on an offered action',
  ],
  ['policies/matchUpActions', 'MatchUp actions', 'What may be done to a matchUp: scoring, line-ups, scheduling'],
  ['concepts/outcome-pipeline', 'Outcome pipeline', 'What one setMatchUpStatus call sets in motion'],
  ['concepts/exit-propagation', 'Exit propagation', 'Walkovers and defaults across linked structures'],
  ['codes/matchup-format', 'matchUpFormat codes', 'The scoring format grammar, with a cross-sport reference'],
  ['concepts/scheduling-overview', 'Scheduling overview', 'Automated and pro scheduling, profiles and conflicts'],
  ['concepts/scheduling-conflicts', 'Conflict reporting', 'Schedule conflicts from getParticipants scheduleAnalysis'],
  ['concepts/policies', 'Policies', 'Configuring behaviour with JSON policy definitions'],
  ['testing/mocks-engine-overview', 'mocksEngine', 'Generating tournament records for tests and demos'],
  ['engines/hosting-on-a-server', 'Hosting on a server', 'Running the engines behind an API'],
];
const MIGRATION_DOCS = [
  [
    'migration-8.0.0',
    'Migration to 8.0.0',
    'Every change to make when upgrading from 7.x, by governor and by behaviour',
  ],
  [
    'implementation/engine-api-transition-8',
    'Engine API transition at 8.0.0',
    'Each removed engine method and its replacement',
  ],
];
// The core API reference concatenated into llms-full.txt after the skills: the engines, then every governor page.
const governorPages = () =>
  readdirSync(join(DOCS, 'governors'))
    .filter((name) => /\.md$/.test(name) && name !== 'governors-overview.md')
    .sort()
    .map((name) => `governors/${name.replace(/\.md$/, '')}`);
const coreReference = () => [
  'engines/engine-methods',
  'engines/mutation-engines',
  'governors/governors-overview',
  ...governorPages(),
];

function readSkills() {
  return readdirSync(SKILLS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(SKILLS, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      const markdown = readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8');
      const frontmatter = markdown.match(/^---\n([\s\S]*?)\n---\n/);
      const description = frontmatter?.[1].match(/^description:\s*(.*)$/m)?.[1].trim();
      if (!frontmatter || !description) throw new Error(`agent-files: skills/${name}/SKILL.md has no description`);
      return { name, description, markdown, body: markdown.slice(frontmatter[0].length).trim() };
    });
}

// A docs path's source file: docs/<path>.md or .mdx, or docs/<path>/index.md(x); '' is the introduction (slug /).
function sourceOf(docPath) {
  if (docPath === '') return join(DOCS, 'introduction.mdx');
  for (const candidate of [`${docPath}.md`, `${docPath}.mdx`, `${docPath}/index.md`, `${docPath}/index.mdx`]) {
    if (existsSync(join(DOCS, candidate))) return join(DOCS, candidate);
  }
  throw new Error(`agent-files: no docs source for /docs/${docPath}`);
}

// Markdown a reader can follow outside the site: no frontmatter, no MDX imports or comments, and every relative or
// root-relative docs link made absolute.
function plainMarkdown(text, docPath, docsUrl) {
  const pageDir = posix.dirname(`/${docPath}`);
  let inFence = false;
  return text
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .split('\n')
    .filter((line) => {
      if (/^\s*```/.test(line)) inFence = !inFence;
      return inFence || !/^import .* from ['"].*['"];?\s*$/.test(line);
    })
    .join('\n')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\]\((?!https?:|mailto:|#)([^)\s]+)\)/g, (_link, target) => {
      const [path, hash] = target.split('#');
      if (!path) return `](${target})`;
      const resolved = path.startsWith('/docs/')
        ? path.slice('/docs'.length)
        : path.startsWith('/')
          ? undefined
          : posix.normalize(posix.join(pageDir, path));
      if (resolved === undefined) return `](${target})`;
      const clean = resolved
        .replace(/\.mdx?$/, '')
        .replace(/\/index$/, '')
        .replace(/\/$/, '');
      return `](${docsUrl}${clean}${hash ? `#${hash}` : ''})`;
    })
    .trim();
}

// A built page for a docs path: Docusaurus writes docs/<path>/index.html (or docs/<path>.html).
function builtPage(outDir, docPath) {
  const base = join(outDir, 'docs', docPath);
  return existsSync(join(base, 'index.html')) || existsSync(`${base}.html`);
}

function writeAgentFiles({ outDir, siteUrl }) {
  const site = siteUrl.replace(/\/$/, '');
  const docsUrl = `${site}/docs/`;
  const skills = readSkills();
  const missing = [];
  const checkDoc = (docPath, where) => {
    if (!builtPage(outDir, docPath)) missing.push(`${where}: /docs/${docPath}`);
  };

  // /skills/<name>/SKILL.md, byte for byte
  for (const skill of skills) {
    const file = join(outDir, 'skills', skill.name, 'SKILL.md');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, skill.markdown);
    for (const [, path] of skill.markdown.matchAll(
      /https:\/\/courthive\.github\.io\/competition-factory\/docs\/([^)\s#]*)/g,
    )) {
      checkDoc(path.replace(/\/$/, ''), `skills/${skill.name}/SKILL.md`);
    }
  }

  const docLink = ([path, title, note]) => {
    checkDoc(path, 'llms.txt');
    return `- [${title}](${docsUrl}${path}): ${note}`;
  };
  const llms = [
    '# competition-factory',
    '',
    '> An open-source TypeScript engine for creating and running competitions across sports: draws of every common ' +
      'type and linked structures, entries and seeding, scheduling and conflict checks, scoring with walkovers and ' +
      'defaults, team competitions, publishing, rankings and ratings. Records are plain JSON in the CODES data model; ' +
      'operations are engine methods that take ids, return `{ success }` or a refusal as `{ error }` rather than throwing.',
    '',
    `Install with \`npm install competition-factory\` (${NPM}); the source is ${GITHUB}. The skills below are ` +
      'task-shaped instructions with runnable TypeScript examples, checked against the package in CI; they also ship ' +
      'in the package at `node_modules/competition-factory/skills/<name>/SKILL.md`.',
    '',
    '## Agent skills',
    '',
    ...skills.map((skill) => `- [${skill.name}](${site}/skills/${skill.name}/SKILL.md): ${skill.description}`),
    '',
    '## Documentation',
    '',
    ...KEY_DOCS.map(docLink),
    '',
    '## Migration from 7.x',
    '',
    ...MIGRATION_DOCS.map(docLink),
    `- [Migration guide sources](${GITHUB}/tree/dev/documentation/docs/_migration-8): the guide's fragments, one file per area`,
    '',
    '## Worked examples',
    '',
    '- [TMX](https://github.com/CourtHive/TMX): an open-source tournament management client built on the factory. ' +
      'It sends each user action as one `executionQueue` batch of `{ method, params }`, run locally and on the server; ' +
      'see `src/services/mutation/mutationRequest.ts`',
    '- [competition-factory-server](https://github.com/CourtHive/competition-factory-server): the server side of ' +
      'that pair. It receives method batches, runs them against the stored tournament record with the factory engine, ' +
      'saves only a fully successful batch and broadcasts it to other clients; see ' +
      '`src/modules/factory/functions/private/executionQueue.ts`',
    '',
    '## Optional',
    '',
    `- [llms-full.txt](${site}/llms-full.txt): the skills and the core API reference (engines and every governor) in one file`,
    `- [GitHub repository](${GITHUB}): source, issues and the skills/ folder`,
    `- [npm package](${NPM})`,
    '',
  ].join('\n');

  const full = [
    '# competition-factory',
    '',
    `> The agent skills and the core API reference of competition-factory, concatenated from ${site}/. ` +
      `Each section names its source. The index is ${site}/llms.txt.`,
    '',
    ...skills.flatMap((skill) => [
      `<!-- source: ${site}/skills/${skill.name}/SKILL.md -->`,
      '',
      `# Skill: ${skill.name}`,
      '',
      `> ${skill.description}`,
      '',
      // a link to a sibling skill, relative in the repository, is absolute here
      skill.body.replace(/^# .*\n+/, '').replace(/\]\(\.\.\/([\w-]+)\/SKILL\.md\)/g, `](${site}/skills/$1/SKILL.md)`),
      '',
    ]),
    ...[...coreReference(), 'migration-8.0.0'].flatMap((docPath) => {
      checkDoc(docPath, 'llms-full.txt');
      const source = docPath === 'migration-8.0.0' ? assembleGuide() : readFileSync(sourceOf(docPath), 'utf8');
      const title = source.match(/^---\n[\s\S]*?^title:\s*(.*)$/m)?.[1]?.trim() ?? docPath;
      const body = plainMarkdown(source, docPath, docsUrl).replace(
        /^<!-- (?:part|include|MIGRATION_BY_GOVERNOR)[^>]*-->\n?/gm,
        '',
      );
      return [`<!-- source: ${docsUrl}${docPath} -->`, '', /^# /m.test(body) ? '' : `# ${title}`, '', body, ''];
    }),
  ].join('\n');

  // every docs link in llms-full.txt, the rewritten relative ones among them, is a page the build has
  for (const [, path] of full.matchAll(/\]\(https:\/\/courthive\.github\.io\/competition-factory\/docs\/([^)\s#]*)/g)) {
    checkDoc(path.replace(/\/$/, ''), 'llms-full.txt');
  }
  if (missing.length) {
    throw new Error(`agent-files: links to docs pages the build does not have:\n  ${missing.join('\n  ')}`);
  }
  writeFileSync(join(outDir, 'llms.txt'), llms);
  writeFileSync(join(outDir, 'llms-full.txt'), full.replace(/\n{3,}/g, '\n\n'));
  return { skills: skills.map((skill) => skill.name), llmsBytes: llms.length, fullBytes: full.length };
}

module.exports = { writeAgentFiles, plainMarkdown };

if (require.main === module) {
  const outDir = process.argv[2] ?? join(__dirname, 'build');
  const { url, baseUrl } = require('./docusaurus.config.js');
  const written = writeAgentFiles({ outDir, siteUrl: `${url}${baseUrl}` });
  console.log(`agent-files: ${written.skills.length} skills, llms.txt and llms-full.txt written to ${outDir}`);
}
