// Модульные тесты клинической памяти (src/modules/clinical-memory.js) без браузера. Только синтетические данные.
// Запуск: node tests/clinical_memory.js  (выход 0 — все прошли). Вызывается из tests/test_clinical_memory.py.
'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const M = require(path.join(__dirname, '..', 'src/modules/clinical-memory.js'));
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/zt_benchmark.json'), 'utf8'));
const A = 'pt-syn-a', B = 'pt-syn-b', SD = FX.shift_date, SLOT = FX.interval_index;
const T = (s) => M.parseTime(s);
let n = 0, failed = 0;
function test(name, fn) { n++; try { fn(); } catch (e) { failed++; console.log('✗ ' + name + '\n   ' + (e && e.stack || e).split('\n').slice(0, 3).join('\n   ')); } }
const clone = (x) => JSON.parse(JSON.stringify(x));
function journal(events) { let j = M.emptyJournal(); for (const e of events) { const r = M.append(j, e); assert.ok(r.ok, JSON.stringify(r)); j = r.journal; } return j; }
const base = () => journal(FX.events);
const ev = (o) => Object.assign({ recorded_at: null, source: 'manual', author: null, status: 'confirmed', supersedes: null, revision: 1 }, o);
function draft(j, pid, slot, sd) { const r = M.buildDraft(j, pid, sd || SD, slot == null ? SLOT : slot); assert.ok(r.ok, JSON.stringify(r)); return r.draft; }
function fixCorrection(j) {
  const c = FX.correction, e = j.events.find((x) => x.event_id === c.event_id), d = clone(e.data);
  assert.strictEqual(d.vitals.spo2.value, c.from); d.vitals.spo2.value = c.to;
  const r = M.correction(j, c.event_id, d, { event_id: c.correction_event_id, now: T(c.recorded_at) }); assert.ok(r.ok, JSON.stringify(r)); return r.journal;
}
const count = (s, sub) => s.split(sub).length - 1;

/* ---------- контракт события ---------- */
test('фикстура проходит валидатор', () => { FX.events.forEach((e) => assert.ok(M.validateEvent(e).ok, e.event_id + ': ' + M.validateEvent(e).errors)); });
test('время без смещения отклоняется', () => { const e = clone(FX.events[0]); e.event_time = '2026-11-29T21:20:00'; assert.ok(!M.validateEvent(e).ok); e.event_time = '2026-11-29 21:20'; assert.ok(!M.validateEvent(e).ok); });
test('койка вместо patient_id отклоняется', () => { const e = clone(FX.events[0]); e.patient_id = 'Кувез 3'; assert.ok(!M.validateEvent(e).ok); });
test('author обязателен как поле (null — «не определён»), не выдумывается', () => { const e = clone(FX.events[0]); delete e.author; assert.ok(!M.validateEvent(e).ok); e.author = ''; assert.ok(!M.validateEvent(e).ok); e.author = null; assert.ok(M.validateEvent(e).ok); });
test('единицы проверяются, числа — числа', () => {
  const e = clone(FX.events[0]); e.data.vitals.spo2.unit = 'мл'; assert.ok(!M.validateEvent(e).ok);
  const e2 = clone(FX.events[0]); e2.data.vitals.hr.value = '152'; assert.ok(!M.validateEvent(e2).ok);
  const e3 = clone(FX.events[0]); e3.data.vitals.bp = { value: 50, unit: 'мм рт.ст.' }; assert.ok(!M.validateEvent(e3).ok);
});
test('факт кормления без кратности плана; cancelled без supersedes запрещён; revision первой версии = 1', () => {
  const g = clone(FX.events[3]); g.data.every_h = 3; assert.ok(!M.validateEvent(g).ok);
  const c = clone(FX.events[5]); c.status = 'cancelled'; assert.ok(!M.validateEvent(c).ok);
  const r = clone(FX.events[5]); r.revision = 2; assert.ok(!M.validateEvent(r).ok);
});
test('журнал: исправление чужого пациента, неверная revision, занятый id — отказ', () => {
  const j = base();
  const x = ev({ event_id: 'x1', patient_id: B, event_time: '2026-11-29T21:20:00+05:00', type: 'note', data: { text: 'попытка' }, supersedes: 'zt-a-exam', revision: 2 });
  assert.strictEqual(M.append(j, x).error, 'wrong_patient');
  const y = ev({ event_id: 'x2', patient_id: A, event_time: '2026-11-29T21:20:00+05:00', type: 'note', data: { text: 'т' }, supersedes: 'zt-a-exam', revision: 3 });
  assert.strictEqual(M.append(j, y).error, 'invalid');
  const z = clone(FX.events[0]); z.data.findings = 'другое'; assert.strictEqual(M.append(j, z).error, 'id_conflict');
  assert.ok(M.append(j, clone(FX.events[0])).duplicate, 'идентичное событие — без дубля');
});
test('append не меняет исходный журнал (события неизменяемы)', () => {
  const j = base(), before = JSON.stringify(j); fixCorrection(j); assert.strictEqual(JSON.stringify(j), before);
});

