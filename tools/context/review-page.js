#!/usr/bin/env node
'use strict';

// Writes the page on which a person checks a sample of the stage 1 texts (evals/context/PLAN.md,
// step 2). The page saves its answers in the database of the artifact that hosts it. It also shows 1
// line of plain text to copy into the chat, which needs no saving.
//
//   node tools/context/review-page.js <file.html>

const fs = require('node:fs');
const { loadTexts, digestOf } = require('../eval-read.js');

// 4 made-up texts, 1 of each kind and of each length, and 2 real files: source code and the commit log.
const SAMPLE = ['T01', 'T17', 'T21', 'T25', 'R04', 'R10'];
const PER_TEXT = 5;
const KIND = { report: 'Report', log: 'Log', steps: 'Instructions', prose: 'Real prose', code: 'Real source code', data: 'Real data file', commits: 'Real commit log' };

// The statements of a text, 1 a line, so that the page can show only those about 1 name.
const linesOf = (t) => (t.genre === 'report' ? t.text.split(/\n|(?<=\.) /) : t.text.split('\n'));

// The 5 questions of the text at place i of the sample: 1 of each kind, and a second lookup for a real
// file. Of the 3 questions of a kind the one at place i is taken, counted round, so the sample covers
// every kind, and all 3 sorts of worked question.
function questionsOf(t, i) {
  const kinds = t.set === 'real' ? ['code', 'number', 'lookup', 'lookup', 'never'] : ['code', 'number', 'fact', 'never', 'worked'];
  return kinds.map((kind, k) => {
    const same = t.questions.filter((q) => q.kind === kind);
    return same[(i + (kinds.indexOf(kind) === k ? 0 : 1)) % same.length];
  }).sort((a, b) => a.id - b.id);
}

