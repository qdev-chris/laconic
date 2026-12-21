'use strict';

// Tests for tools/count-claude.js with a stand-in client. No test calls the token-counting endpoint.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const cc = require('./count-claude.js');

const PAIRS = [
  { id: 'A', english: 'Never send email without approval.', laconic: 'never send email without approval' },
  { id: 'B', english: 'Use the search tool.', laconic: 'use search tool' },
];
const made = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'count-claude-'));
  made.push(d);
  return d;
};
test.after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

// The stand-in counts 1 token per word, plus 7 tokens of request framing, and 1 more per word on Opus.
function fakeClient() {
  const sent = [];
  return {
    sent,
    messages: {
      async countTokens(p) {
        sent.push(p);
        const words = String(p.messages[0].content).split(/\s+/).filter(Boolean).length;
        return { input_tokens: 7 + words * (p.model === 'claude-opus-5-5' ? 2 : 1) };
      },
    },
  };
}

function files() {
  const dir = tmp();
  const pairsFile = path.join(dir, 'pairs.json');
  fs.writeFileSync(pairsFile, JSON.stringify(PAIRS));
  return { dir, pairsFile, file: path.join(dir, 'counts-claude.json') };
}
const quiet = { print: () => {}, printErr: () => {} };

test('countText: takes away the framing of the request', async () => {
  const c = fakeClient();
  assert.strictEqual(await cc.countText(c, 'claude-haiku-5-5', 'use search tool'), 3);
  assert.strictEqual(await cc.countText(c, 'claude-opus-5-5', 'use search tool'), 5);
  // The baseline is counted once per model.
  const before = c.sent.length;
  await cc.countText(c, 'claude-haiku-5-5', 'a b');
  assert.strictEqual(c.sent.length - before, 1);
  assert.deepStrictEqual(Object.keys(c.sent[0]).sort(), ['messages', 'model']);
});

test('main: writes per-model counts with the pairs checksum', async () => {
  const f = files();
  const code = await cc.main([], { ...quiet, client: fakeClient(), file: f.file, pairsFile: f.pairsFile });
  assert.strictEqual(code, 0);
  const out = JSON.parse(fs.readFileSync(f.file, 'utf8'));
  assert.strictEqual(out.pairs_checksum, crypto.createHash('sha256').update(fs.readFileSync(f.pairsFile)).digest('hex'));
  assert.deepStrictEqual(out.models, cc.MODELS);
  assert.deepStrictEqual(out.pairs.B['claude-haiku-5-5'], { english: 4, laconic: 3 });
  assert.deepStrictEqual(out.pairs.A['claude-opus-5-5'], { english: 9, laconic: 9 });
  assert.strictEqual(out.method, cc.METHOD);
});

test('main: --check passes on the same counts and exits 1 on a difference', async () => {
  const f = files();
  const opts = { ...quiet, client: fakeClient(), file: f.file, pairsFile: f.pairsFile };
  await cc.main([], opts);
  assert.strictEqual(await cc.main(['--check'], opts), 0);
  const out = JSON.parse(fs.readFileSync(f.file, 'utf8'));
  out.pairs.B['claude-sonnet-5-5'].laconic += 1;
  fs.writeFileSync(f.file, JSON.stringify(out));
  const err = [];
  assert.strictEqual(await cc.main(['--check'], { ...opts, printErr: (m) => err.push(m) }), 1);
  assert.match(err.join('\n'), /B claude-sonnet-5-5: stored/);
  fs.rmSync(f.file);
  assert.strictEqual(await cc.main(['--check'], opts), 2);
});

test('main: without an API key it exits 2 and writes nothing', async () => {
  const f = files();
  const err = [];
  const code = await cc.main([], { print: () => {}, printErr: (m) => err.push(m), env: {}, file: f.file, pairsFile: f.pairsFile });
  assert.strictEqual(code, 2);
  assert.match(err.join('\n'), /ANTHROPIC_API_KEY is not set/);
  assert.strictEqual(fs.existsSync(f.file), false);
});

test('main: --models picks models, and bad arguments exit 2', async () => {
  const f = files();
  const opts = { ...quiet, client: fakeClient(), file: f.file, pairsFile: f.pairsFile };
  assert.strictEqual(await cc.main(['--models', 'claude-haiku-5-5'], opts), 0);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f.file, 'utf8')).models, ['claude-haiku-5-5']);
  assert.strictEqual(await cc.main(['--models', 'claude-fable-5-2'], opts), 2);
  assert.strictEqual(await cc.main(['--bogus'], opts), 2);
  assert.strictEqual(await cc.main(['--models'], opts), 2);
  const failing = { messages: { countTokens: async () => { throw Object.assign(new Error('unauthorized'), { status: 401 }); } } };
  assert.strictEqual(await cc.main([], { ...opts, client: failing }), 2);
});