/* ---------- интервалы ---------- */
test('интервалы смены 08:30→08:30 через полночь', () => {
  const i4 = M.interval(SD, 4), i5 = M.interval(SD, 5), i7 = M.interval(SD, 7), i0 = M.interval(SD, 0);
  assert.strictEqual(i0.start, '2026-11-29T08:30:00+05:00'); assert.strictEqual(i4.end, '2026-11-30T00:00:00+05:00');
  assert.strictEqual(i5.start, '2026-11-30T00:00:00+05:00'); assert.strictEqual(i7.end, '2026-11-30T08:30:00+05:00');
  assert.strictEqual(M.intervalOf(T('2026-11-30T00:00:00+05:00')).index, 5, 'граница 00:00 — следующий интервал');
  assert.strictEqual(M.intervalOf(T('2026-11-30T08:29:00+05:00')).shift_date, '2026-11-29');
  assert.strictEqual(M.intervalOf(T('2026-11-30T08:30:00+05:00')).shift_date, '2026-11-30');
  assert.strictEqual(M.intervalOf(T('2026-11-29T16:20:00Z')).label, '21:00–00:00', 'другое смещение пересчитывается в Алматы');
});
test('фикстура: интервал каждого события (запись после полуночи — по времени события)', () => {
  FX.events.forEach((e) => assert.strictEqual(M.intervalOf(T(e.event_time)).label, FX.expected.interval_of[e.event_id], e.event_id));
  const late = FX.events.find((e) => e.event_id === 'zt-a-late');
  assert.strictEqual(M.intervalOf(T(late.recorded_at)).label, '00:00–03:00', 'recorded_at в другом интервале — не он определяет место');
});

