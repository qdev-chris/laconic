#!/usr/bin/env node
'use strict';
// Builds the GitHub Pages site from site/ into a folder.
//
// Usage: node tools/site.js [out-dir]     (default: _site)
//
// The token counts, the E1 score, the playground examples and the task lists come from the repo's own
// files. Other numbers in site/*.html are typed by hand. A placeholder with no value stops the build.

const fs = require('fs');
const path = require('path');
const { review } = require('./site-review.js');

const ROOT = path.join(__dirname, '..');
const REPO = 'https://github.com/qdev-chris/laconic-prompt-study';
const BLOB = `${REPO}/blob/main`;
const SITE = 'https://qdev-chris.github.io/laconic-prompt-study/';
const E1 = 'evals/results/2026-12-21-135636Z-e1-claude-opus-5-5+claude-sonnet-5-5+claude-haiku-5-5.json';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const json = (f) => JSON.parse(read(f));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n) => n.toLocaleString('en-US');
const cut = (en, la) => ((1 - la / en) * 100).toFixed(1);

// GitHub's heading anchors: lowercase, punctuation out, spaces to hyphens.
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

function tasks(md) {
  return md.split(/^## (?=\d+\. )/m).slice(1).map((block) => {
    const heading = block.split('\n', 1)[0].trim();
    const field = (name) => {
      const m = block.match(new RegExp(`^- \\*\\*${name}:\\*\\* (.+)$`, 'm'));
      if (!m) throw new Error(`GOOD_FIRST_ISSUES.md: task "${heading}" has no "${name}"`);
      return m[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    };
    const why = field('Why it matters');
    const issue = field('Issue').replace('#', '');
    const size = field('Size');
    return {
      title: heading.replace(/^\d+\. /, ''), issue, size,
      // The first sentence is enough for a list. A full stop inside code does not end it.
      why: why.match(/^(?:`[^`]*`|[^`])*?[.](?=\s+[A-Z`\d]|$)/)[0],
      small: /^small/.test(size), nocode: /No code is needed/.test(size),
    };
  });
}

const upper = (s) => s[0].toUpperCase() + s.slice(1);
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

const SHIELD = (cls) => `<svg class="${cls}" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="98" fill="#c98a24"/><circle cx="100" cy="100" r="90" fill="#eab045"/><path d="M100 10a90 90 0 0 1 0 180z" fill="#d99c2f"/><path d="M100 26 166 168H137L100 84 63 168H34Z" fill="#7c0d20"/></svg>`;

// The playground offers only pairs whose Laconic side the README or the spec already prints.
// People who review the E2 tasks must not see the Laconic side of the others.
const SHOWN = ['P1', 'P2', 'S2', 'M1', 'M2', 'M3'];

const PAGES = [['index', 'index.html', 'Overview'], ['brain', 'brain-inspired.html', 'Brain-inspired AI'], ['contribute', 'contribute.html', 'Contribute']];

function values() {
  const pairs = json('fixtures/pairs.json');
  const counts = json('fixtures/counts.json').pairs;
  const claude = json('fixtures/counts-claude.json');
  const o200k = (id) => counts[id].o200k_base;
  const sum = (rows, k) => rows.reduce((n, r) => n + r[k], 0);
  const rows = pairs.map((p) => o200k(p.id));
  const total = { en: sum(rows, 'english'), la: sum(rows, 'laconic') };
  // Both Claude models gave the same count on every pair, so 1 of them stands for the row.
  const claudeRows = Object.values(claude.pairs).map((p) => p[claude.models[0]]);
  const e1 = Object.values(json(E1).summary);
  const e1Text = [...new Set(e1.map((m) => `${m.present} of ${m.total}`))];
  if (e1Text.length !== 1 || e1.some((m) => m.critical_failures)) throw new Error('site/index.html describes 1 E1 result for all models');
  const e2 = json('evals/e2/tasks.json').tasks;
  const m3 = pairs.find((p) => p.id === 'M3');
  const max = Math.max(...rows.map((r) => r.english));
  return {
    pairs: pairs.filter((p) => SHOWN.includes(p.id)).map((p) => ({ name: `${p.name} (${p.id})`, english: p.english, laconic: p.laconic, tokens: [o200k(p.id).english, o200k(p.id).laconic] })),
    text: {
      blob: BLOB, site: SITE, repo: REPO,
      o200k: cut(total.en, total.la),
      claude: cut(sum(claudeRows, 'english'), sum(claudeRows, 'laconic')),
      'total.en': num(total.en), 'total.la': num(total.la),
      'M3.en': o200k('M3').english, 'M3.la': o200k('M3').laconic, 'M3.text': esc(m3.laconic),
      e1: e1Text[0], e1atoms: e1[0].total / 5,
      shield: SHIELD('shield'), taskcount: e2.length,
      review: review(e2, pairs, json('fixtures/atoms.json').atomsByPair, json('evals/e2/profiles.json').profiles),
      bars: pairs.map((p) => {
        const c = o200k(p.id);
        return `<div class="bar"><span>${esc(p.name)}</span><div><i style="width:${(c.english / max * 100).toFixed(1)}%"></i><i style="width:${(c.laconic / max * 100).toFixed(1)}%"></i></div><b title="${c.english} to ${c.laconic} tokens">${Math.round((1 - c.laconic / c.english) * 100)}%</b></div>`;
      }).join('\n'),
      options: pairs.filter((p) => SHOWN.includes(p.id)).map((p, i) => `<option value="${i}"${p.id === 'M3' ? ' selected' : ''}>${esc(p.name)} (${p.id})</option>`).join(''),
      tasks: tasks(read('GOOD_FIRST_ISSUES.md')).map((t) => `<li data-t="${[t.small && 'small', t.nocode && 'nocode'].filter(Boolean).join(' ')}"><div><h3>${inline(t.title)}</h3><p>${inline(upper(t.why))}</p></div><div>${inline(upper(t.size).replace(/\.$/, ''))}</div><a href="${REPO}/issues/${t.issue}" aria-label="Open task: ${esc(t.title.replace(/`/g, ''))}">Open task</a></li>`).join('\n'),
    },
  };
}

function head(title, description, page) {
  const url = SITE + page;
  const data = { '@context': 'https://schema.org', '@type': 'SoftwareSourceCode', name: 'Laconic', description, url: SITE, codeRepository: REPO, license: 'https://www.apache.org/licenses/LICENSE-2.0', programmingLanguage: 'JavaScript', author: { '@type': 'Organization', name: 'Q Dev, Inc.' } };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Laconic"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}assets/social.png"><meta property="og:image:width" content="1280"><meta property="og:image:height" content="640"><meta property="og:image:alt" content="Laconic: English for AI agents, with the glue words removed"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#a3142c"><link rel="icon" href="assets/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="style.css">
${page ? '' : `<script type="application/ld+json">${JSON.stringify(data)}</script>`}</head><body><a class="skip" href="#main">Skip to content</a>`;
}

// Active work ended in December 2026. Every page says so, because some of them still ask for help.
const NOTICE = '<p class="notice">Active work on Laconic ended in December 2026. The site stays up as a record. <a href="index.html#ended">What we found and why we stopped</a></p>';

const nav = (here) => `<nav aria-label="Main"><a class="logo" href="index.html">${SHIELD('')}Laconic</a>${PAGES.map(([id, file, label]) => `<a href="${file}"${id === here ? ' aria-current="page"' : ''}>${label}</a>`).join('')}<a href="${BLOB}/SPEC.md">Spec</a><a href="${REPO}">GitHub</a></nav>${NOTICE}`;

const FOOTER = `<footer class="band red"><div class="in"><p>Laconic is an open draft (version ${json('package.json').version}) under the Apache-2.0 license, maintained by Q Dev, Inc.</p><a href="${REPO}">GitHub</a><a href="${BLOB}/SPEC.md">Spec</a><a href="${BLOB}/evals/README.md">Tests</a><a href="${BLOB}/docs/background.md">Background and sources</a><a href="${BLOB}/CODE_OF_CONDUCT.md">Code of conduct</a><a href="${BLOB}/SECURITY.md">Security</a></div></footer>`;

function render(source, text) {
  const simple = (s) => s.replace(/\{\{([\w.]+)\}\}/g, (all, k) => (k === 'footer' ? FOOTER : k in text ? String(text[k]) : all));
  const out = simple(source)
    .replace(/\{\{head\|([^|]*)\|([^|]*)\|([^}|]*)\}\}/, (_, t, d, p) => head(t, d, p))
    .replace(/\{\{nav\|(\w+)\}\}/, (_, id) => nav(id));
  const left = out.match(/\{\{[^}]*\}\}/);
  if (left) throw new Error(`no value for ${left[0]}`);
  return out;
}

// The linter is a Node script. In the browser it needs only lintText, so its Node imports become empty objects.
function browserLint() {
  const source = read('tools/lint.js').replace(/^#!.*\n/, '');
  return `// Built from tools/lint.js.\n{const module={exports:{}};const require=()=>({});(function(){${source}\n})();window.laconicLint=module.exports.lintText;}\n`;
}

// Copies 1 ES module and everything it imports.
function copyModule(from, base, to, seen = new Set()) {
  if (seen.has(from)) return;
  seen.add(from);
  const source = fs.readFileSync(from, 'utf8');
  const target = path.join(to, path.relative(base, from));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, source.replace(/^\/\/# sourceMappingURL=.*$/m, ''));
  for (const m of source.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) copyModule(path.resolve(path.dirname(from), m[1]), base, to, seen);
}

function build(out) {
  const { pairs, text } = values();
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(path.join(ROOT, 'site'))) {
    const from = path.join(ROOT, 'site', f);
    if (f.endsWith('.html')) fs.writeFileSync(path.join(out, f), render(fs.readFileSync(from, 'utf8'), text));
    else fs.cpSync(from, path.join(out, f), { recursive: true });
  }
  fs.writeFileSync(path.join(out, 'lint.js'), `${browserLint()}window.LACONIC_PAIRS=${JSON.stringify(pairs).replace(/</g, '\\u003c')};\n`);
  const pkg = path.join(ROOT, 'node_modules/gpt-tokenizer');
  const vendor = path.join(out, 'vendor/gpt-tokenizer');
  copyModule(path.join(pkg, 'esm/encoding/o200k_base.js'), path.join(pkg, 'esm'), vendor);
  fs.copyFileSync(path.join(pkg, 'LICENSE'), path.join(vendor, 'LICENSE'));
  fs.writeFileSync(path.join(out, 'assets/icon.svg'), SHIELD('').replace('<svg class=""', '<svg xmlns="http://www.w3.org/2000/svg"'));
  fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...PAGES, ['review', 'review.html']].map(([id, f]) => `<url><loc>${SITE}${id === 'index' ? '' : f}</loc></url>`).join('')}</urlset>\n`);
}

// The output folder is emptied first, so it may not hold the repo or, except for _site, lie inside it.
function safeOut(out, root = ROOT) {
  const inside = (dir, base) => { const r = path.relative(base, dir); return r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r); };
  return !inside(root, out) && (!inside(out, root) || out === path.join(root, '_site'));
}

module.exports = { build, safeOut, slug, tasks, render, BLOB };

if (require.main === module) {
  const out = path.resolve(process.argv[2] || path.join(ROOT, '_site'));
  if (!safeOut(out)) { console.error(`${out} holds the repo or is part of it`); process.exit(2); }
  build(out);
  console.log(`Built the site in ${out}`);
}
