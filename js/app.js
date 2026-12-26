(function () {
  'use strict';
  const RR = window.RR;
  const KEY = 'renewal-ready.v1', META = 'renewal-ready.meta';
  const app = document.getElementById('app'), notice = document.getElementById('notice');
  let state = { version: RR.VERSION, renewals: [] };
  let meta = { backup: '' };
  let view = { page: 'renewals', id: '', tab: 'questions', filter: 'all' };
  let open = new Set();
  let live = [];
  let blocked = false; // true when saved data could not be read, so it is never overwritten

  /* ---------- storage ---------- */
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { say('This browser is blocking storage. Export a backup before you close the page.', true); }
    if (raw) {
      try { state = RR.sanitize(JSON.parse(raw)); } catch (e) {
        blocked = true;
        say('Your saved data could not be read. It has been left untouched, and changes are not being saved. Import a backup to replace it.', true);
      }
    }
    try {
      const m = JSON.parse(localStorage.getItem(META) || '{}');
      meta = { backup: RR.isDate(m.backup) ? m.backup : '' };
    } catch (e) { /* optional data */ }
  }
  function save() {
    if (blocked) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { say('Could not save in this browser. Export a backup now.', true); }
  }
  function saveMeta() { try { localStorage.setItem(META, JSON.stringify(meta)); } catch (e) { /* optional data */ } }
  function say(text, bad) { notice.textContent = text; notice.className = bad ? 'bad' : 'good'; }

  /* ---------- small DOM helpers: text is always set as text, never as HTML ---------- */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (v === false || v == null) return;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'open') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach((c) => { if (c != null && c !== false) el.append(c); });
    return el;
  }
  const btn = (text, fn, cls) => h('button', { type: 'button', class: cls || 'btn', onclick: fn }, text);
  function watch(el, fn) { live.push(() => fn(el)); fn(el); return el; }
  function changed() { save(); live.forEach((f) => f()); }
  function field(label, obj, key, o) {
    o = o || {};
    const set = (e) => { obj[key] = o.num ? Number(e.target.value) : e.target.value; changed(); };
    let input;
    if (o.options) {
      input = h('select', { onchange: set }, Object.entries(o.options).map(([v, t]) => h('option', { value: v }, t)));
      input.value = String(obj[key]);
    } else if (o.long) input = h('textarea', { rows: 2, placeholder: o.hint, oninput: set, value: obj[key] });
    else input = h('input', { type: o.type || 'text', placeholder: o.hint, oninput: set, value: obj[key] });
    return h('label', { class: 'field' + (o.wide ? ' wide' : '') }, h('span', {}, label), input);
  }
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function pickFile(accept, use) {
    const input = h('input', { type: 'file', accept, class: 'hidden', 'aria-label': 'Choose a file', onchange: async () => {
      const file = input.files[0];
      input.remove();
      if (!file) return;
      try { if (file.size > 20e6) throw new Error('That file is over 20 MB.'); use(await file.text()); }
      catch (e) { say(e instanceof SyntaxError ? 'That file is not valid JSON.' : e.message, true); }
    } });
    document.body.append(input); input.click();
  }
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'renewal';
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const dueText = (d) => (d === null ? 'No renewal date' : d < 0 ? plural(-d, 'day') + ' past renewal' : d === 0 ? 'Renews today' : plural(d, 'day') + ' left');

  function go(next) {
    view = Object.assign({}, view, next);
    if (next.id) open = new Set();
    render(); app.focus({ preventScroll: true }); window.scrollTo(0, 0);
  }

  /* ---------- renewals list ---------- */
  function renewalsPage() {
    const on = RR.today();
    const list = state.renewals.slice().sort((a, b) => (a.renewalDate || '9999').localeCompare(b.renewalDate || '9999'));
    const draft = { client: '', carrier: '', renewalDate: '' };
    const form = h('form', { class: 'panel form', onsubmit: (e) => {
      e.preventDefault();
      if (!draft.client.trim() || !RR.isDate(draft.renewalDate)) return say('Enter a client name and a renewal date.', true);
      const r = RR.newRenewal(Object.assign({}, draft, { client: draft.client.trim() }));
      state.renewals.push(r); save(); say('Renewal added.'); go({ page: 'renewal', id: r.id, tab: 'questions', filter: 'all' });
    } },
    h('h2', {}, 'Add a renewal'), field('Client or company', draft, 'client'), field('Insurer (optional)', draft, 'carrier'),
    field('Renewal date', draft, 'renewalDate', { type: 'date' }), h('button', { class: 'btn main', type: 'submit' }, 'Add renewal'));

    return [
      h('h1', {}, 'Renewals'),
      list.length ? h('ul', { class: 'cards' }, list.map((r) => {
        const s = RR.summary(r, on);
        return h('li', {}, h('button', { type: 'button', class: 'card', onclick: () => go({ page: 'renewal', id: r.id, tab: 'questions', filter: 'all' }) },
          h('span', { class: 'row' }, h('strong', {}, r.client), h('span', { class: s.daysLeft !== null && s.daysLeft <= 30 ? 'soon' : 'muted' }, dueText(s.daysLeft))),
          strip(r, on), h('span', { class: 'muted' }, s.percent + '% backed by proof, ' + plural(s.counts.gap, 'gap') + ', ' + plural(s.openRisks, 'open risk'))));
      })) : h('div', { class: 'panel' }, h('p', {}, 'Add a renewal to get a starter set of ' + RR.CONTROLS.length + ' common insurer questions. Or open the sample to see how it works.'),
        btn('Open the sample', () => { const r = RR.sampleRenewal(on); state.renewals.push(r); save(); go({ page: 'renewal', id: r.id, tab: 'questions', filter: 'all' }); })),
      form,
      h('section', { class: 'panel' }, h('h2', {}, 'Your data'),
        h('p', {}, 'Everything stays in this browser. Clearing site data deletes it, so export a backup often. Backups are not encrypted.'),
        h('p', { class: 'muted' }, meta.backup ? 'Last backup: ' + meta.backup : 'No backup yet'),
        h('div', { class: 'actions' },
          btn('Export backup', () => {
            download('renewal-ready-backup-' + on + '.json', JSON.stringify(state, null, 2), 'application/json');
            meta.backup = on; saveMeta(); render();
          }),
          btn('Import backup', () => pickFile('.json,application/json', (text) => {
            const next = RR.sanitize(JSON.parse(text));
            const had = state.renewals.length || blocked;
            if (had && !confirm('Replace everything in this browser with this backup (' + plural(next.renewals.length, 'renewal') + ')?')) return;
            state = next; blocked = false; save(); render(); say('Backup imported.');
          }))))
    ];
  }

  // One cell per question, colored by status.
  function strip(r, on) {
    const s = RR.summary(r, on);
    return h('span', { class: 'strip', role: 'img', 'aria-label': Object.keys(s.counts).filter((k) => s.counts[k]).map((k) => s.counts[k] + ' ' + RR.STATUSES[k].toLowerCase()).join(', ') },
      r.items.map((i) => h('i', { class: RR.itemStatus(i, on) })));
  }

  /* ---------- one renewal ---------- */
  function renewalPage() {
    const r = state.renewals.find((x) => x.id === view.id);
    if (!r) { view.page = 'renewals'; return renewalsPage(); }
    const on = RR.today();
    const tab = (id, text) => h('button', { type: 'button', 'aria-current': view.tab === id ? 'page' : null, onclick: () => go({ tab: id }) }, text);
    return [
      btn('All renewals', () => go({ page: 'renewals', id: '' }), 'btn quiet back noprint'),
      h('div', { class: 'head' }, h('h1', {}, r.client),
        watch(h('p', { class: 'muted' }), (el) => { el.textContent = [r.carrier, r.renewalDate, dueText(RR.summary(r, on).daysLeft)].filter(Boolean).join(' · '); }),
        watch(h('div', {}), (el) => el.replaceChildren(strip(r, on))),
        watch(h('p', { class: 'legend' }), (el) => {
          const s = RR.summary(r, on);
          el.replaceChildren(h('strong', {}, s.percent + '% backed by proof'), ...Object.keys(s.counts).filter((k) => s.counts[k]).map((k) => h('span', {}, h('i', { class: k }), RR.STATUSES[k] + ' ' + s.counts[k])));
        })),
      h('nav', { class: 'tabs', 'aria-label': 'Renewal' }, tab('questions', 'Questions'), tab('risks', 'Risks'), tab('reports', 'Reports'), tab('settings', 'Settings')),
      { questions: questionsTab, risks: risksTab, reports: reportsTab, settings: settingsTab }[view.tab](r, on)
    ].flat();
  }

  function badge(fn) { return watch(h('span', {}), (el) => { const [cls, text] = fn(); el.className = 'badge ' + cls; el.textContent = text; }); }

  function questionsTab(r, on) {
    const shown = r.items.filter((i) => view.filter === 'all' || RR.itemStatus(i, on) === view.filter);
    const cats = [...new Set(shown.map((i) => i.category))];
    const filter = h('select', { onchange: (e) => { view.filter = e.target.value; render(); } }, h('option', { value: 'all' }, 'All questions'),
      Object.entries(RR.STATUSES).map(([v, t]) => h('option', { value: v }, t)));
    filter.value = view.filter;
    return [
      h('div', { class: 'tools' }, h('label', { class: 'field' }, h('span', {}, 'Show'), filter),
        btn('Import questions (CSV)', () => pickFile('.csv,text/csv', (text) => {
          const qs = RR.questionsFromCsv(text);
          if (r.items.length && confirm('Replace the current questions with these ' + qs.length + '? Choose Cancel to add them to the end instead.')) {
            if (r.items.some((i) => i.answer !== 'unanswered' || i.evidence.length) && !confirm('This deletes the answers and evidence already entered for this renewal. Continue?')) return;
            r.items = []; r.risks.forEach((k) => { k.itemId = ''; });
          }
          r.items.push(...qs.map(RR.newItem)); view.filter = 'all'; save(); render(); say(plural(qs.length, 'question') + ' imported.');
        })),
        btn('Add a question', () => {
          const text = prompt('Question, as the insurer wrote it:');
          if (text && text.trim()) { const i = RR.newItem({ question: text.trim(), category: 'Insurer questions' }); r.items.push(i); open.add(i.id); view.filter = 'all'; save(); render(); }
        })),
      shown.length ? cats.map((c) => h('section', {}, h('h2', {}, c), shown.filter((i) => i.category === c).map((i) => questionRow(r, i, on)))) : h('p', { class: 'panel' }, 'No questions match this filter.')
    ].flat();
  }

  function questionRow(r, i, on) {
    const box = h('details', { class: 'item', open: open.has(i.id), ontoggle: () => (box.open ? open.add(i.id) : open.delete(i.id)) },
      h('summary', {}, h('span', { class: 'q' }, i.ref && h('b', {}, i.ref), h('span', {}, i.question)), badge(() => { const s = RR.itemStatus(i, on); return [s, i.answer === 'na' && s === 'unsupported' ? 'Needs reason' : RR.STATUSES[s]]; })),
      h('div', { class: 'body' },
        i.priorAnswer && h('p', { class: 'muted' }, 'Last renewal: ' + RR.ANSWERS[i.priorAnswer] + '. Confirm it is still true.'),
        h('div', { class: 'grid' },
          field('Answer', i, 'answer', { options: RR.ANSWERS }), field('Owner', i, 'owner', { hint: 'Who is accountable' }),
          field('Scope and exceptions', i, 'scope', { long: true, wide: true, hint: 'What is covered, and what is not' }),
          field('Internal notes', i, 'notes', { long: true, wide: true, hint: 'Not included in the answer pack' })),
        h('h3', {}, 'Proof'), i.proof && h('p', { class: 'muted' }, 'Ideas: ' + i.proof),
        i.evidence.map((e) => evidenceRow(r, i, e, on)),
        h('div', { class: 'actions' }, btn('Add proof', () => { i.evidence.push(RR.newEvidence(on)); save(); render(); }), riskButton(r, i, on),
          btn('Delete question', () => { if (confirm('Delete this question, its answer and its proof?')) { r.items = r.items.filter((x) => x !== i); r.risks.forEach((k) => { if (k.itemId === i.id) k.itemId = ''; }); save(); render(); } }, 'btn quiet'))));
    return box;
  }
  function riskButton(r, i, on) {
    const has = r.risks.find((k) => k.itemId === i.id);
    if (has) return btn('View risk', () => { go({ tab: 'risks' }); });
    return watch(btn('Create risk', () => { const k = RR.newRisk(i); r.risks.push(k); save(); go({ tab: 'risks' }); open.add(k.id); render(); }), (el) => {
      el.hidden = !['gap', 'unsupported'].includes(RR.itemStatus(i, on));
    });
  }
  const EV = { current: 'Current', expiring: 'Expires before renewal', expired: 'Expired', future: 'Future date', missing: 'Needs title and date' };
  function evidenceRow(r, i, e, on) {
    const link = watch(h('p', { class: 'wide' }), (el) => {
      el.replaceChildren(); el.hidden = !/^https?:\/\/\S+$/i.test(e.location);
      if (!el.hidden) el.append(h('a', { href: e.location, target: '_blank', rel: 'noopener noreferrer' }, 'Open proof'));
    });
    return h('fieldset', { class: 'evidence' }, h('legend', {}, 'Proof item'), h('div', { class: 'grid' },
      field('Title', e, 'title', { hint: 'EDR coverage report' }), field('Where it is stored', e, 'location', { hint: 'Folder or link' }),
      field('Date collected', e, 'collected', { type: 'date' }), field('Good for', e, 'validDays', { num: true, options: Object.assign({ 30: '30 days', 90: '90 days', 180: '6 months', 365: '1 year' }, { [e.validDays]: { 30: '30 days', 90: '90 days', 180: '6 months', 365: '1 year' }[e.validDays] || e.validDays + ' days' }) }), link),
    h('div', { class: 'row' }, badge(() => { const s = RR.evidenceStatus(e, on, r.renewalDate); return ['ev-' + s, EV[s]]; }),
      btn('Remove', () => { i.evidence = i.evidence.filter((x) => x !== e); save(); render(); }, 'btn quiet')));
  }

  function risksTab(r, on) {
    const ds = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, n + ['', ' Very low', ' Low', ' Medium', ' High', ' Very high'][n]]));
    const gaps = r.items.filter((i) => RR.itemStatus(i, on) === 'gap' && !r.risks.some((k) => k.itemId === i.id));
    const ordered = r.risks.slice().sort((a, b) => a.closed - b.closed || RR.score(b.likelihood, b.impact) - RR.score(a.likelihood, a.impact));
    return [
      gaps.length > 0 && h('div', { class: 'panel row' }, h('p', {}, plural(gaps.length, 'gap') + ' without a risk record.'),
        btn('Create ' + plural(gaps.length, 'risk'), () => { r.risks.push(...gaps.map(RR.newRisk)); save(); render(); })),
      h('div', { class: 'tools' }, btn('Add a risk', () => { const k = RR.newRisk(null); r.risks.push(k); open.add(k.id); save(); render(); })),
      ordered.length ? ordered.map((k) => {
        const item = r.items.find((i) => i.id === k.itemId);
        const lv = (l, i) => { const s = RR.score(l, i); return RR.level(s) + ' ' + s; };
        const box = h('details', { class: 'item', open: open.has(k.id), ontoggle: () => (box.open ? open.add(k.id) : open.delete(k.id)) },
          h('summary', {}, h('span', { class: 'q' }, watch(h('span', {}), (el) => { el.textContent = k.statement || 'New risk'; })),
            badge(() => (k.closed ? ['excluded', 'Closed'] : ['lv-' + RR.level(RR.score(k.likelihood, k.impact)).toLowerCase(), lv(k.likelihood, k.impact)]))),
          h('div', { class: 'body' },
            item && h('p', { class: 'muted' }, 'From ' + (item.ref ? item.ref + ': ' : '') + item.question),
            watch(h('p', { class: 'todo' }), (el) => { const t = RR.riskIssues(k, on); el.hidden = !t.length; el.textContent = 'Still to do: ' + t.join('; ') + '.'; }),
            h('div', { class: 'grid' },
              field('Risk statement (cause, event, impact)', k, 'statement', { long: true, wide: true }),
              field('Likelihood before treatment', k, 'likelihood', { num: true, options: ds }), field('Impact before treatment', k, 'impact', { num: true, options: ds }),
              field('Response', k, 'response', { options: RR.RESPONSES }), field('Owner', k, 'owner'),
              field('Action or reasoning', k, 'action', { long: true, wide: true }),
              field('Due or review date', k, 'due', { type: 'date' }), field('Accepted by', k, 'acceptedBy', { hint: 'If the response is Accept' }),
              field('Likelihood after treatment', k, 'residualLikelihood', { num: true, options: ds }), field('Impact after treatment', k, 'residualImpact', { num: true, options: ds }),
              field('Indicator and target', k, 'indicator', { wide: true, hint: 'Admins without MFA. Target: 0' })),
            watch(h('p', {}), (el) => { el.textContent = 'Inherent: ' + lv(k.likelihood, k.impact) + '. Residual: ' + lv(k.residualLikelihood, k.residualImpact) + '.'; }),
            h('div', { class: 'actions' }, btn(k.closed ? 'Reopen risk' : 'Close risk', () => { k.closed = !k.closed; save(); render(); }),
              btn('Delete risk', () => { if (confirm('Delete this risk?')) { r.risks = r.risks.filter((x) => x !== k); save(); render(); } }, 'btn quiet'))));
        return box;
      }) : h('p', { class: 'panel' }, 'No risks yet. Answer a question "No" or "Partly" to create one.')
    ].flat();
  }

  function table(rows) {
    return h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, rows[0].map((c) => h('th', { scope: 'col' }, String(c))))),
      h('tbody', {}, rows.slice(1).map((r) => h('tr', {}, r.map((c) => h('td', {}, String(c))))))));
  }
  function reportsTab(r, on) {
    const s = RR.summary(r, on), warn = [];
    if (s.counts.unanswered) warn.push(plural(s.counts.unanswered, 'question') + ' not answered');
    if (s.counts.unsupported) warn.push(plural(s.counts.unsupported, 'answer') + ' without current proof or a reason');
    const late = r.items.filter((i) => i.answer === 'yes' && RR.itemStatus(i, on) === 'ready' && !i.evidence.some((e) => RR.evidenceStatus(e, on, r.renewalDate) === 'current')).length;
    if (late) warn.push(plural(late, 'answer') + ' whose proof expires before renewal');
    if (s.untracked) warn.push(plural(s.untracked, 'gap') + ' without a risk record');
    if (s.riskIssues) warn.push(plural(s.riskIssues, 'risk') + ' with something still to do');
    const print = (id) => { document.body.dataset.print = id; window.print(); delete document.body.dataset.print; };
    const name = slug(r.client);
    const pack = RR.answerPackRows(r, on), risks = RR.riskRows(r, on);
    return [
      h('section', { class: 'panel noprint' }, h('h2', {}, 'Before you sign'),
        warn.length ? h('ul', { class: 'checks' }, warn.map((w) => h('li', {}, w))) : h('p', {}, 'Every answer is backed by current proof, and every risk is assigned.'),
        h('p', { class: 'muted' }, 'This checks your records only. It does not predict the insurer\'s decision. Have an authorized person confirm every answer, and ask your broker or lawyer about wording you are unsure of.')),
      h('section', { class: 'panel report', id: 'pack' }, h('h2', {}, 'Answer pack: ' + r.client), h('p', { class: 'muted' }, 'Prepared ' + on), h('p', { class: 'muted noprint' }, 'Leaves out internal notes, proof locations and risks.'),
        h('div', { class: 'actions noprint' }, btn('Print or save PDF', () => print('pack')), btn('Download CSV', () => download(name + '-answer-pack.csv', RR.toCsv(pack), 'text/csv'))), table(pack)),
      h('section', { class: 'panel report', id: 'risks' }, h('h2', {}, 'Risk report (internal): ' + r.client), h('p', { class: 'muted' }, 'Prepared ' + on + '. Do not send this with the application by accident.'),
        h('div', { class: 'actions noprint' }, btn('Print or save PDF', () => print('risks')), btn('Download CSV', () => download(name + '-risk-report.csv', RR.toCsv(risks), 'text/csv'))),
        r.risks.length ? table(risks) : h('p', {}, 'No risks recorded.'))
    ];
  }

  function settingsTab(r) {
    const next = { date: RR.isDate(r.renewalDate) ? RR.addDays(r.renewalDate, 365) : '' };
    return [
      h('section', { class: 'panel form' }, h('h2', {}, 'Details'), field('Client or company', r, 'client'), field('Insurer', r, 'carrier'), field('Renewal date', r, 'renewalDate', { type: 'date' })),
      h('section', { class: 'panel form' }, h('h2', {}, 'Start the next renewal'), h('p', {}, 'Copies the questions, owners, proof and open risks. Answers are cleared so each one gets confirmed again.'),
        field('Next renewal date', next, 'date', { type: 'date' }),
        btn('Create next renewal', () => {
          if (!RR.isDate(next.date)) return say('Enter the next renewal date.', true);
          const n = RR.rollForward(r, next.date); state.renewals.push(n); save(); say('Next renewal created.'); go({ id: n.id, tab: 'questions', filter: 'all' });
        })),
      h('section', { class: 'panel' }, h('h2', {}, 'Delete'), btn('Delete this renewal', () => {
        if (!confirm('Delete the renewal for ' + r.client + '? This cannot be undone.')) return;
        state.renewals = state.renewals.filter((x) => x !== r); save(); say('Renewal deleted.'); go({ page: 'renewals', id: '' });
      }, 'btn danger'))
    ];
  }

  function render() {
    live = [];
    const y = window.scrollY;
    const kids = { renewals: renewalsPage, renewal: renewalPage }[view.page]();
    app.replaceChildren(...kids.flat().filter(Boolean));
    window.scrollTo(0, y);
  }

  document.getElementById('home').onclick = () => go({ page: 'renewals', id: '' });
  // Another tab saved something. Ids change on load, so return to the list.
  window.addEventListener('storage', (e) => { if (e.key === KEY) { load(); say('Updated from another tab.'); go({ page: 'renewals', id: '' }); } });
  load(); render();
})();
