'use strict';
// Tests for the command-line entry and the package fields that `npx` and `npm install` use.
// Run with: node --test tools/cli.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { builtinModules } = require('module');
const { spawnSync } = require('child_process');
const { programName } = require('./cli.js');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(__dirname, 'cli.js');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const node = (file, args, input = '') => spawnSync(process.execPath, [file, ...args], { input, encoding: 'utf8' });
const cli = (args, input) => node(CLI, args, input);
const tmp = (name, text) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'laconic-cli-')), name);
  fs.writeFileSync(f, text);
  return f;
};

test('cli: help lists the commands and exits 0', () => {
  for (const args of [['help'], ['--help'], ['-h']]) {
    const r = cli(args);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /node tools\/cli\.js lint/);
    assert.match(r.stdout, /node tools\/cli\.js count/);
  }
});

test('cli: no command, an unknown command, or a bad help topic exits 2 with the usage', () => {
  assert.equal(cli([]).status, 2);
  const r = cli(['frob']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown command: frob/);
  assert.match(r.stderr, /usage:/);
  assert.equal(cli(['help', 'frob']).status, 2);
});

test('cli: version prints the package version', () => {
  for (const args of [['version'], ['--version'], ['-v']]) {
    const r = cli(args);
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), pkg.version);
  }
});

test('cli lint: output and exit codes match tools/lint.js', () => {
  const cases = [
    [[], 'must stop\n'],
    [[], 'before irreversible action: MUST stop & ask the human\n'],
    [['--strict'], 'report to the planner\n'],
    [['--json'], 'You MUST stop\n'],
  ];
  for (const [args, input] of cases) {
    const a = cli(['lint', ...args], input);
    const b = node(path.join(__dirname, 'lint.js'), args, input);
    assert.equal(a.status, b.status, `${args} ${input}`);
    assert.equal(a.stdout, b.stdout, `${args} ${input}`);
  }
  assert.equal(cli(['lint'], 'must stop\n').status, 0);
  assert.equal(cli(['lint'], 'You MUST stop\n').status, 1);
  assert.equal(cli(['lint', '--strict'], 'report to the planner\n').status, 1);
});

test('cli lint: reads files, and a bad flag or missing file exits 2', () => {
  const f = tmp('prompt.txt', 'task: summarize report\n');
  const r = cli(['lint', f]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /0 errors, 0 warnings in 1 input/);
  assert.equal(cli(['lint', '--nope']).status, 2);
  assert.equal(cli(['lint', path.join(os.tmpdir(), 'laconic-no-such-file.txt')]).status, 2);
  assert.match(cli(['lint', '--nope']).stderr, /usage: node tools\/cli\.js lint /);
  assert.match(cli(['help', 'lint']).stdout, /--pairs/);
});

test('cli count: counts a file and stdin on 3 tokenizers, as tools/count.js does', () => {
  const f = tmp('message.txt', 'status: 3 of 5 steps done\ndoing: evaluation, about 20 minutes left\n');
  const a = cli(['count', f]);
  const b = node(path.join(__dirname, 'count.js'), [f]);
  assert.equal(a.status, 0);
  assert.equal(a.stdout, b.stdout);
  assert.match(a.stdout, /^\| File \| o200k_base \| cl100k_base \| anthropic_legacy \|$/m);
  assert.match(a.stdout, new RegExp(`^\\| ${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\| \\d+ \\| \\d+ \\| \\d+ \\|$`, 'm'));
  const s = cli(['count', '-'], 'task: test\n');
  assert.equal(s.status, 0);
  assert.match(s.stdout, /^\| <stdin> \| \d+ \| \d+ \| \d+ \|$/m);
});

test('cli count: the fixture check passes, and bad input exits 2', () => {
  assert.equal(cli(['count', '--check']).status, 0);
  assert.equal(cli(['count', '--nope']).status, 2);
  assert.equal(cli(['count', '--check', '--words']).status, 2);
  assert.equal(cli(['count', '--check', 'file.txt']).status, 2);
  assert.equal(cli(['count', path.join(os.tmpdir(), 'laconic-no-such-file.txt')]).status, 2);
  assert.match(cli(['help', 'count']).stdout, /usage: node tools\/cli\.js count /);
});

test('programName: shows the installed command, or the script path under node', () => {
  assert.equal(programName('/usr/lib/node_modules/.bin/laconic-spec'), 'laconic-spec');
  assert.equal(programName('/home/x/.npm/_npx/abc/node_modules/.bin/laconic-spec'), 'laconic-spec');
  assert.equal(programName('/repo/tools/cli.js'), 'node tools/cli.js');
  assert.equal(programName(''), 'node tools/cli.js');
});

