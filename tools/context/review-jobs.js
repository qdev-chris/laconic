#!/usr/bin/env node
'use strict';

// Writes the page on which a person checks 3 of the 20 jobs of stage 2 (evals/context/PLAN.md, step 6).
// The page saves its answers in the database of the artifact that hosts it. It also shows 1 line of
// plain text to copy into the chat, which needs no saving. The page makes no outside request.
//
//   node tools/context/review-jobs.js <file.html>

const fs = require('node:fs');

// Together these cover the asked rule in each of episodes 1 to 3, 3 different steps, 3 different answers
// to the question over 2 episodes, and 3 orders of the questions.
const SAMPLE = ['J03', 'J10', 'J14'];

// What to look for in the lines, for each kind of question. The statements that the lines are complete
// are checked against the jobs in tools/context-review-jobs.test.js.
const HELP = {
  most: 'Each episode has 1 line about what held it up, and all 12 are here. Count the lines for each problem. The answer is the one with the most.',
  open: 'These are all 6 lines of the job that speak of work on hold. The other 8 pieces of work are finished in their own episode. Follow each piece of work to its last line. The answer is the 2 that end on hold.',
  rule: 'Only the line with the same event and the same team counts.',
  pair: 'The first line names the unit that took over. In the second, the lead says who depends on that unit. No other line of the job says who depends on it.',
  code: 'The line gives the value of this unit.',
  number: 'The line gives the value of this unit.',
};