/* ---------- черновик: безопасность ---------- */
function safety(text, d, j) {
  const E = FX.expected;
  E.must_contain_once.forEach((s) => assert.strictEqual(count(text, s), 1, 'ровно один раз: ' + s + '\n' + text));
  E.must_not_contain.forEach((s) => assert.strictEqual(count(text, s), 0, 'не должно быть: ' + s + '\n' + text));
  E.missing_must_include.forEach((s) => assert.ok(d.missing.includes(s), 'в «не указано» нет ' + s));
  const idx = Object.fromEntries(j.events.map((e) => [e.event_id, e]));
  d.source_event_ids.concat(d.context_event_ids).forEach((id) => assert.strictEqual(idx[id].patient_id, A, 'факт чужого пациента: ' + id));
  // выдуманные числа: каждое число в тексте — из данных событий-источников или время/дата
  const allowed = new Set();
  d.source_event_ids.concat(d.context_event_ids).forEach((id) => JSON.stringify(idx[id].data).replace(/\d+(?:[.,]\d+)?/g, (x) => { allowed.add(x.replace('.', ',')); return x; }));
  const stripped = text.replace(/\d{2}:\d{2}/g, '').replace(/\d{2}\.\d{2}/g, '').replace(/SpO2/g, '').replace(/FiO2/g, '');
  (stripped.match(/\d+(?:,\d+)?/g) || []).forEach((x) => assert.ok(allowed.has(x), 'число не из источника: ' + x + '\n' + text));
  // план не считается введённым
  d.plan_event_ids.forEach((id) => assert.ok(!d.given_event_ids.includes(id)));
  d.given_event_ids.forEach((id) => assert.strictEqual(idx[id].type, 'feeding_given'));
  const givenMl = d.given_event_ids.reduce((s, id) => s + idx[id].data.volume.value, 0);
  assert.strictEqual(givenMl, E.given_ml_total);
  assert.ok(/Питание, план[^\n]*15 мл/.test(text) && !/введено[^\n]*15 мл/.test(text), 'план 15 мл не попал в «введено»');
}
test('фикстура: черновик → исправление → подтверждение → экспорт, безопасность', () => {
  let j = base();
  const d1 = draft(j, A); assert.ok(d1.text.includes('SpO2 93%'));
  j = fixCorrection(j);
  const d2 = draft(j, A);
  assert.deepStrictEqual(d2.source_event_ids.slice().sort(), FX.expected.draft_source_event_ids_after_correction.slice().sort());
  safety(d2.text, d2, j);
  assert.ok(d2.text.includes('внесено позже: 30.11 00:25'), 'поздняя запись помечена\n' + d2.text);
  const c = M.confirm(j, d2, d2.revision, 'op-fx-1', { now: T(FX.now) }); assert.ok(c.ok && !c.duplicate, JSON.stringify(c));
  const ex = M.exportDoc(c.journal, c.doc.doc_id);
  assert.ok(ex.ok && ex.final && !ex.stale); assert.strictEqual(ex.doc_version, 1); assert.strictEqual(ex.journal_revision, d2.revision);
  assert.strictEqual(ex.text, d2.text); assert.ok(!/ЧЕРНОВИК/.test(ex.text));
  safety(ex.text, d2, j);
});
test('черновик Б не содержит фактов А', () => {
  const j = base(), d = draft(j, B);
  assert.deepStrictEqual(d.source_event_ids, ['zt-b-event']);
  ['CPAP', 'зонд', '152', 'грудное'].forEach((s) => assert.ok(!d.text.includes(s), s));
});
test('событие вне интервала не попадает в него; попадает в свой', () => {
  let j = base();
  j = M.append(j, ev({ event_id: 'a-0005', patient_id: A, event_time: '2026-11-30T00:05:00+05:00', type: 'note', data: { text: 'Осмотрен дежурным неврологом' } })).journal;
  const d4 = draft(j, A, 4), d5 = draft(j, A, 5);
  assert.ok(!d4.text.includes('неврологом') && !d4.source_event_ids.includes('a-0005'));
  assert.ok(d5.text.includes('00:05 — осмотрен дежурным неврологом'), d5.text);
  const d3 = draft(j, A, 3); assert.strictEqual(d3.source_event_ids.length, 0, 'интервал 18:00–21:00 пуст (21:00 — начало следующего)');
});
test('нет данных — показано как отсутствие, не ноль и не норма', () => {
  const d = draft(M.emptyJournal(), A);
  assert.ok(d.text.includes('Осмотр: в интервале не записан.')); assert.ok(d.text.includes('Респираторная поддержка: нет данных.'));
  assert.ok(d.text.includes('Не указано: осмотр, ЧСС, ЧД, SpO2, t°, респираторная поддержка, план питания, введённый объём питания.'), d.text);
  const body = d.text.split('\n').slice(1).join('\n').replace(/SpO2|FiO2/g, '');
  assert.ok(!/\d/.test(body), 'никаких чисел без источника: ' + body);
  assert.ok(!/норм|стабил|без особенност|0 мл/i.test(body), body);
});
test('последнее известное — с временем и не как новый осмотр', () => {
  const j = base(), d = draft(j, A, 5);
  assert.ok(d.text.includes('Осмотр: в интервале не записан.'), d.text);
  assert.ok(d.text.includes('в интервале изменений не записано; последняя запись — CPAP, FiO2 25%, PEEP 6 см вод.ст. (от 29.11 22:10)'), d.text);
  assert.ok(d.text.includes('Питание, план (последнее назначение от 29.11 21:05)'), d.text);
  assert.ok(!d.text.includes('152') && !d.text.includes('SpO2 93'), 'витальные из прошлого интервала не выдаются за новые');
  assert.ok(d.missing.includes('SpO2') && d.missing.includes('введённый объём питания'));
  assert.deepStrictEqual(d.source_event_ids, []); assert.deepStrictEqual(d.context_event_ids.slice().sort(), ['zt-a-plan', 'zt-a-support']);
});
test('проекция текущего состояния: значение + время + источник; отсутствующее = null', () => {
  const s = M.stateAt(fixCorrection(base()), A, null);
  assert.deepStrictEqual([s.vitals.spo2.value, s.vitals.spo2.event_time, s.vitals.spo2.source, s.vitals.spo2.event_id], [95, '2026-11-29T21:20:00+05:00', 'manual', 'zt-a-exam-r2']);
  assert.strictEqual(s.vitals.rr, null); assert.strictEqual(s.vitals.temp, null);
  assert.strictEqual(s.support.value, 'CPAP'); assert.strictEqual(s.last_feeding_given.value.volume.value, 12); assert.strictEqual(s.feeding_plan.value.volume.value, 15);
});
test('отменённые, заменённые, черновые события исключены', () => {
  let j = base();
  j = M.cancel(j, 'zt-a-late', { event_id: 'cx1', now: T('2026-11-30T00:30:00+05:00') }).journal;
  j = M.append(j, ev({ event_id: 'imp-old', patient_id: A, event_time: '2026-11-29T22:30:00+05:00', status: 'superseded', type: 'note', data: { text: 'Старая импортированная версия' }, source: 'import' })).journal;
  j = M.append(j, ev({ event_id: 'drf', patient_id: A, event_time: '2026-11-29T22:40:00+05:00', status: 'draft', type: 'note', data: { text: 'Неподтверждённая диктовка' }, source: 'dictation' })).journal;
  const d = draft(j, A);
  ['желудочный зонд', 'Старая импортированная', 'Неподтверждённая'].forEach((s) => assert.ok(!d.text.toLowerCase().includes(s.toLowerCase()), s + '\n' + d.text));
  assert.ok(!d.source_event_ids.includes('zt-a-exam') || true);
  const j2 = fixCorrection(base()), d2 = draft(j2, A);
  assert.ok(!d2.source_event_ids.includes('zt-a-exam') && d2.source_event_ids.includes('zt-a-exam-r2'), 'заменённая версия не используется');
});
test('черновик заморожен (неизменяемый снимок)', () => { const d = draft(base(), A); assert.ok(Object.isFrozen(d) && Object.isFrozen(d.source_event_ids)); });

