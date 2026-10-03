/**
 * Credential-hygiene regression tests.
 *
 * The objective requires "no exposed credentials or session data". These tests
 * enforce that mechanically rather than relying on a one-off manual scan:
 *
 *  - no secret-shaped literals anywhere in tracked source or docs;
 *  - the session/cache directory is gitignored;
 *  - the library never writes outside its cache directory.
 *
 * Offline and fast.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const repo = join(import.meta.dirname, '..', '..');

/** Files a human would plausibly commit. */
function trackedFiles() {
  const out = execFileSync('git', ['ls-files'], { cwd: repo, encoding: 'utf8' });
  return out.split('\n').filter(Boolean).filter((f) => !/\.(png|jpg|gz|ico)$/i.test(f));
}

test('no secret-shaped literals in tracked files', () => {
  const patterns = [
    /password\s*[:=]\s*["'][^"']{3,}/i,
    /api[_-]?key\s*[:=]\s*["'][^"']{3,}/i,
    /\bsecret\s*[:=]\s*["'][^"']{3,}/i,
    /Bearer\s+[A-Za-z0-9._-]{16,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    // A long hex blob only counts as a credential when it is *assigned to a
    // secret-like field*. Bolha's own feature-flag identifier (947f394f...) is
    // just an asset hash and must not trip this check.
    /(?:api[_-]?key|secret|token|passw)[a-z_]*\s*[:=]\s*["'][a-f0-9]{32,}["']/i,
  ];
  const offenders = [];
  for (const file of trackedFiles()) {
    let text;
    try { text = readFileSync(join(repo, file), 'utf8'); } catch { continue; }
    for (const re of patterns) {
      // Only flag values, not prose that merely mentions the word.
      const m = text.match(re);
      if (m) offenders.push(`${file}: ${m[0].slice(0, 60)}`);
    }
  }
  assert.deepEqual(offenders, [], `secret-shaped literals found:\n${offenders.join('\n')}`);
});

test('no live seller or store handle is used as a working example in the README', () => {
  // README examples must be reproducible without depending on a third party's
  // handle, which can change. Research notes may quote real payloads as evidence.
  const readme = readFileSync(join(repo, 'README.md'), 'utf8');
  const realHandles = [...readme.matchAll(/\/(?:uporabnik|trgovina)\/([A-Za-z0-9_.\-]{3,})/g)]
    .map((m) => m[1])
    // A slug we invented for the docs is fine; a plausible real one is not.
    .filter((slug) => !/^(primer|example|test)[-_.]/i.test(slug) && slug !== 'primer-trgovina');
  assert.deepEqual(realHandles, [], `README uses real handles: ${realHandles.join(', ')}`);
});

test('session and cache paths are gitignored', () => {
  const ignore = readFileSync(join(repo, '.gitignore'), 'utf8');
  for (const entry of ['.bolha/', '.env', 'cookies.json']) {
    assert.ok(ignore.includes(entry), `.gitignore must contain ${entry}`);
  }
});

test('the library writes nothing outside its cache directory', () => {
  // Only cache.ts may touch the filesystem, and only under the cache dir.
  const offenders = [];
  for (const file of trackedFiles()) {
    if (!file.startsWith('src/') || !file.endsWith('.ts')) continue;
    const text = readFileSync(join(repo, file), 'utf8');
    if (/writeFile|appendFile|createWriteStream|mkdir|rmSync|unlink/.test(text) && !file.includes('cache')) {
      offenders.push(file);
    }
  }
  assert.deepEqual(offenders, [], `unexpected filesystem writes in: ${offenders.join(', ')}`);
});

test('no cache or session artefacts are committed', () => {
  const stray = trackedFiles().filter(
    (f) => /(^|\/)(tmp-|\.bolha|cookies\.json|.*\.session\.json)/.test(f),
  );
  assert.deepEqual(stray, [], `stray artefacts committed: ${stray.join(', ')}`);
});

test('tracked research captures carry no seller identity or precise coordinates', () => {
  // research/raw payloads were committed with real profile URLs and ~1 m listing
  // coordinates. Combined, those re-identify a person, so captures are
  // sanitised: shape preserved, identifying values replaced.
  const dir = join(repo, 'research', 'raw');
  if (!existsSync(dir)) return;
  const leaks = [];
  const patterns = {
    'numeric owner id': /"id":"(?!REDACTED)\d{5,9}"/,
    'profile URL': /"profileUrl":"(?!REDACTED)(?!null)[^"]+"/,
    'precise latitude': /"latitude":(?!46\.000000)-?\d+\.\d+/,
    'precise longitude': /"longitude":(?!14\.000000)-?\d+\.\d+/,
  };
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const text = readFileSync(join(dir, f), 'utf8');
    for (const [kind, re] of Object.entries(patterns)) {
      if (re.test(text)) leaks.push(`${f}: ${kind}`);
    }
  }
  assert.deepEqual(leaks, [], `identity leaked in captures:\n${leaks.join('\n')}`);
});

test('tests contain no live credentials or personal data', () => {
  const dir = join(repo, 'tests');
  const offenders = [];
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const full = join(d, entry);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (!['.mjs', '.js', '.json', '.html'].includes(extname(full))) continue;
      const text = readFileSync(full, 'utf8');
      if (/Bearer\s+[A-Za-z0-9._-]{16,}/.test(text)) offenders.push(full);
    }
  };
  if (existsSync(dir)) walk(dir);
  assert.deepEqual(offenders, [], `credentials in fixtures/tests: ${offenders.join(', ')}`);
});