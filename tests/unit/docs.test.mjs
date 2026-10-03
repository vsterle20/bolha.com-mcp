/**
 * Documentation must not drift from the code.
 *
 * Every count in these documents is derived from source: MCP tools, CLI commands,
 * tests and recorded bugs. This test re-derives them and fails when a document
 * disagrees, so "the README says 8 tools" cannot survive a release that added
 * three more.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const repo = join(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(join(repo, p), 'utf8');

test('the README lists every MCP tool that is actually registered', () => {
  const readme = read('README.md');
  const registered = [...read('src/mcp/server.ts').matchAll(/registerTool\(\s*'([a-z_]+)'/g)].map((m) => m[1]);
  assert.ok(registered.length > 0, 'expected registered tools');
  const undocumented = registered.filter((name) => !readme.includes('`' + name + '`'));
  assert.deepEqual(undocumented, [], `MCP tools missing from README: ${undocumented.join(', ')}`);
});

test('the README lists every implemented CLI command', () => {
  const readme = read('README.md');
  const implemented = [...read('src/cli/index.ts').matchAll(/case '([a-z-]+)': \{/g)]
    .map((m) => m[1])
    .filter((c) => !/INVALID|LIMIT|NOT_FOUND|REMOVED|PARENT/.test(c));
  const missing = implemented.filter((cmd) => !new RegExp('^bolha ' + cmd + '\\b', 'm').test(readme));
  assert.deepEqual(missing, [], `CLI commands missing from the README: ${missing.join(', ')}`);
});

test('STATUS.md states the real unit test count', () => {
  const dir = join(repo, 'tests/unit');
  const count = readdirSync(dir)
    .filter((f) => f.endsWith('.test.mjs'))
    .reduce((n, f) => n + (readFileSync(join(dir, f), 'utf8').match(/^test\(/gm) ?? []).length, 0);
  const status = read('STATUS.md');
  const m = status.match(/\| Tests \| (\d+) unit/);
  assert.ok(m, 'STATUS.md must state a unit test count');

  assert.equal(Number(m[1]), count, `STATUS.md said ${m[1]}, actual ${count}`);
});

test('every Obsidian wikilink in the research vault resolves', () => {
  const dir = join(repo, 'research');
  const notes = readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''));
  const rootDocs = ['AGENTS', 'BUGS', 'STATUS', 'TODO', 'README', 'COMPLETION_REPORT', 'PREPARE', 'CONTRIBUTING', 'SECURITY'];
  const broken = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const text = readFileSync(join(dir, f), 'utf8');
    for (const m of text.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) {
      const target = m[1].trim().replace(/^\.\.\//, '');
      if (!notes.includes(target) && !rootDocs.includes(target)) broken.push(f + ' -> [[' + m[1] + ']]');
    }
  }
  assert.deepEqual(broken, [], 'unresolved wikilinks:\n' + broken.join('\n'));
});

test('AGENTS.md names the MCP SDK we actually depend on', () => {
  const pkg = JSON.parse(read('package.json'));
  const sdk = pkg.dependencies['@modelcontextprotocol/server'];
  assert.ok(sdk, 'package.json must depend on @modelcontextprotocol/server');
  const agents = read('AGENTS.md');
  assert.ok(
    agents.includes('@modelcontextprotocol/server@' + sdk),
    'AGENTS.md must name the SDK version actually installed',
  );
  assert.ok(
    !/\| MCP SDK \| `?@modelcontextprotocol\/sdk/.test(agents),
    'AGENTS.md still presents the legacy SDK as current',
  );
});

test('every recorded bug has a valid status, severity, and is counted in the report', () => {
  const bugsMd = read('BUGS.md');
  const blocks = bugsMd.split(/\n## /).filter((b) => /^BUG-/.test(b));
  assert.ok(blocks.length > 0, 'expected bug entries');

  const statusOf = (block) =>
    (block.match(/\|\s*Status\s*\|([^|]*)\|/)?.[1] ?? '').trim();
  const invalid = blocks
    .filter((b) => !/^\**(?:OPEN|FIXED|RESOLVED|WONT-FIX)\b/.test(statusOf(b)))
    .map((b) => b.split(' ')[0]);
  assert.deepEqual(invalid, [], 'every recorded bug must have a recognised status');

  const noSeverity = blocks.filter((b) => !/\| Severity \|/.test(b)).map((b) => b.split(' ')[0]);
  assert.deepEqual(noSeverity, [], 'every recorded bug needs a severity');

  const report = read('COMPLETION_REPORT.md');
  assert.ok(report.includes('(' + blocks.length + ')'), 'COMPLETION_REPORT must state the real bug count');
});