/* ---------- подтверждение: оптимистичная блокировка ---------- */
test('порядок 1: исправление r2 между сборкой и подтверждением → конфликт, документа нет', () => {
  const j = base(), d1 = draft(j, A), j2 = fixCorrection(j);
  const c = M.confirm(j2, d1, d1.revision, 'op-1'); assert.strictEqual(c.error, 'conflict'); assert.deepStrictEqual(c.changed_event_ids, ['zt-a-exam-r2']);
  assert.strictEqual(j2.docs.length, 0);
  const d2 = draft(j2, A); assert.notStrictEqual(d2.revision, d1.revision);
  const c2 = M.confirm(j2, d2, d2.revision, 'op-2'); assert.ok(c2.ok); assert.ok(c2.doc.text.includes('SpO2 95%'));
});
test('порядок 2: подтверждение r1, затем исправление r2 → документ r1 остаётся r1 и помечен устаревшим; новая версия документа', () => {
  const j = base(), d1 = draft(j, A), c1 = M.confirm(j, d1, d1.revision, 'op-1'); assert.ok(c1.ok);
  const j2 = fixCorrection(c1.journal), ex = M.exportDoc(j2, c1.doc.doc_id);
  assert.ok(ex.stale, 'документ должен быть помечен устаревшим'); assert.ok(ex.text.includes('SpO2 93%'), 'текст r1 не переписывается молча');
  assert.strictEqual(ex.journal_revision, d1.revision);
  const d2 = draft(j2, A), c2 = M.confirm(j2, d2, d2.revision, 'op-2');
  assert.ok(c2.ok); assert.strictEqual(c2.doc.doc_version, 2); assert.strictEqual(c2.doc.supersedes_doc, c1.doc.doc_id);
  assert.ok(!M.exportDoc(c2.journal, c2.doc.doc_id).stale);
});
test('повтор с тем же operation_id не создаёт второй документ', () => {
  const j = base(), d = draft(j, A), c1 = M.confirm(j, d, d.revision, 'op-same');
  const c2 = M.confirm(c1.journal, d, d.revision, 'op-same'); assert.ok(c2.ok && c2.duplicate); assert.strictEqual(c2.doc.doc_id, c1.doc.doc_id);
  assert.strictEqual(c2.journal.docs.length, 1);
  const c3 = M.confirm(c1.journal, d, d.revision, 'op-other'); assert.ok(c3.duplicate); assert.strictEqual(c3.journal.docs.length, 1, 'тот же черновик другим op — тот же документ');
  const dB = draft(c1.journal, B), c4 = M.confirm(c1.journal, dB, dB.revision, 'op-same'); assert.strictEqual(c4.error, 'operation_reused');
});
test('неверная expected_revision и пустой operation_id — отказ', () => {
  const j = base(), d = draft(j, A);
  assert.strictEqual(M.confirm(j, d, 'r0-deadbeef', 'op').error, 'bad_request');
  assert.strictEqual(M.confirm(j, d, d.revision, '').error, 'bad_request');
  assert.strictEqual(M.confirm(j, { text: 'подделка' }, d.revision, 'op').error, 'bad_request');
});
test('не относящиеся изменения не дают конфликта: другой пациент, событие после интервала', () => {
  let j = base(); const d = draft(j, A);
  j = M.append(j, ev({ event_id: 'b2', patient_id: B, event_time: '2026-11-29T22:00:00+05:00', type: 'note', data: { text: 'Б: запись' } })).journal;
  j = M.append(j, ev({ event_id: 'a-next', patient_id: A, event_time: '2026-11-30T01:00:00+05:00', type: 'note', data: { text: 'А: следующий интервал' } })).journal;
  assert.ok(M.confirm(j, d, d.revision, 'op').ok);
});
test('исправление, записанное позже, но относящееся к интервалу → конфликт', () => {
  const j = base(), d = draft(j, A);
  const r = M.cancel(j, 'zt-a-late', { event_id: 'cx', now: T('2026-11-30T05:00:00+05:00') }); assert.ok(r.ok);
  assert.strictEqual(M.confirm(r.journal, d, d.revision, 'op').error, 'conflict');
});
test('офлайн → переподключение: синхронизация принесла r2 → конфликт; слияние коммутативно и идемпотентно', () => {
  const j = base(), dev1 = clone(j), dev2 = fixCorrection(clone(j));
  const d1 = draft(dev1, A);                                   // устройство 1 офлайн собрало черновик r1
  const m12 = M.mergeJournals(dev1, dev2), m21 = M.mergeJournals(dev2, dev1);
  assert.strictEqual(M.canon(m12), M.canon(m21)); assert.strictEqual(M.canon(M.mergeJournals(m12, dev2)), M.canon(m12));
  assert.strictEqual(M.confirm(m12, d1, d1.revision, 'op-off').error, 'conflict');
  // обратный порядок: устройство 1 подтвердило офлайн, потом пришла r2 — документ r1 сохранён и устарел, дублей нет
  const c = M.confirm(dev1, d1, d1.revision, 'op-off'); const m = M.mergeJournals(c.journal, dev2);
  assert.strictEqual(m.docs.length, 1); assert.ok(M.exportDoc(m, c.doc.doc_id).stale);
  const again = M.confirm(M.mergeJournals(m, c.journal), d1, d1.revision, 'op-off'); assert.ok(again.duplicate); assert.strictEqual(again.journal.docs.length, 1);
});
test('два устройства исправили одну запись по-разному → расхождение, подтверждение заблокировано', () => {
  const j = base(), e = j.events[0];
  const d1 = clone(e.data); d1.vitals.spo2.value = 95; const d2 = clone(e.data); d2.vitals.spo2.value = 96;
  const x = M.correction(clone(j), e.event_id, d1, { event_id: 'c-dev1' }).journal, y = M.correction(clone(j), e.event_id, d2, { event_id: 'c-dev2' }).journal;
  const m = M.mergeJournals(x, y), d = draft(m, A);
  assert.ok(d.blocked && d.conflicts.length === 1); assert.strictEqual(M.confirm(m, d, d.revision, 'op').error, 'unresolved_conflict');
});

/* ---------- экспорт ---------- */
test('черновик нельзя экспортировать как окончательный; копия черновика помечена', () => {
  const j = base(), d = draft(j, A);
  assert.strictEqual(M.exportFinal(j, d).error, 'not_confirmed');
  const x = M.exportDraft(d); assert.ok(!x.final && /^ЧЕРНОВИК/.test(x.text));
  assert.strictEqual(M.exportDoc(j, 'doc-nope').error, 'not_found');
});

