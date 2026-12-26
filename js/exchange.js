/* CSV import and the exported files. */
(function (root) {
  const RR = (root.RR = root.RR || {});

  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const t = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (quoted) {
        if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === '') quoted = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && t[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (quoted) throw new Error('The CSV has an opening quote that is never closed.');
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim()));
  }

  function questionsFromCsv(text) {
    const rows = parseCsv(text);
    const head = (rows.shift() || []).map((h) => h.trim().toLowerCase());
    const q = head.indexOf('question');
    if (q < 0) throw new Error('The CSV needs a column named "question".');
    const get = (r, name) => (head.indexOf(name) < 0 ? '' : (r[head.indexOf(name)] || '').trim());
    const out = rows.filter((r) => (r[q] || '').trim()).map((r) => ({
      question: r[q].trim(), ref: get(r, 'ref'), category: get(r, 'category') || 'Insurer questions', proof: get(r, 'proof')
    }));
    if (!out.length) throw new Error('The CSV has no questions in it.');
    return out;
  }

  // A leading =, +, - or @ can run as a formula in a spreadsheet, so prefix it.
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

  /* The answer pack may go to a broker, so it leaves out internal notes, proof
     locations and the risk register. */
  function answerPackRows(renewal, on) {
    const rows = [['Ref', 'Category', 'Question', 'Answer', 'Scope', 'Evidence', 'Evidence dates']];
    renewal.items.forEach((i) => {
      const ok = i.evidence.filter((e) => ['current', 'expiring'].includes(RR.evidenceStatus(e, on, renewal.renewalDate)));
      rows.push([i.ref, i.category, i.question, RR.ANSWERS[i.answer], i.scope, ok.map((e) => e.title).join('; '), ok.map((e) => e.collected).join('; ')]);
    });
    return rows;
  }
  function riskRows(renewal, on) {
    const rows = [['Risk', 'Inherent score', 'Inherent level', 'Response', 'Action', 'Owner', 'Due or review date', 'Accepted by',
      'Residual score', 'Residual level', 'Indicator', 'State', 'Still to do']];
    renewal.risks.forEach((r) => {
      const a = RR.score(r.likelihood, r.impact), b = RR.score(r.residualLikelihood, r.residualImpact);
      rows.push([r.statement, a, RR.level(a), RR.RESPONSES[r.response], r.action, r.owner, r.due, r.acceptedBy, b, RR.level(b), r.indicator,
        r.closed ? 'Closed' : 'Open', RR.riskIssues(r, on).join('; ')]);
    });
    return rows;
  }

  Object.assign(RR, { parseCsv, questionsFromCsv, toCsv, answerPackRows, riskRows });
})(typeof window !== 'undefined' ? window : globalThis);