// What `npx github:qdev-chris/laconic-prompt-study` and `npm install laconic-spec` rely on.
const requires = (file) => [...fs.readFileSync(path.join(__dirname, file), 'utf8').matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
const packageOf = (id) => (id.startsWith('@') ? id.split('/').slice(0, 2).join('/') : id.split('/')[0]);
const builtin = (id) => id.startsWith('node:') || builtinModules.includes(id);

// The only bin is laconic-spec. The npm name `laconic` belongs to an unrelated package.
test('package: the laconic-spec bin points to tools/cli.js, which has a shebang and is executable', () => {
  assert.deepEqual(pkg.bin, { 'laconic-spec': 'tools/cli.js' });
  const text = fs.readFileSync(CLI, 'utf8');
  assert.ok(text.startsWith('#!/usr/bin/env node\n'));
  if (process.platform !== 'win32') assert.ok(fs.statSync(CLI).mode & 0o111, 'tools/cli.js is not executable');
});

test('package: the files allowlist holds every file the bin loads', () => {
  assert.equal(pkg.private, undefined);
  for (const f of ['tools/cli.js', 'tools/lint.js', 'tools/count.js', 'SPEC.md', 'README.md', 'LICENSE', 'NOTICE', 'cards/']) {
    assert.ok(pkg.files.includes(f), `${f} is not in "files"`);
  }
  for (const file of ['cli.js', 'lint.js', 'count.js']) {
    for (const id of requires(file).filter((r) => r.startsWith('.'))) {
      const rel = path.relative(ROOT, path.resolve(__dirname, id));
      assert.ok(rel === 'package.json' || pkg.files.includes(rel), `${file} loads ${rel}, which is not in "files"`);
    }
  }
});

test('package: nothing installs by default; count loads only optional peer dependencies', () => {
  assert.equal(pkg.dependencies, undefined, 'an install from npm or git should pull no package');
  for (const file of ['cli.js', 'lint.js']) {
    assert.deepEqual(requires(file).filter((r) => !r.startsWith('.') && !builtin(r)), [], `${file} loads a package`);
  }
  const used = requires('count.js').filter((r) => !r.startsWith('.') && !builtin(r)).map(packageOf);
  assert.ok(used.length > 0);
  for (const name of used) {
    assert.ok(pkg.peerDependencies[name], `count.js loads ${name}, which is not in "peerDependencies"`);
    assert.equal(pkg.peerDependenciesMeta[name].optional, true, `${name} should be an optional peer`);
    assert.equal(pkg.devDependencies[name], pkg.peerDependencies[name], `${name}: the clone and the peer pin differ`);
  }
  for (const name of ['@anthropic-ai/sdk', '@aws-sdk/client-bedrock-runtime']) {
    assert.ok(pkg.devDependencies[name], `${name} should stay a devDependency`);
    assert.equal(pkg.peerDependencies[name], undefined);
  }
});

test('cli count: without the tokenizer packages, exits 2 with an install hint', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laconic-cli-bare-'));
  fs.mkdirSync(path.join(dir, 'tools'));
  for (const f of ['cli.js', 'lint.js', 'count.js']) fs.copyFileSync(path.join(__dirname, f), path.join(dir, 'tools', f));
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(dir, 'package.json'));
  const file = tmp('a.txt', 'Read the file.\n');
  const r = node(path.join(dir, 'tools', 'cli.js'), ['count', file]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /npm install gpt-tokenizer@4\.1\.2 @anthropic-ai\/tokenizer@0\.0\.4/);
  assert.match(r.stderr, /npx -p laconic-spec -p gpt-tokenizer@4\.1\.2 -p @anthropic-ai\/tokenizer@0\.0\.4 laconic-spec count FILE/);
  assert.equal(node(path.join(dir, 'tools', 'cli.js'), ['count', '--help']).status, 0);
  assert.equal(node(path.join(dir, 'tools', 'cli.js'), ['lint', file]).status, 0);
});

test('package: no lifecycle script makes an install from git need devDependencies', () => {
  for (const name of ['prepare', 'prepack', 'postpack', 'preinstall', 'install', 'postinstall']) {
    assert.equal(pkg.scripts[name], undefined, `scripts.${name} would run when npx installs from git`);
  }
});