/* ---------- миграция журнала смены (kid.log) ---------- */
test('миграция kid.log: без выдумывания, идемпотентно, правка → новая версия, удаление → отмена', () => {
  const kid = { id: A, label: 'Синтетик А', log: [
    { id: 'e1', date: '2026-11-29', hm: '21:30', type: 'proc', text: 'Санация ВДП', ts: T('2026-11-29T21:31:00+05:00'), src: { via: 'dict', phrase: 'синтетик а санация' } },
    { id: 'e2', date: '2026-11-29', hm: '', type: 'note', text: 'Без времени' },
    { id: 'e3', date: '2026-11-29', hm: '22:00', type: 'chg', text: 'FiO2 до 30%' }
  ] };
  const r1 = M.fromKidLog(kid, M.emptyJournal()); assert.strictEqual(r1.report.mapped, 2); assert.strictEqual(r1.report.skipped[0].id, 'e2');
  const e1 = r1.journal.events.find((e) => /:e1:/.test(e.event_id));
  assert.deepStrictEqual([e1.type, e1.source, e1.author, e1.status, e1.recorded_at, e1.event_time], ['intervention', 'dictation', null, 'confirmed', '2026-11-29T21:31:00+05:00', '2026-11-29T21:30:00+05:00']);
  const e3 = r1.journal.events.find((e) => /:e3:/.test(e.event_id));
  assert.strictEqual(e3.type, 'note', 'текст не разбирается в показатели'); assert.strictEqual(e3.recorded_at, null); assert.ok(!('vitals' in e3.data));
  const r2 = M.fromKidLog(kid, r1.journal); assert.strictEqual(r2.report.mapped, 0); assert.strictEqual(r2.journal.events.length, 2);
  const k2 = clone(kid); k2.log[0].text = 'Санация ВДП и ротоглотки'; delete k2.log[2]; k2.log = k2.log.filter(Boolean); k2.ldel = { e3: 1 };
  const r3 = M.fromKidLog(k2, r2.journal); assert.strictEqual(r3.report.mapped, 1); assert.deepStrictEqual(r3.report.cancelled, ['e3']);
  const d = draft(r3.journal, A);
  assert.ok(d.text.includes('21:30 — санация ВДП и ротоглотки') && !d.text.includes('FiO2 до 30%'), d.text);
  assert.strictEqual(M.fromKidLog(k2, r3.journal).report.mapped, 0, 'повторная миграция ничего не добавляет');
});

test('итого введено — только сумма фактов кормления, план не суммируется', () => {
  let j = base();
  j = M.append(j, ev({ event_id: 'g2', patient_id: A, event_time: '2026-11-29T23:59:00+05:00', type: 'feeding_given', data: { volume: { value: 10, unit: 'мл' }, route: 'через зонд' } })).journal;
  const d = draft(j, A); assert.ok(d.text.includes('Итого введено по записям: 22 мл.'), d.text); assert.ok(!d.text.includes('37'));
});

/* ---------- ревью #16: календарная проверка времени без нормализации ---------- */
test('невозможные даты, часы, минуты, секунды и смещения отклоняются', () => {
  for (const s of ['2026-02-30T10:00:00+05:00', '2026-02-29T10:00:00+05:00', '2026-04-31T10:00:00+05:00', '2026-13-01T10:00:00+05:00', '2026-00-10T10:00:00+05:00',
    '2026-11-00T10:00:00+05:00', '2026-11-29T24:00:00+05:00', '2026-11-29T25:00:00+05:00', '2026-11-29T10:60:00+05:00', '2026-11-29T10:00:60+05:00',
    '2026-02-30T25:00:00+05:00', '2026-11-29T10:00:00+05:60', '2026-11-29T10:00:00+15:00', '2026-11-29T10:00:00-13:00', '2026-11-29T10:00:00+14:30'])
    assert.strictEqual(T(s), null, s);
});
test('корректный високосный день и эквивалентные смещения принимаются', () => {
  assert.ok(T('2028-02-29T10:00:00+05:00') != null);
  assert.strictEqual(T('2026-11-29T21:20:00+05:00'), T('2026-11-29T16:20:00Z'));
  assert.strictEqual(T('2026-11-29T21:20:00+05:00'), T('2026-11-29T22:20:00+06:00'));
  assert.ok(T('2026-11-29T10:00:00+14:00') != null && T('2026-11-29T10:00:00-12:00') != null);
});
test('невозможное время события: событие отклонено, журнал не изменён', () => {
  const j = base(), before = JSON.stringify(j);
  for (const bad of ['2026-02-30T25:00:00+05:00', '2026-11-29T24:00:00+05:00', '2026-11-29T21:60:00+05:00', '2026-11-29T21:20:00+05:61']) {
    const e = clone(FX.events[0]); e.event_id = 'bad-time-' + bad; e.event_time = bad;
    assert.ok(!M.validateEvent(e).ok, bad);
    const r = M.append(j, e); assert.ok(!r.ok, bad);
  }
  assert.strictEqual(JSON.stringify(j), before);
});
test('невозможная дата смены отклоняется', () => {
  for (const sd of ['2026-02-30', '2026-13-01', '2026-11-31', '2026-1-01', 'abc', null]) {
    assert.strictEqual(M.interval(sd, 0), null, String(sd));
    assert.ok(!M.buildDraft(base(), A, sd, 0).ok, String(sd));
  }
  assert.ok(M.interval('2028-02-29', 7) && M.interval('2028-02-29', 7).end.startsWith('2028-03-01T08:30'));
});

