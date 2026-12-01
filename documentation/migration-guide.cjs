const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const guidePath = join(__dirname, 'docs', 'migration-8.0.0.md');
const fragmentDir = join(__dirname, 'docs', '_migration-8');
const tableEnd = '<!-- end generated governor table -->';
const tableBoundary = new RegExp(tableEnd + '(?:\\n{1,2})?');
const includes = /^<!-- include: ([\w-]+)\/([\w-]+) -->$/gm;

function mapParts(text, transform) {
  const [preamble, ...sections] = text.split(/^<!-- part: ([\w-]+) -->$/m);
  if (preamble.trim()) throw new Error('Migration fragments must begin with a part marker.');
  let output = preamble;
  for (let i = 0; i < sections.length; i += 2) {
    const name = sections[i];
    output += `<!-- part: ${name} -->` + transform(name, sections[i + 1]);
  }
  return output;
}

function assembleGuide(outline = readFileSync(guidePath, 'utf8'), addDependency = () => {}) {
  const areas = new Map();
  const result = outline.replace(includes, (_, area, name) => {
    if (!areas.has(area)) {
      const path = join(fragmentDir, area + '.md');
      addDependency(path);
      const parts = new Map();
      mapParts(readFileSync(path, 'utf8'), (key, body) => {
        if (parts.has(key)) throw new Error('Duplicate migration part: ' + area + '/' + key);
        parts.set(key, body.replace(tableBoundary, '').replace(/^\n+|\n+$/g, ''));
        return body;
      });
      areas.set(area, parts);
    }
    const parts = areas.get(area);
    if (!parts.has(name)) throw new Error('Missing or repeated migration part: ' + area + '/' + name);
    const body = parts.get(name);
    parts.delete(name);
    return body;
  });
  for (const file of readdirSync(fragmentDir).filter((name) => name.endsWith('.md'))) {
    if (!areas.has(file.slice(0, -3))) throw new Error('Unreferenced migration fragment: ' + file);
  }
  if (/^<!-- include:/m.test(result)) throw new Error('Malformed migration include.');
  for (const [area, parts] of areas) {
    if (parts.size) throw new Error('Unused migration parts in ' + area + ': ' + [...parts.keys()].join(', '));
  }
  return result;
}

// Webpack records each actual fragment as a dependency of the public page for watch and cached builds.
function migrationGuideLoader(outline) {
  this.addContextDependency(fragmentDir);
  return assembleGuide(outline, (path) => this.addDependency(path));
}

module.exports = Object.assign(migrationGuideLoader, { assembleGuide, fragmentDir, guidePath, mapParts, tableEnd });

if (require.main === module) {
  // Use the same CLI, root config and rule set as the other Markdown files.
  require('node:child_process').execFileSync('markdownlint-cli2', ['-'], {
    input: assembleGuide(),
    stdio: ['pipe', 'inherit', 'inherit'],
  });
}
