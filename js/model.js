/* Core rules. No DOM and no storage in this file, so it can be unit tested. */
(function (root) {
  const RR = (root.RR = root.RR || {});
  const DAY = 86400000;
  const VERSION = 1;

  const ANSWERS = { unanswered: 'Not answered', yes: 'Yes', partial: 'Partly', no: 'No', na: 'Not applicable' };
  const RESPONSES = { undecided: 'Not decided', mitigate: 'Mitigate', accept: 'Accept', transfer: 'Transfer', avoid: 'Avoid' };
  const STATUSES = {
    ready: 'Backed by proof', unsupported: 'Needs proof', gap: 'Gap', unanswered: 'Not answered', excluded: 'Not applicable'
  };

  function uid() {
    const b = new Uint8Array(8);
    root.crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }

  // Dates are plain YYYY-MM-DD strings, compared in UTC to avoid time zone drift.
  function dayNumber(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return new Date(t).toISOString().slice(0, 10) === s ? t / DAY : null;
  }
  const isDate = (s) => dayNumber(s) !== null;
  const addDays = (s, n) => new Date((dayNumber(s) + n) * DAY).toISOString().slice(0, 10);
  const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
  function today() {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }

  function newItem(q) {
    return {
      id: uid(), ref: q.ref || '', category: q.category || 'Other', question: q.question, proof: q.proof || '',
      riskText: q.risk || '', answer: 'unanswered', priorAnswer: '', scope: '', owner: '', notes: '', evidence: []
    };
  }
  function newRenewal(o) {
    return {
      id: uid(), client: o.client, carrier: o.carrier || '', renewalDate: o.renewalDate,
      items: (o.questions || RR.CONTROLS).map(newItem), risks: []
    };
  }
  const newEvidence = (on) => ({ id: uid(), title: '', location: '', collected: on, validDays: 365 });

  /* missing  - no title, or no usable date
     future   - dated after today, so it cannot be proof yet
     expired  - older than its valid period
     expiring - fine today, but lapses before the renewal date
     current  - good through the renewal date */
  function evidenceStatus(ev, on, renewalDate) {
    if (!ev.title.trim() || !isDate(ev.collected)) return 'missing';
    if (daysBetween(on, ev.collected) > 0) return 'future';
    const end = addDays(ev.collected, ev.validDays);
    if (daysBetween(end, on) > 0) return 'expired';
    if (isDate(renewalDate) && daysBetween(end, renewalDate) > 0) return 'expiring';
    return 'current';
  }

  // A "yes" only counts when something current backs it up.
  function itemStatus(item, on) {
    switch (item.answer) {
      case 'yes':
        return item.evidence.some((e) => ['current', 'expiring'].includes(evidenceStatus(e, on))) ? 'ready' : 'unsupported';
      case 'na': return item.notes.trim() ? 'excluded' : 'unsupported';
      case 'no': case 'partial': return 'gap';
      default: return 'unanswered';
    }
  }

  const score = (l, i) => l * i;
  function level(s) {
    if (s >= 17) return 'Critical';
    if (s >= 10) return 'High';
    if (s >= 5) return 'Moderate';
    return 'Low';
  }
  function newRisk(item) {
    return {
      id: uid(), itemId: item ? item.id : '', statement: item ? item.riskText || 'Because "' + item.question + '" is not fully met, ' : '',
      likelihood: 3, impact: 3, response: 'undecided', action: '', owner: item ? item.owner : '', due: '',
      residualLikelihood: 3, residualImpact: 3, indicator: '', acceptedBy: '', closed: false
    };
  }
  // What is still missing before this risk can be called managed.
  function riskIssues(r, on) {
    if (r.closed) return [];
    const out = [];
    if (r.response === 'undecided') out.push('Choose a response');
    if (!r.owner.trim()) out.push('Name an owner');
    if (r.response === 'accept') {
      if (!r.acceptedBy.trim()) out.push('Record who accepted it');
      if (!isDate(r.due)) out.push('Set a review date');
    } else if (r.response !== 'undecided') {
      if (!r.action.trim()) out.push('Describe the action');
      if (!isDate(r.due)) out.push('Set a due date');
    }
    if (isDate(r.due) && daysBetween(r.due, on) > 0) out.push('Date has passed');
    if (score(r.residualLikelihood, r.residualImpact) > score(r.likelihood, r.impact)) out.push('Residual is higher than inherent');
    return out;
  }

  function summary(renewal, on) {
    const counts = { ready: 0, unsupported: 0, gap: 0, unanswered: 0, excluded: 0 };
    renewal.items.forEach((i) => counts[itemStatus(i, on)]++);
    const applicable = renewal.items.length - counts.excluded;
    const tracked = new Set(renewal.risks.map((r) => r.itemId));
    return {
      counts, applicable,
      percent: applicable ? Math.floor((counts.ready / applicable) * 100) : 0,
      daysLeft: isDate(renewal.renewalDate) ? daysBetween(on, renewal.renewalDate) : null,
      untracked: renewal.items.filter((i) => itemStatus(i, on) === 'gap' && !tracked.has(i.id)).length,
      openRisks: renewal.risks.filter((r) => !r.closed).length,
      riskIssues: renewal.risks.filter((r) => riskIssues(r, on).length).length
    };
  }

  /* Next year's renewal: keep questions, owners, scope, evidence and open risks.
     Answers are cleared on purpose, because each one must be confirmed again. */
  function rollForward(old, renewalDate) {
    const map = {};
    const items = old.items.map((i) => {
      const id = uid();
      map[i.id] = id;
      return Object.assign({}, i, {
        id, answer: 'unanswered', priorAnswer: i.answer, evidence: i.evidence.map((e) => Object.assign({}, e, { id: uid() }))
      });
    });
    const risks = old.risks.filter((r) => !r.closed).map((r) => Object.assign({}, r, { id: uid(), itemId: map[r.itemId] || '' }));
    return { id: uid(), client: old.client, carrier: old.carrier, renewalDate, items, risks };
  }

  /* Rebuilds imported data field by field. Unknown fields are dropped, ids are
     regenerated, and bad values fall back to safe ones. */
  function sanitize(raw) {
    if (!raw || typeof raw !== 'object' || raw.version !== VERSION || !Array.isArray(raw.renewals)) {
      throw new Error('This is not a Renewal Ready backup file.');
    }
    const s = (v, max) => (typeof v === 'string' ? v.slice(0, max || 5000) : '');
    const pick = (v, set, d) => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(set, v) ? v : d);
    const n = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);
    const date = (v) => (typeof v === 'string' && isDate(v) ? v : '');
    const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
    return {
      version: VERSION,
      renewals: list(raw.renewals).map((r) => {
        const map = new Map();
        const items = list(r.items).filter((i) => s(i.question)).map((i) => {
          const id = uid();
          map.set(i.id, id);
          return {
            id, ref: s(i.ref, 50), category: s(i.category, 100) || 'Other', question: s(i.question), proof: s(i.proof),
            riskText: s(i.riskText), answer: pick(i.answer, ANSWERS, 'unanswered'), priorAnswer: pick(i.priorAnswer, ANSWERS, ''),
            scope: s(i.scope), owner: s(i.owner, 200), notes: s(i.notes),
            evidence: list(i.evidence).map((e) => ({
              id: uid(), title: s(e.title, 300), location: s(e.location, 2000), collected: date(e.collected), validDays: n(e.validDays, 1, 3650, 365)
            }))
          };
        });
        const risks = list(r.risks).map((k) => ({
          id: uid(), itemId: map.get(k.itemId) || '', statement: s(k.statement), likelihood: n(k.likelihood, 1, 5, 3), impact: n(k.impact, 1, 5, 3),
          response: pick(k.response, RESPONSES, 'undecided'), action: s(k.action), owner: s(k.owner, 200), due: date(k.due),
          residualLikelihood: n(k.residualLikelihood, 1, 5, 3), residualImpact: n(k.residualImpact, 1, 5, 3),
          indicator: s(k.indicator), acceptedBy: s(k.acceptedBy, 200), closed: k.closed === true
        }));
        return { id: uid(), client: s(r.client, 200) || 'Unnamed client', carrier: s(r.carrier, 200), renewalDate: date(r.renewalDate), items, risks };
      })
    };
  }

  function sampleRenewal(on) {
    const r = newRenewal({ client: 'Harbor Lane Dental (sample)', carrier: 'Example Mutual', renewalDate: addDays(on, 47) });
    const by = (ref) => r.items.find((i) => i.ref === ref);
    const ev = (title, location, ago, validDays) => ({ id: uid(), title, location, collected: addDays(on, -ago), validDays });
    const yes = (ref, owner, scope, evidence) => Object.assign(by(ref), { answer: 'yes', owner, scope, evidence });
    yes('IAM-1', 'IT manager', 'All 34 licensed mailboxes', [ev('Conditional access export', 'Evidence folder / IAM', 12, 90)]);
    yes('IAM-3', 'IT manager', '3 admin accounts', [ev('Admin MFA report', 'Evidence folder / IAM', 12, 90)]);
    yes('END-1', 'Service provider', '38 of 38 laptops', [ev('EDR coverage report', 'Evidence folder / Endpoints', 20, 30)]);
    yes('BCK-1', 'Service provider', 'Practice system and file server', [ev('Backup job report', 'Evidence folder / Backup', 9, 90)]);
    yes('BCK-3', 'Service provider', 'File server only', [ev('Restore test record', 'Evidence folder / Backup', 420, 365)]);
    yes('PPL-1', 'Office manager', 'All staff', []);
    Object.assign(by('IAM-2'), { answer: 'partial', owner: 'IT manager', scope: 'VPN has MFA. One vendor remote tool does not.' });
    Object.assign(by('RSP-2'), { answer: 'no', owner: 'Office manager' });
    Object.assign(by('VUL-3'), { answer: 'na', notes: 'No unsupported systems found in the latest inventory.' });
    r.risks.push(Object.assign(newRisk(by('IAM-2')), {
      likelihood: 4, impact: 5, response: 'mitigate', action: 'Move the vendor to the VPN with MFA and remove the old tool.', due: addDays(on, 21),
      residualLikelihood: 2, residualImpact: 5, indicator: 'Remote access paths without MFA. Target: 0'
    }));
    return r;
  }

  Object.assign(RR, {
    VERSION, ANSWERS, RESPONSES, STATUSES, uid, isDate, addDays, daysBetween, today, newItem, newRenewal, newEvidence, evidenceStatus,
    itemStatus, score, level, newRisk, riskIssues, summary, rollForward, sanitize, sampleRenewal
  });
})(typeof window !== 'undefined' ? window : globalThis);