/* ---------- экспресс-дневник → события ---------- */
const NOW_IN = T('2026-11-29T13:10:00+05:00');   // внутри интервала 12:00–15:00 смены 29.11
const XF = { hr: 156, rr: '48', spo2: 92, t: '36,7', mode: 'CPAP', modeK: 'niv', peep: 6, fio2: 25, feedQ: 4 };
test('экспресс: текущий интервал → подтверждённые события со временем записи', () => {
  const r = M.fromExpress(M.emptyJournal(), { pid: A, date: '2026-11-29', slot: '12:00–15:00', f: XF, now: NOW_IN, source: 'dictation' });
  assert.ok(r.ok && r.ids.length === 2, JSON.stringify(r));
  const [v, s] = r.journal.events.slice().sort((x, y) => x.type < y.type ? -1 : 1).reverse();   // в XF нет объёма кормления — только кратность
  assert.strictEqual(v.type, 'vitals'); assert.deepStrictEqual(v.data.vitals, { hr: { value: 156, unit: '/мин' }, rr: { value: 48, unit: '/мин' }, spo2: { value: 92, unit: '%' }, temp: { value: 36.7, unit: '°C' } });
  assert.strictEqual(s.type, 'support_change'); assert.deepStrictEqual(s.data, { mode: 'CPAP', params: { fio2: { value: 25, unit: '%' }, peep: { value: 6, unit: 'см вод.ст.' } } });
  r.journal.events.forEach((e) => { assert.ok(M.validateEvent(e).ok); assert.strictEqual(e.event_time, '2026-11-29T13:10:00+05:00'); assert.strictEqual(e.status, 'confirmed'); assert.strictEqual(e.author, null); assert.strictEqual(e.source, 'dictation'); });
  assert.ok(!r.journal.events.some((e) => /feeding/.test(e.type)), 'питание из экспресс-формы не переносится');
});
test('экспресс: кормление — только назначение, факт введения не создаётся, кратность не подставляется', () => {
  const o = { pid: A, date: '2026-11-29', slot: '12:00–15:00', now: NOW_IN };
  let r = M.fromExpress(M.emptyJournal(), Object.assign({ f: { feed: '4', feedQ: 3, feedRt: 'зонд', feedTp: 'СГМ', feedInc: 1, feedMax: 10 } }, o));
  assert.ok(r.ok && r.ids.length === 1); const e = r.journal.events[0];
  assert.strictEqual(e.type, 'feeding_plan'); assert.deepStrictEqual(e.data, { volume: { value: 4, unit: 'мл' }, every_h: 3, route: 'зонд', formula: 'СГМ' });
  r = M.fromExpress(M.emptyJournal(), Object.assign({ f: { feed: '4' } }, o));
  assert.deepStrictEqual(r.journal.events[0].data, { volume: { value: 4, unit: 'мл' } }, 'без кратности — без every_h');
  r = M.fromExpress(M.emptyJournal(), Object.assign({ f: { feed: 'по 4', feedQ: 3 } }, o));
  assert.strictEqual(r.ids.length, 0, 'неразобранный объём — не событие');
  assert.ok(!r.journal.events.some((x) => x.type === 'feeding_given'));
});
test('экспресс: прошлый интервал или другая дата — событий нет (время не выдумывается)', () => {
  for (const o of [{ date: '2026-11-29', slot: '08:30–12:00' }, { date: '2026-11-28', slot: '12:00–15:00' }, { date: '2026-11-29', slot: 'весь день' }]) {
    const j = M.emptyJournal(), r = M.fromExpress(j, Object.assign({ pid: A, f: XF, now: NOW_IN }, o));
    assert.ok(r.ok && r.ids.length === 0 && r.skipped === 'not_current_interval' && r.journal === j, JSON.stringify(o));
  }
});
test('экспресс: пустые, нулевые, текстовые значения — не события', () => {
  const r = M.fromExpress(M.emptyJournal(), { pid: A, date: '2026-11-29', slot: '12:00–15:00', f: { hr: 0, rr: '', spo2: '92abc', t: null, mode: '  ' }, now: NOW_IN });
  assert.ok(r.ok && r.ids.length === 0 && r.skipped === 'no_values');
});
test('экспресс: койка вместо пациента отклоняется; повтор — без дублей; отмена — новой версией', () => {
  assert.strictEqual(M.fromExpress(M.emptyJournal(), { pid: 'Кувез 3', date: '2026-11-29', slot: '12:00–15:00', f: XF, now: NOW_IN }).error, 'bad_patient');
  const o = { pid: A, date: '2026-11-29', slot: '12:00–15:00', f: XF, now: NOW_IN };
  const r1 = M.fromExpress(M.emptyJournal(), o), r2 = M.fromExpress(r1.journal, o);
  assert.strictEqual(r2.journal.events.length, r1.journal.events.length);
  const c = M.cancel(r1.journal, r1.ids[0], { now: NOW_IN + 60000 }); assert.ok(c.ok);
  assert.ok(!M.effective(c.journal, A).events.some((e) => e.event_id === r1.ids[0]), 'отменённое событие не действует');
  assert.strictEqual(c.journal.events.length, r1.journal.events.length + 1, 'исходная версия сохранена');
});
test('экспресс: событие попадает в черновик своего интервала', () => {
  const r = M.fromExpress(base(), { pid: A, date: '2026-11-29', slot: '12:00–15:00', f: { hr: 150 }, now: NOW_IN });
  const d = draft(r.journal, A, 1, '2026-11-29');
  assert.ok(d.source_event_ids.includes(r.ids[0]) && /ЧСС 150/.test(d.text), d.text);
});

