const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/controls.js');
require('../js/model.js');
require('../js/exchange.js');
const RR = globalThis.RR;
const ON = '2027-01-15';
const ev = (o) => Object.assign({ id: 'e', title: 'Report', location: '', collected: '2027-01-01', validDays: 90 }, o);
const item = (o) => Object.assign(RR.newItem({ question: 'Q?' }), o);
const plain = (x) => JSON.parse(JSON.stringify(x));

test('dates: impossible dates are rejected and leap days work', () => {
  assert.equal(RR.isDate('2027-02-30'), false);
  assert.equal(RR.isDate('2028-02-29'), true);
  assert.equal(RR.addDays('2027-02-28', 1), '2027-03-01');
});
test('evidence: status at each boundary', () => {
  assert.equal(RR.evidenceStatus(ev({ collected: '2027-01-05', validDays: 10 }), ON), 'current');
  assert.equal(RR.evidenceStatus(ev({ collected: '2027-01-04', validDays: 10 }), ON), 'expired');
  assert.equal(RR.evidenceStatus(ev({ collected: '2027-01-16' }), ON), 'future');
  assert.equal(RR.evidenceStatus(ev({ title: ' ' }), ON), 'missing');
  assert.equal(RR.evidenceStatus(ev({ collected: '' }), ON), 'missing');
  assert.equal(RR.evidenceStatus(ev({ validDays: 30 }), ON, '2027-01-31'), 'current');
  assert.equal(RR.evidenceStatus(ev({ validDays: 30 }), ON, '2027-02-01'), 'expiring');
});
test('answers: a yes needs usable proof, N/A needs a reason', () => {
  assert.equal(RR.itemStatus(item({ answer: 'yes' }), ON), 'unsupported');
  assert.equal(RR.itemStatus(item({ answer: 'yes', evidence: [ev({ validDays: 1 })] }), ON), 'unsupported');
  assert.equal(RR.itemStatus(item({ answer: 'yes', evidence: [ev()] }), ON), 'ready');
  assert.equal(RR.itemStatus(item({ answer: 'na' }), ON), 'unsupported');
  assert.equal(RR.itemStatus(item({ answer: 'na', notes: 'No servers' }), ON), 'excluded');
  assert.equal(RR.itemStatus(item({ answer: 'partial', evidence: [ev()] }), ON), 'gap');
});
test('summary: excluded items leave the total and 100% means everything', () => {
  const r = RR.newRenewal({ client: 'A', renewalDate: '2027-02-14', questions: [{ question: '1' }, { question: '2' }, { question: '3' }] });
  Object.assign(r.items[0], { answer: 'yes', evidence: [ev()] });
  Object.assign(r.items[1], { answer: 'na', notes: 'reason' });
  Object.assign(r.items[2], { answer: 'no' });
  let s = RR.summary(r, ON);
  assert.equal(s.percent, 50); assert.equal(s.daysLeft, 30); assert.equal(s.untracked, 1);
  r.risks.push(RR.newRisk(r.items[2]));
  s = RR.summary(r, ON);
  assert.equal(s.untracked, 0); assert.equal(s.riskIssues, 1);
  assert.equal(RR.summary({ items: [], risks: [], renewalDate: '' }, ON).percent, 0);
});
test('risk: levels and what each response requires', () => {
  assert.deepEqual([4, 5, 9, 10, 16, 20].map(RR.level), ['Low', 'Moderate', 'Moderate', 'High', 'High', 'Critical']);
  const r = RR.newRisk(item({ owner: 'Sam' }));
  assert.deepEqual(RR.riskIssues(r, ON), ['Choose a response']);
  Object.assign(r, { response: 'accept', due: '2027-06-01' });
  assert.deepEqual(RR.riskIssues(r, ON), ['Record who accepted it']);
  Object.assign(r, { response: 'mitigate', action: 'Fix', due: '2027-01-14', residualImpact: 5 });
  assert.deepEqual(RR.riskIssues(r, ON), ['Date has passed', 'Residual is higher than inherent']);
  r.closed = true;
  assert.deepEqual(RR.riskIssues(r, ON), []);
});
test('roll forward: answers reset, open risks stay linked, original untouched', () => {
  const old = RR.sampleRenewal(ON);
  old.risks.push(Object.assign(RR.newRisk(null), { closed: true }));
  const before = plain(old);
  const next = RR.rollForward(old, '2028-03-01');
  assert.ok(next.items.every((i) => i.answer === 'unanswered'));
  assert.equal(next.items[0].priorAnswer, 'yes');
  assert.equal(next.risks.length, 1);
  assert.equal(next.items.find((i) => i.id === next.risks[0].itemId).ref, 'IAM-2');
  next.items[0].evidence[0].title = 'changed';
  assert.deepEqual(plain(old), before);
});
test('backup: survives a round trip', () => {
  const data = { version: 1, renewals: [RR.sampleRenewal(ON)] };
  const back = RR.sanitize(plain(data));
  assert.deepEqual(RR.summary(back.renewals[0], ON), RR.summary(data.renewals[0], ON));
  assert.equal(back.renewals[0].items.find((i) => i.id === back.renewals[0].risks[0].itemId).ref, 'IAM-2');
});
test('backup: hostile or broken input is cleaned or refused', () => {
  assert.throws(() => RR.sanitize({ hello: 1 }));
  assert.throws(() => RR.sanitize({ version: 99, renewals: [] }));
  const out = RR.sanitize({ version: 1, renewals: [null, { client: 5, evil: 1, items: [{ question: 'Q', answer: 'constructor', evidence: [{ title: 'x', validDays: -4, collected: 'soon' }] }], risks: [{ likelihood: 99 }] }] });
  const r = out.renewals[0];
  assert.equal(out.renewals.length, 1); assert.equal(r.evil, undefined); assert.equal(r.client, 'Unnamed client');
  assert.equal(r.items[0].answer, 'unanswered'); assert.equal(r.items[0].evidence[0].validDays, 365); assert.equal(r.risks[0].likelihood, 3);
});
test('csv: quotes, commas, line breaks and errors', () => {
  const q = RR.questionsFromCsv('\uFEFFRef,Question\r\n1,"MFA, on ""all"" mail?\nYes/No"\r\n\r\n2,Backups?');
  assert.equal(q.length, 2); assert.equal(q[0].question, 'MFA, on "all" mail?\nYes/No'); assert.equal(q[1].ref, '2');
  assert.throws(() => RR.questionsFromCsv('a,b\n1,2'), /column/);
  assert.throws(() => RR.questionsFromCsv('question\n"open'), /quote/);
});
test('csv export: formulas are neutralized', () => {
  assert.equal(RR.toCsv([['=1+1', '@x', ' -2', 'ok']]), "'=1+1,'@x,' -2,ok\r\n");
});
test('answer pack: leaves out internal details and stale proof', () => {
  const r = RR.sampleRenewal(ON);
  r.items[0].notes = 'INTERNAL';
  const text = RR.toCsv(RR.answerPackRows(r, ON));
  assert.ok(!text.includes('INTERNAL') && !text.includes('Evidence folder') && !text.includes('Restore test record'));
  assert.ok(text.includes('Conditional access export'));
});
test('library: refs are unique and every entry is complete', () => {
  assert.equal(new Set(RR.CONTROLS.map((c) => c.ref)).size, RR.CONTROLS.length);
  assert.ok(RR.CONTROLS.every((c) => c.question && c.proof && c.risk && c.category));
});