function pageData() {
  const all = loadTexts('full');
  return {
    digest: digestOf(all),
    texts: SAMPLE.map((id, i) => {
      const t = all.find((x) => x.id === id);
      return {
        id, name: `${KIND[t.genre]}, ${t.text.length.toLocaleString('en-US')} characters`,
        lines: linesOf(t),
        image: t.pages.small.map((p) => `data:image/png;base64,${p.png.toString('base64')}`),
        // find is what the lines that hold the answer have in common: mostly the name of a unit.
        questions: questionsOf(t, i).map((q) => ({ id: q.id, ask: q.ask, find: q.find || q.unit, answer: q.answer })),
      };
    }),
  };
}

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Reading test check</title>
<meta name="claude:search" content="A checking page for 6 texts of a reading test: 4 made-up texts and 2 real files. The reader compares about 30 questions and their expected answers with the text, marks right, wrong or not sure, and approves the set or not. A blue header with progress, the text on one side and 5 questions on the other, and a line to copy into the chat. Also a review sheet or answer key check.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Space+Grotesk:wght@600&display=swap">
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#0a0d18);--ink:light-dark(#0c1022,#eef1ff);--zone:light-dark(#eef2ff,#151b33);--line:light-dark(#c3cdf5,#36406b);--blue:light-dark(#1240e0,#8fa8ff);--on:light-dark(#fff,#0a0d18);--mark:light-dark(#ffe45c,#6b5600)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip}
h1,h2{font-family:"Space Grotesk",Inter,sans-serif;line-height:1.1;margin:0}
h1{font-size:clamp(32px,5vw,46px)}h2{font-size:24px}
header{background:#1240e0;color:#fff}
header>div,main{max-width:1240px;margin:auto;padding:24px max(4vw,16px)}
header p{max-width:66ch;margin:12px 0 0}
#saved{font-weight:600}
button{font:inherit;min-height:44px;padding:8px 14px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink);cursor:pointer}
button[aria-pressed=true]{background:var(--blue);border-color:var(--blue);color:var(--on);font-weight:600}
:focus-visible{outline:3px solid #ff9d00;outline-offset:2px}
nav,.row{display:flex;flex-wrap:wrap;gap:8px}
nav{margin-bottom:20px}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;align-items:start}
.pane{background:var(--zone);border-radius:8px;padding:16px;position:sticky;top:12px}
#text{font:14px/1.6 ui-monospace,Menlo,Consolas,monospace;overflow:auto;max-height:60vh;margin:12px 0 0;overflow-wrap:anywhere}
#text p{margin:0 0 4px;white-space:pre-wrap}mark{background:var(--mark);color:inherit}
#text img{display:block;max-width:none;background:#fff;margin-bottom:8px;image-rendering:pixelated}
ol{list-style:none;margin:0;padding:0}
li{padding:14px 0;border-top:1px solid var(--line)}li p{margin:0 0 8px;overflow-wrap:anywhere;font-variant-ligatures:none;font-feature-settings:"liga" 0,"clig" 0,"calt" 0}
.answer{font-weight:600}
textarea{width:100%;font:inherit;padding:10px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink)}
section.end{margin-top:32px;padding:20px;background:var(--zone);border-radius:8px}section.end p{max-width:66ch}
label{display:block;margin:12px 0 6px;font-weight:600}
#copy{margin-top:16px}#line{display:block;font:15px/1.5 ui-monospace,Menlo,Consolas,monospace;padding:12px;margin:8px 0;border:1px solid var(--line);border-radius:6px;background:var(--bg);overflow-wrap:anywhere;user-select:all}
@media(max-width:800px){.two{grid-template-columns:minmax(0,1fr)}.pane{position:static}#text{max-height:45vh}}
</style></head><body>
<header><div><h1>Is this test fair?</h1>
<p>These 6 texts will test whether Claude can read text from images. 4 are made up by a script and 2 are parts of real files with a few lines added. Each has 5 questions, so there are __TOTAL__ checks, which take about 10 minutes. For each question, press “Show the lines”, then say whether the expected answer is right. If the answer is “Not stated”, no line should give it.</p>
<p>You can decide at any time, at the end of the page. The page records how many questions you checked.</p>
<p id="saved" role="status">Loading your saved answers…</p></div></header>
<main><nav id="tabs" aria-label="Texts"></nav>
<div class="two"><div class="pane"><h2 id="name"></h2><div class="row" style="margin-top:12px"><button id="all">Whole text</button><button id="pic">Image Claude gets</button></div><p id="what" style="margin:12px 0 0" role="status"></p><div id="text" tabindex="0"></div></div>
<ol id="qs"></ol></div>
<section class="end"><h2>Your decision on the set</h2><p>The full test cannot start until this set is approved. Approve it if the questions are clear and the expected answers are right.</p>
<div class="row" id="decide"><button data-v="yes">Approve</button><button data-v="no">Do not approve</button></div>
<label for="note">What should change? (optional)</label><textarea id="note" rows="3"></textarea>
<div id="copy" hidden><p id="why" role="status"></p><code id="line"></code><div class="row"><button id="copyit">Copy</button><span id="copied" role="status" style="align-self:center"></span></div></div></section></main>
<script type="application/json" id="data">__DATA__</script>
<script>{
const D=JSON.parse(document.getElementById('data').textContent),$=i=>document.getElementById(i);
const S={answers:{},decision:null,note:'',digest:D.digest};let at=0,db=null,timer=0,busy=false,again=false,ready=false,early=false,failed='';
const el=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e};
const press=(b,on)=>b.setAttribute('aria-pressed',on);
const keys=D.texts.flatMap(t=>t.questions.map(q=>t.id+'-'+q.id)),total=keys.length;
const done=t=>t.questions.filter(q=>S.answers[t.id+'-'+q.id]).length;
// What was checked, counted over the questions of this page only.
const counts=()=>{const n=v=>keys.filter(k=>S.answers[k]===v).length;return{right:n('yes'),wrong:n('no'),unsure:n('unsure'),of:total}};
function say(s){const c=counts();$('saved').textContent=(c.right+c.wrong+c.unsure)+' of '+total+' questions checked. '+s;line()}
// The line that carries the decision without any saving. It is shown once there is a decision, and
// at once when saving does not work.
function line(){const c=counts();$('copy').hidden=!S.decision&&!failed;
$('line').textContent='CHECK '+D.digest.slice(0,16)+' '+(S.decision==='yes'?'approved':S.decision==='no'?'not approved':'undecided')+' right='+c.right+' wrong='+c.wrong+' unsure='+c.unsure+' of '+c.of;
$('why').textContent=(failed?failed+' ':'')+(S.decision?'Copy this line into the chat with Claude. It records your decision':'When you have decided, copy this line into the chat with Claude. It records your decision')+(S.note.trim()?', and please paste your note after it.':'.');$('copied').textContent=''}
async function save(){if(!db||!ready)return;if(busy){again=true;return}busy=true;say('Saving…');
try{await db.doc('checks/'+D.digest.slice(0,16)).set({...S,answers:{...S.answers},counts:counts(),at:new Date().toISOString()});failed='';say('Saved.')}catch(e){failed='Your answers could not be saved.';say('Not saved: '+(e.message||e)+'. Your next answer tries again.')}
busy=false;if(again){again=false;save()}}
// early: something was entered before the saved record arrived, so it is saved once the record is merged.
const later=()=>{if(!ready)early=true;clearTimeout(timer);timer=setTimeout(save,500)};
function lines(find){const t=D.texts[at],b=$('text'),mine=find?t.lines.filter(l=>l.includes(find)):t.lines;b.textContent='';
for(const l of mine){const p=el('p');if(find){l.split(find).forEach((x,i)=>{if(i)p.append(el('mark',{textContent:find}));p.append(x)})}else p.textContent=l;b.append(p)}
$('what').textContent=find?'The '+mine.length+' line'+(mine.length===1?'':'s')+' that hold “'+find+'”:':'';b.scrollTop=0;press($('all'),!find);press($('pic'),false)}
function tabs(){$('tabs').replaceChildren(...D.texts.map((t,i)=>{const b=el('button',{textContent:'Text '+(i+1)+(done(t)===t.questions.length?', done':''),onclick(){at=i;show()}});press(b,i===at);return b}))}
function show(){const t=D.texts[at];$('name').textContent=t.name;tabs();lines();
$('qs').replaceChildren(...t.questions.map((q,n)=>{const k=t.id+'-'+q.id,row=el('div',{className:'row'});
row.append(el('button',{textContent:'Show the lines',onclick(){lines(q.find);if(innerWidth<=800)$('name').scrollIntoView()}}));
for(const [v,w] of [['yes','Right'],['no','Wrong'],['unsure','Not sure']]){const b=el('button',{textContent:w,onclick(){S.answers[k]=v;for(const x of row.querySelectorAll('[data-v]'))press(x,x===b);tabs();say('');later()}});b.dataset.v=v;press(b,S.answers[k]===v);row.append(b)}
return el('li',{},el('p',{textContent:(n+1)+'. '+q.ask}),el('p',{className:'answer',textContent:'Expected answer: '+(q.answer===null?'Not stated':q.answer)}),row)}))}
function decision(){for(const b of $('decide').children)press(b,S.decision===b.dataset.v);line()}
$('all').onclick=()=>lines();
$('pic').onclick=()=>{$('text').replaceChildren(...D.texts[at].image.map(s=>el('img',{src:s,alt:'The text as a dense image'})));$('what').textContent='The smaller of the 2 image sizes, at its real size:';press($('all'),false);press($('pic'),true)};
for(const b of $('decide').children)b.onclick=()=>{S.decision=b.dataset.v;decision();later()};
$('note').oninput=()=>{S.note=$('note').value;line();later()};
$('copyit').onclick=async()=>{const text=$('line').textContent;let ok=false;
try{await navigator.clipboard.writeText(text);ok=true}catch(e){try{const r=document.createRange();r.selectNodeContents($('line'));const s=getSelection();s.removeAllRanges();s.addRange(r);ok=document.execCommand('copy')}catch(e2){}}
$('copied').textContent=ok?'Copied.':'The line is selected. Copy it with your keyboard.'};
show();decision();
(async()=>{const fail=setTimeout(()=>{if(!ready){failed='Saving is not available yet.';say('Saving is not available yet. Answers given now are kept only while this page is open.')}},10000);
try{db=window.claude?await window.claude.use('db'):null}catch(e){db=null}
if(!db){clearTimeout(fail);failed='This view cannot save your answers.';say('Saving is not available in this view. After you decide, copy the line at the end of the page into the chat.');return}
try{const s=await db.doc('checks/'+D.digest.slice(0,16)).get();clearTimeout(fail);
if(s.exists){const old=s.data();S.answers={...old.answers,...S.answers};S.decision=S.decision||old.decision||null;S.note=S.note||old.note||''}
ready=true;failed='';$('note').value=S.note;show();decision();say(s.exists?'Your saved answers are loaded.':'Answers save as you go.');if(early)save()}
catch(e){clearTimeout(fail);failed='Your saved answers could not be loaded.';say('Saved answers could not be loaded: '+(e.message||e)+'. Reload the page before you go on, or copy the line at the end of the page into the chat.')}})();
}</script></body></html>
`;

function build() {
  const data = pageData();
  const total = data.texts.reduce((n, t) => n + t.questions.length, 0);
  return PAGE.replace('__TOTAL__', String(total)).replace('__DATA__', () => JSON.stringify(data).replace(/</g, '\\u003c'));
}

module.exports = { build, pageData, questionsOf, SAMPLE, PER_TEXT };
if (require.main === module) {
  if (!process.argv[2]) {
    console.error('usage: node tools/context/review-page.js <file.html>');
    process.exitCode = 2;
  } else fs.writeFileSync(process.argv[2], build());
}