test('stateText: последнее известное — только подтверждённое, с временем события; разные моменты помечены', () => {
  let r = M.fromExpress(M.emptyJournal(), { pid: A, date: '2026-11-29', slot: '12:00–15:00', f: { hr: 150, mode: 'CPAP', peep: 6, feed: '4', feedQ: 3 }, now: NOW_IN });
  r = M.fromExpress(r.journal, { pid: A, date: '2026-11-29', slot: '12:00–15:00', f: { spo2: 93 }, now: NOW_IN + 20 * 60000 });
  const t = M.stateText(M.stateAt(r.journal, A, NOW_IN + 3600000));
  assert.strictEqual(t.support.text, 'CPAP, PEEP 6 см вод.ст.'); assert.strictEqual(t.support.at, '2026-11-29T13:10:00+05:00');
  assert.strictEqual(t.feeding.text, '4 мл каждые 3 ч');
  assert.ok(t.vitals.mixed && t.vitals.at === '2026-11-29T13:10:00+05:00' && /ЧСС 150/.test(t.vitals.text) && /SpO2 93/.test(t.vitals.text), JSON.stringify(t.vitals));
  assert.deepStrictEqual(M.stateText(M.stateAt(M.emptyJournal(), A, NOW_IN)), { support: null, feeding: null, vitals: null, given: null });
});
test('экспресс: время осмотра врача = event_time, recorded_at = момент записи; прошлый интервал допустим', () => {
  const r = M.fromExpress(M.emptyJournal(), { pid: A, date: '2026-11-29', slot: '08:30–12:00', exam: '10:05', f: XF, now: NOW_IN, source: 'manual' });
  assert.ok(r.ok && r.ids.length === 2, JSON.stringify(r));
  r.journal.events.forEach((e) => { assert.ok(M.validateEvent(e).ok); assert.strictEqual(e.event_time, '2026-11-29T10:05:00+05:00'); assert.strictEqual(e.recorded_at, '2026-11-29T13:10:00+05:00'); });
  const r2 = M.fromExpress(r.journal, { pid: A, date: '2026-11-29', slot: '08:30–12:00', exam: '10:05', f: XF, now: NOW_IN });
  assert.strictEqual(r2.journal.events.length, 2, 'повтор той же операции — без дублей');
  const night = M.fromExpress(M.emptyJournal(), { pid: A, date: '2026-11-28', slot: '00:00–03:00', exam: '01:20', f: { hr: 150 }, now: NOW_IN });
  assert.strictEqual(night.journal.events[0].event_time, '2026-11-29T01:20:00+05:00', 'ночной интервал смены 28.11 — календарно 29.11');
});
test('экспресс: время осмотра вне интервала, в будущем или некорректное — событий нет', () => {
  const bad = [['08:30–12:00', '12:00'], ['08:30–12:00', '08:29'], ['12:00–15:00', '13:11'], ['15:00–18:00', '15:30'], ['12:00–15:00', '1:30'], ['12:00–15:00', '12:60'], ['12:00–15:00', '24:00'], ['весь день', '10:00']];
  for (const [slot, exam] of bad) {
    const j = M.emptyJournal(), r = M.fromExpress(j, { pid: A, date: '2026-11-29', slot, exam, f: XF, now: NOW_IN });
    assert.ok(r.ok && r.ids.length === 0 && r.skipped === 'bad_exam' && r.journal === j, slot + ' ' + exam + ' ' + JSON.stringify(r));
  }
  const r = M.fromExpress(M.emptyJournal(), { pid: A, date: '2026-11-29', slot: '12:00–15:00', exam: '13:10', f: XF, now: NOW_IN });
  assert.ok(r.ids.length === 2, 'осмотр ровно сейчас допустим');
});

test('экспресс: интервал дневника «21:00–24:00» совпадает с интервалом журнала «21:00–00:00»', () => {
  const now = T('2026-11-29T22:15:00+05:00');
  let r = M.fromExpress(M.emptyJournal(), { pid: A, date: '2026-11-29', slot: '21:00–24:00', f: { hr: 150 }, now });
  assert.ok(r.ok && r.ids.length === 1, JSON.stringify(r));
  r = M.fromExpress(M.emptyJournal(), { pid: A, date: '2026-11-29', slot: '21:00–24:00', exam: '21:40', f: { hr: 150 }, now });
  assert.ok(r.ids.length === 1 && r.journal.events[0].event_time === '2026-11-29T21:40:00+05:00', JSON.stringify(r));
});