// The jobs of the sample, cut down to what the page shows. jobs is the full set, and digest is its digest.
function pageData(jobs, digest) {
  return {
    digest,
    jobs: SAMPLE.map((id) => {
      const job = jobs.find((x) => x.id === id);
      if (!job) throw new Error(`the set has no job ${id}`);
      return {
        id,
        episodes: job.episodes.map((e) => ({ n: e.n, topic: e.topic, text: e.text })),
        questions: job.questions.map((q) => {
          if (!Object.hasOwn(HELP, q.key)) throw new Error(`${id}: the page has no help for a question of kind ${q.key}`);
          return { id: q.id, ask: q.ask, answer: [].concat(q.answer).join(', '), help: HELP[q.key], proof: q.proof.map((p) => ({ episode: p.episode, line: p.line })) };
        }),
      };
    }),
  };
}

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Job answers check</title>
<meta name="claude:search" content="A checking page for 3 long made-up jobs of a memory test. The reader compares 18 questions and their expected answers with the lines that prove them, marks right, wrong or not sure, and approves the set or not. A blue header with progress, the episodes of a job on one side and 6 questions on the other, and a line to copy into the chat. Also a review sheet or answer key check.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#0a0d18);--ink:light-dark(#0c1022,#eef1ff);--zone:light-dark(#eef2ff,#151b33);--line:light-dark(#c3cdf5,#36406b);--blue:light-dark(#1240e0,#8fa8ff);--on:light-dark(#fff,#0a0d18);--mark:light-dark(#ffe45c,#6b5600)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif;overflow-x:clip}
h1,h2{line-height:1.1;margin:0}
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
.pane p{margin:12px 0 0}#eps{margin-top:12px}#eps button{min-width:44px;padding:8px}
#text{position:relative;font:14px/1.6 ui-monospace,Menlo,Consolas,monospace;overflow:auto;max-height:55vh;margin:12px 0 0;overflow-wrap:anywhere}
#text p{margin:0 0 8px;white-space:pre-wrap}mark{background:var(--mark);color:inherit}
#back{margin-top:12px;display:none}
#qs{list-style:none;margin:0;padding:0}
#qs>li{padding:14px 0;border-top:1px solid var(--line)}li p{margin:0 0 8px;overflow-wrap:anywhere;font-variant-ligatures:none;font-feature-settings:"liga" 0,"clig" 0,"calt" 0}
.answer{font-weight:600}
.proof{margin-top:12px}.proof button{display:block;width:100%;text-align:left;margin-bottom:6px;overflow-wrap:anywhere}
.proof b{display:block;font-size:14px}
textarea{width:100%;font:inherit;padding:10px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink)}
section.end{margin-top:32px;padding:20px;background:var(--zone);border-radius:8px}section.end p{max-width:66ch}
label{display:block;margin:12px 0 6px;font-weight:600}
#copy{margin-top:16px}#line{display:block;font:15px/1.5 ui-monospace,Menlo,Consolas,monospace;padding:12px;margin:8px 0;border:1px solid var(--line);border-radius:6px;background:var(--bg);overflow-wrap:anywhere;user-select:all}
@media(max-width:800px){.two{grid-template-columns:minmax(0,1fr)}.pane{position:static}#back{display:block}}
</style></head><body>
<header><div><h1>Are the answers right?</h1>
<p>You are checking whether the expected answers are right. Read each question, press “Show the lines”, and see if the lines prove the answer. You need no code. You can decide at any time.</p>
<p>Each job is a made-up conversation between a lead, who gives the work, an agent, who does it, and a tool, which lists values. A unit is a part of a system with a made-up name, such as eager-ribbon.</p>
<p id="saved" role="status">Loading your saved answers…</p></div></header>
<main><nav id="tabs" aria-label="Jobs"></nav>
<div class="two"><div class="pane"><h2 id="name"></h2><div class="row" id="eps" role="group" aria-label="Episodes"></div><p id="what" role="status"></p><div id="text" tabindex="0" role="region" aria-label="Text of the episode" hidden></div><button id="back" hidden>Back to the question</button></div>
<ol id="qs"></ol></div>
<section class="end"><h2>Your decision on the set</h2><p>These are 3 of the 20 jobs of the test. The full test cannot start until the set is approved. Approve it if the questions are clear and the expected answers are right.</p>
<p id="marked"></p>
<div class="row" id="decide"><button data-v="yes">Approve</button><button data-v="no">Do not approve</button></div>
<label for="note">What should change? (optional)</label><textarea id="note" rows="3"></textarea>
<div id="copy" hidden><p id="why" role="status"></p><code id="line"></code><div class="row"><button id="copyit">Copy</button><span id="copied" role="status" style="align-self:center"></span></div></div></section></main>
<script type="application/json" id="data">__DATA__</script>
<script>{
const D=JSON.parse(document.getElementById('data').textContent),$=i=>document.getElementById(i);
const S={answers:{},decision:null,note:'',digest:D.digest},shown=new Set();let at=0,from=null,db=null,timer=0,busy=false,again=false,ready=false,early=false,failed='';
const el=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e};
const press=(b,on)=>b.setAttribute('aria-pressed',on);
const keys=D.jobs.flatMap(j=>j.questions.map(q=>j.id+'-'+q.id)),total=keys.length;
const done=j=>j.questions.filter(q=>S.answers[j.id+'-'+q.id]).length;
// The marked questions of this page. The line to copy writes them as J03.4.
const ids=v=>keys.filter(k=>S.answers[k]===v);
const counts=()=>({right:ids('yes').length,wrong:ids('no').length,unsure:ids('unsure').length,of:total});
function say(s){const c=counts(),n=(c.right+c.wrong+c.unsure)+' of '+total+' answers marked.';$('saved').textContent=n+' '+(s||failed);$('marked').textContent=n;line()}
// The line that carries the decision without any saving. It is shown once there is a decision, and
// at once when saving does not work.
function line(){const list=v=>ids(v).map(k=>k.replace('-','.')).join(',')||'-';$('copy').hidden=!S.decision&&!failed;
$('line').textContent='JOBS CHECK '+D.digest.slice(0,16)+' '+(S.decision==='yes'?'approved':S.decision==='no'?'not approved':'undecided')+' right='+list('yes')+' wrong='+list('no')+' unsure='+list('unsure')+' of '+total;
$('why').textContent=(failed?failed+' ':'')+(S.decision?'Copy this line into the chat with Claude. It records your decision':'When you have decided, copy this line into the chat with Claude. It records your decision')+(S.note.trim()?', and please paste your note after it.':'.');$('copied').textContent=''}
async function save(){if(!db||!ready)return;if(busy){again=true;return}busy=true;say('Saving…');
try{await db.doc('jobs-checks/'+D.digest.slice(0,16)).set({...S,answers:{...S.answers},counts:counts(),at:new Date().toISOString()});failed='';say('Saved.')}catch(e){failed='Your answers could not be saved.';say('Not saved: '+(e.message||e)+'. Your next answer tries again.')}
busy=false;if(again){again=false;save()}}
// early: something was entered before the saved record arrived, so it is saved once the record is merged.
const later=()=>{if(!ready)early=true;clearTimeout(timer);timer=setTimeout(save,500)};
// Draws 1 episode, and scrolls to the line to prove if there is one. n is 0 when no episode is open.
function episode(n,find){const j=D.jobs[at],e=j.episodes.find(x=>x.n===n),b=$('text');let hit=null;b.replaceChildren();b.hidden=!e;$('back').hidden=!find;
$('name').textContent=e?'Episode '+n+': '+e.topic:'Job '+j.id;
$('what').textContent=!e?'To read an episode, press its number.':find?'The line is highlighted in the text below.':'';
$('eps').replaceChildren(...j.episodes.map(x=>{const y=el('button',{textContent:x.n,onclick(){from=null;episode(x.n)}});y.setAttribute('aria-label','Episode '+x.n+', '+x.topic);press(y,x.n===n);return y}));
if(!e)return;
for(const l of e.text.split('\\n')){const p=el('p'),i=find?l.indexOf(find):-1;if(i<0||hit)p.textContent=l;else{hit=el('mark',{textContent:find});p.append(l.slice(0,i),hit,l.slice(i+find.length))}b.append(p)}
b.scrollTop=hit?Math.max(0,hit.offsetTop-b.clientHeight/3):0}
function tabs(){$('tabs').replaceChildren(...D.jobs.map((j,i)=>{const b=el('button',{textContent:'Job '+j.id+(done(j)===j.questions.length?', done':''),onclick(){at=i;from=null;questions();episode(0)}});press(b,i===at);return b}))}
function questions(){const j=D.jobs[at];tabs();
$('qs').replaceChildren(...j.questions.map(q=>{const k=j.id+'-'+q.id,row=el('div',{className:'row'}),box=el('div',{className:'proof'});
const open=el('button',{onclick(){if(shown.has(k))shown.delete(k);else shown.add(k);lines()}});
function lines(){const on=shown.has(k);open.textContent=on?'Hide the lines':'Show the lines';open.setAttribute('aria-expanded',on);box.hidden=!on;
box.replaceChildren(...(on?[el('p',{textContent:q.help}),...q.proof.map(p=>{const b=el('button',{onclick(){from=b;episode(p.episode,p.line);if(innerWidth<=800){$('name').scrollIntoView();$('text').focus({preventScroll:true})}}},el('b',{textContent:'Episode '+p.episode+', '+j.episodes.find(e=>e.n===p.episode).topic}),p.line);return b})]:[]))}
lines();row.append(open);
for(const [v,w] of [['yes','Right'],['no','Wrong'],['unsure','Not sure']]){const b=el('button',{textContent:w,onclick(){S.answers[k]=v;for(const x of row.querySelectorAll('[data-v]'))press(x,x===b);tabs();say('');later()}});b.dataset.v=v;press(b,S.answers[k]===v);row.append(b)}
return el('li',{},el('p',{textContent:q.id+'. '+q.ask}),el('p',{className:'answer',textContent:'Expected answer: '+q.answer}),row,box)}))}
function decision(){for(const b of $('decide').children)press(b,S.decision===b.dataset.v);line()}
$('back').onclick=()=>{if(from){from.scrollIntoView({block:'center'});from.focus({preventScroll:true})}else $('qs').scrollIntoView()};
for(const b of $('decide').children)b.onclick=()=>{S.decision=b.dataset.v;decision();later()};
$('note').oninput=()=>{S.note=$('note').value;line();later()};
$('copyit').onclick=async()=>{const text=$('line').textContent;let ok=false;
try{await navigator.clipboard.writeText(text);ok=true}catch(e){try{const r=document.createRange();r.selectNodeContents($('line'));const s=getSelection();s.removeAllRanges();s.addRange(r);ok=document.execCommand('copy')}catch(e2){}}
$('copied').textContent=ok?'Copied.':'The line is selected. Copy it with your keyboard.'};
questions();episode(0);decision();say('Loading your saved answers…');
(async()=>{const fail=setTimeout(()=>{if(!ready){failed='Saving is not available yet.';say('Saving is not available yet. Answers given now are kept only while this page is open.')}},10000);
try{db=window.claude?await window.claude.use('db'):null}catch(e){db=null}
if(!db){clearTimeout(fail);failed='This view cannot save your answers.';say('Saving is not available in this view. After you decide, copy the line at the end of the page into the chat.');return}
try{const s=await db.doc('jobs-checks/'+D.digest.slice(0,16)).get();clearTimeout(fail);
if(s.exists){const old=s.data();S.answers={...old.answers,...S.answers};S.decision=S.decision||old.decision||null;S.note=S.note||old.note||''}
ready=true;failed='';$('note').value=S.note;if(s.exists){from=null;questions()}decision();say(s.exists?'Your saved answers are loaded.':'Answers save as you go.');if(early)save()}
catch(e){clearTimeout(fail);failed='Your saved answers could not be loaded.';say('Saved answers could not be loaded: '+(e.message||e)+'. Reload the page before you go on, or copy the line at the end of the page into the chat.')}})();
}</script></body></html>
`;

function build(jobs, digest) {
  return PAGE.replace('__DATA__', () => JSON.stringify(pageData(jobs, digest)).replace(/</g, '\\u003c'));
}

module.exports = { build, pageData, SAMPLE, HELP };
if (require.main === module) {
  if (!process.argv[2]) {
    console.error('usage: node tools/context/review-jobs.js <file.html>');
    process.exitCode = 2;
  } else {
    const { makeJobs, digestOf } = require('./jobs.js');
    const jobs = makeJobs('full');
    fs.writeFileSync(process.argv[2], build(jobs, digestOf(jobs)));
  }
}
