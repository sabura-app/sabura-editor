import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBoardFile } from '../src/board-file.js';
import { SABURA_WEBMCP_TOOL_NAMES } from '../src/webmcp.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const catalog = JSON.parse(readFileSync(path.join(root, '.agents/plugins/marketplace.json')));
const entry = catalog.plugins.find(item => item.name === 'sabura');
const source = path.resolve(root, entry.source.path);
const original = path.join(root, 'sabura.html');
const read = file => readBoardFile(readFileSync(file, 'utf8'));

function install(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'sabura codex '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(source, path.join(dir, 'plugin'), { recursive: true });
  const skill = path.join(dir, 'plugin/skills/sabura');
  return { dir, skill, preview: path.join(skill, 'preview.mjs') };
}

function cli(skill, args, commands) {
  return spawnSync(process.execPath, [path.join(skill, 'scripts/sabura-board.mjs'), ...args], {
    input: JSON.stringify(commands), encoding: 'utf8', cwd: tmpdir()
  });
}

test('Codex catalog resolves a standalone desktop skill with complete instructions and assets', t => {
  const { dir, skill } = install(t);
  const pkg = path.join(dir, 'plugin');
  const manifest = JSON.parse(readFileSync(path.join(pkg, 'plugin.json')));
  assert.equal(manifest.name, entry.name);
  const ext = manifest.extensions['com.openai'];
  assert.equal(ext.requires_local_executor, true);
  assert.ok(existsSync(path.join(pkg, ext.interface.logo)));
  assert.deepEqual(readFileSync(path.join(skill, 'sabura.html')), readFileSync(original));
  const instructions = readFileSync(path.join(skill, 'SKILL.md'), 'utf8');
  assert.match(instructions, /^---\nname: sabura\n/);
  const guide = readFileSync(path.join(skill, 'references/agent-api.md'), 'utf8');
  for (const name of SABURA_WEBMCP_TOOL_NAMES) assert.ok(guide.includes(name), name);
  for (const [base, text] of [[skill, instructions], [path.join(skill, 'references'), guide]]) {
    for (const [, ref] of text.matchAll(/\]\(([^)]+\.md)\)/g)) {
      assert.ok(existsSync(path.join(base, ref)), ref);
    }
  }
  assert.equal(cli(skill, ['schema']).status, 0);
});

test('the installed skill example builds a board with attached connector endpoints', t => {
  const { dir, skill } = install(t);
  const instructions = readFileSync(path.join(skill, 'SKILL.md'), 'utf8');
  const example = instructions.match(/```json\n([\s\S]*?)\n```/);
  assert.ok(example, 'expected a board command example');
  const file = path.join(dir, 'example.html');
  const result = cli(skill, ['new', '--no-clobber', '--title', 'Checkout', '--commands', '-', '--out', file],
    JSON.parse(example[1]));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).warningsTotal, 0);
  const { objects } = read(file);
  const connector = Object.values(objects).find(object => object.type === 'connector');
  assert.ok(objects[connector.from.id]);
  assert.ok(objects[connector.to.id]);
  assert.notEqual(connector.from.id, connector.to.id);
});

test('both plugins can revise the other’s boards without touching earlier copies', t => {
  const { dir, skill } = install(t);
  const claude = path.join(root, 'plugin/skills/sabura');
  const shape = { type: 'create_object', object: {
    id: 'api', type: 'rectangle', x: 0, y: 0, width: 180, height: 80, text: 'API'
  } };
  for (const [from, to, name] of [[skill, claude, 'codex'], [claude, skill, 'claude']]) {
    const input = path.join(dir, name + '.html');
    const output = path.join(dir, name + '-revised.html');
    const made = cli(from, ['new', '--title', name, '--commands', '-', '--out', input], [shape]);
    assert.equal(made.status, 0, made.stderr);
    const bytes = readFileSync(input);
    const move = [{ type: 'move_objects', ids: ['api'], dx: 120, dy: 80 }];
    const edit = ['edit', input, '--commands', '-', '--no-clobber', '--out'];
    const collision = cli(skill, [...edit, input], move);
    assert.equal(collision.status, 1);
    assert.match(JSON.parse(collision.stderr).errors[0], /EEXIST/);
    assert.equal(cli(skill, [...edit, output], [{ type: 'unknown' }]).status, 1);
    assert.ok(!existsSync(output));
    const result = cli(to, [...edit, output], move);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(read(output).objects.api.y, 80);
    assert.equal(read(output)['ext:sabura:revision'].parentId, JSON.parse(made.stdout).revisionId);
    assert.deepEqual(readFileSync(input), bytes);
  }
});

test('missing runtime and invalid preview inputs fail before producing output', t => {
  const { dir, skill, preview } = install(t);
  const bad = path.join(dir, 'bad.html');
  writeFileSync(bad, '<html></html>');
  const rejected = spawnSync(process.execPath, [preview, bad], { encoding: 'utf8', timeout: 5000 });
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /Not a valid Sabura board/);
  assert.equal(rejected.stdout, '');
  rmSync(path.join(skill, 'sabura.html'));
  const output = path.join(dir, 'output.html');
  const result = cli(skill, ['new', '--title', 'test', '--commands', '-', '--out', output], []);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No Sabura editor/);
  assert.ok(!existsSync(output));
});

async function start(t, preview, file) {
  const child = spawn(process.execPath, [preview, file]);
  t.after(() => { if (child.exitCode === null) child.kill(); });
  let error = '';
  child.stderr.setEncoding('utf8').on('data', data => { error += data; });
  const [line] = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'close').then(() => { throw new Error(error || 'Preview exited before listening'); })
  ]);
  const url = new URL(line.toString().trim());
  assert.equal(url.hostname, '127.0.0.1');
  return { child, url };
}

test('preview serves only its validated snapshot and stops on cancellation', { timeout: 15000 }, async t => {
  const { dir, preview } = install(t);
  const input = path.join(dir, 'board.html');
  const bytes = readFileSync(original, 'utf8') + '<script>untrustedShell()</script>';
  writeFileSync(input, bytes);
  const a = await start(t, preview, input);
  const b = await start(t, preview, original);
  assert.notEqual(a.url.pathname, b.url.pathname);
  const response = await fetch(a.url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const html = await response.text();
  assert.ok(!html.includes('untrustedShell()'));
  assert.deepEqual(readBoardFile(html), read(input));
  for (const route of ['/', '/board.html', '/other.html', b.url.pathname, a.url.pathname + '?x']) {
    assert.equal((await fetch(new URL(route, a.url))).status, 404);
  }
  assert.equal((await fetch(a.url, { method: 'POST' })).status, 405);
  const [wrongHost] = await once(get(a.url, { headers: { Host: 'unrelated.invalid' } }), 'response');
  wrongHost.resume();
  assert.equal(wrongHost.statusCode, 404);
  const done = once(a.child, 'close');
  a.child.kill('SIGTERM');
  assert.equal((await done)[0], 0);
  await assert.rejects(fetch(a.url), /fetch failed/);
  assert.equal((await fetch(b.url, { method: 'HEAD' })).status, 200);
  assert.equal(readFileSync(input, 'utf8'), bytes);
});