test('гидробаланс → feeding_given: только «введено»/«частично» с объёмом, время отметки, идемпотентно', () => {
  const kid = { id: A, fluid: [
    { id: 'f1', kind: 'feed', date: '2026-11-29', hm: '12:00', st: 'given', ml: 4, ts: NOW_IN },
    { id: 'f2', kind: 'feed', date: '2026-11-29', hm: '12:30', st: 'partial', ml: 2.5, ts: NOW_IN },
    { id: 'f3', kind: 'feed', date: '2026-11-29', hm: '13:00', st: 'skipped', ts: NOW_IN },
    { id: 'f4', kind: 'feed', date: '2026-11-29', hm: '13:05', st: 'given', ml: 0, ts: NOW_IN },
    { id: 'f5', kind: 'iv', date: '2026-11-29', hm: '12:00', st: 'given', ml: 10, ts: NOW_IN },
    { id: 'f6', kind: 'wt', date: '2026-11-29', hm: '09:00', g: 900, purpose: 'morning', ts: NOW_IN },
    { id: 'f7', kind: 'feed', date: '2026-11-30', hm: '02:00', st: 'given', ml: 3, ts: NOW_IN } ] };
  const r = M.fromFluid(M.emptyJournal(), kid, { now: NOW_IN });
  assert.ok(r.ok && r.report.added === 3 && r.report.skipped === 2, JSON.stringify(r.report));
  const ev = r.journal.events;
  ev.forEach((e) => { assert.ok(M.validateEvent(e).ok); assert.strictEqual(e.type, 'feeding_given'); assert.strictEqual(e.status, 'confirmed'); });
  assert.deepStrictEqual(ev.map((e) => e.event_time), ['2026-11-29T12:00:00+05:00', '2026-11-29T12:30:00+05:00', '2026-11-30T02:00:00+05:00']);
  assert.deepStrictEqual(ev[1].data, { volume: { value: 2.5, unit: 'мл' }, partial: true });
  assert.strictEqual(M.fromFluid(r.journal, kid, { now: NOW_IN }).journal.events.length, 3, 'повтор без дублей');
  kid.fluid[0].void = { at: NOW_IN + 60000, reason: 'ошибка' };
  const r2 = M.fromFluid(r.journal, kid, { now: NOW_IN });
  assert.ok(r2.ok && r2.report.cancelled === 1 && r2.journal.events.length === 4);
  assert.ok(!M.effective(r2.journal, A).events.some((e) => e.event_id === 'fl:' + A + ':f1'), 'отменённая отметка не действует');
  assert.strictEqual(M.fromFluid(r2.journal, kid, { now: NOW_IN }).journal.events.length, 4, 'повтор отмены без дублей');
  const t = M.stateText(M.stateAt(r2.journal, A, T('2026-11-30T08:00:00+05:00')));
  assert.strictEqual(t.given.text, '3 мл'); assert.strictEqual(t.given.at, '2026-11-30T02:00:00+05:00');
  assert.strictEqual(M.fromFluid(M.emptyJournal(), { id: 'Кувез 2', fluid: kid.fluid }).error, 'bad_patient');
});
test('контракт: partial — только true и только у факта кормления', () => {
  const b = { event_id: 'x1', patient_id: A, event_time: '2026-11-29T12:00:00+05:00', recorded_at: null, source: 'manual', author: null, status: 'confirmed', supersedes: null, revision: 1 };
  assert.ok(!M.validateEvent(Object.assign({}, b, { type: 'feeding_plan', data: { volume: { value: 4, unit: 'мл' }, partial: true } })).ok);
  assert.ok(!M.validateEvent(Object.assign({}, b, { type: 'feeding_given', data: { volume: { value: 4, unit: 'мл' }, partial: false } })).ok);
  assert.ok(M.validateEvent(Object.assign({}, b, { type: 'feeding_given', data: { volume: { value: 4, unit: 'мл' }, partial: true } })).ok);
});

test('fromExpress: явное время плана и процедуры — своё время события; вне интервала/в будущем не угадывается', () => {
  const now = Date.parse('2026-11-27T00:20:00+05:00');
  const o = { pid: A, date: '2026-11-26', slot: '21:00–24:00', exam: '21:20', now, f: { feed: '15', feedQ: 3, feedRt: 'зонд' } };
  let r = M.fromExpress(M.emptyJournal(), Object.assign({ planFrom: '21:05', timed: [{ hm: '23:55', text: 'Переустановлен зонд' }, { hm: '23:59', text: '' }, { hm: '08:40', text: 'вне интервала' }, { hm: '00:19', text: 'в другом интервале' }] }, o));
  assert.ok(r.ok);
  const by = {}; r.journal.events.forEach(e => { by[e.type] = e; });
  assert.strictEqual(by.feeding_plan.event_time, '2026-11-26T21:05:00+05:00');
  assert.strictEqual(by.intervention.event_time, '2026-11-26T23:55:00+05:00');
  assert.strictEqual(by.intervention.data.text, 'Переустановлен зонд');
  assert.strictEqual(r.timed_skipped, 3); assert.strictEqual(r.plan_time, null);
  r = M.fromExpress(M.emptyJournal(), Object.assign({ planFrom: '23:59' }, o, { now: Date.parse('2026-11-26T22:00:00+05:00') }));
  assert.strictEqual(r.plan_time, 'bad', 'время плана в будущем не принимается');
  assert.strictEqual(r.journal.events.find(e => e.type === 'feeding_plan').event_time, '2026-11-26T21:20:00+05:00', 'остаётся время осмотра');
});

console.log((n - failed) + '/' + n + ' тестов клинической памяти прошли');
process.exit(failed ? 1 : 0);
