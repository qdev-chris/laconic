'use strict';
// Keeps a reviewer's answers in this browser and turns them into text for the GitHub form.
{
const FORM = 'https://github.com/qdev-chris/laconic-prompt-study/issues/new?template=task-review.yml';
const KEY = 'laconic-review';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage is off, so answers last until the page closes */ }

for (const set of document.querySelectorAll('.set')) {
  const tasks = [...set.querySelectorAll('.task')];
  const status = set.querySelector('.send [role=status]');
  const link = set.querySelector('.send a');
  const answers = () => tasks.map((t) => {
    const a = saved[t.id] || {};
    const said = { ok: 'fair', problem: 'not fair', unsure: 'not sure' }[a.v];
    const note = (a.n || '').trim();
    return said || note ? `${t.id}: ${said || 'no answer'}${note ? `. ${note}` : ''}` : '';
  }).filter(Boolean).join('\n');
  const update = () => {
    const done = tasks.filter((t) => saved[t.id] && saved[t.id].v).length;
    const base = { title: `Task review: ${set.dataset.name} (${set.id})`, set: set.id };
    const full = `${FORM}&${new URLSearchParams({ ...base, answers: answers() })}`;
    // GitHub rejects very long links.
    const fits = full.length < 7000;
    link.href = fits ? full : `${FORM}&${new URLSearchParams(base)}`;
    status.textContent = `${done} of ${tasks.length} answered. ${fits ? 'The form opens with your answers filled in.' : 'Your answers are too long for a link. Copy them, open the form and paste them in.'}`;
  };
  const put = (id, change) => {
    saved[id] = { ...saved[id], ...change };
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* see above */ }
    update();
  };
  for (const t of tasks) {
    const note = t.querySelector('textarea');
    const a = saved[t.id] || {};
    note.value = a.n || '';
    note.oninput = () => put(t.id, { n: note.value });
    for (const r of t.querySelectorAll('input')) {
      r.checked = r.value === a.v;
      r.onchange = () => put(t.id, { v: r.value });
    }
  }
  set.querySelector('[data-copy]').onclick = async () => {
    try { await navigator.clipboard.writeText(answers()); status.textContent = 'Copied. Paste the text into the GitHub form.'; }
    catch { status.textContent = 'The browser did not allow copying. Open the form and type your answers there.'; }
  };
  update();
}

// A link to a task, such as review.html#T1-a01, opens its set.
const open = () => {
  const el = document.getElementById(location.hash.slice(1));
  const set = el && el.closest('.set');
  if (set) { set.open = true; el.scrollIntoView(); }
};
addEventListener('hashchange', open);
open();
}
