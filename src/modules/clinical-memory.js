/* Клиническая память (эксперимент, P1 «Zero Typing»): единый журнал событий → проекции (текущее состояние, черновик интервала)
   → подтверждение с оптимистичной блокировкой → экспорт подтверждённой версии.
   Включается только флагом localStorage neo.exp.memory = '1'. В клиническом режиме по умолчанию выключено.
   Принципы: события неизменяемы (исправление — новая версия с supersedes); журнал — единственный источник;
   проекции и текст дневника выводятся из журнала и не хранятся как второй источник правды;
   отсутствующее показывается как отсутствующее («не указано»), а не как ноль или норма;
   последнее известное ≠ новый осмотр; план ≠ факт. Контракт: docs/event-contract.md. */
(function (root) {
  'use strict';
  var TZ_MIN = 300;                 // Asia/Almaty, +05:00
  var TZ_STR = '+05:00';
  var SOURCES = ['dictation', 'manual', 'import', 'nurse_qr'];
  var STATUSES = ['draft', 'confirmed', 'cancelled', 'superseded'];
  var TYPES = ['exam', 'vitals', 'support_change', 'feeding_plan', 'feeding_given', 'intervention', 'lab', 'note'];
  // показатели и единицы: только перечень и единицы, никаких порогов и оценок «норма/не норма»
  var VITALS = { hr: { l: 'ЧСС', u: ['/мин'] }, rr: { l: 'ЧД', u: ['/мин'] }, spo2: { l: 'SpO2', u: ['%'] }, temp: { l: 't°', u: ['°C'] } };
  var VITAL_ORDER = ['hr', 'rr', 'spo2', 'temp'];
  var SUPPORT = { fio2: { l: 'FiO2', u: ['%'] }, peep: { l: 'PEEP', u: ['см вод.ст.'] }, pip: { l: 'PIP', u: ['см вод.ст.'] }, rate: { l: 'ЧДД аппарата', u: ['/мин'] }, flow: { l: 'поток', u: ['л/мин'] } };
  var SUPPORT_ORDER = ['fio2', 'peep', 'pip', 'rate', 'flow'];
  var VOLUME_UNITS = ['мл'];
  // интервалы дневника; смена 08:30 → 08:30 следующих суток
  var SLOTS = [['08:30', '12:00'], ['12:00', '15:00'], ['15:00', '18:00'], ['18:00', '21:00'], ['21:00', '00:00'], ['00:00', '03:00'], ['03:00', '06:00'], ['06:00', '08:30']];
  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:(Z)|([+-])(\d{2}):(\d{2}))$/;
  var BED_RE = /^(кувез|койка|бокс|bed|cot)(?=$|[\s\d_#№-])/i;

  /* ---------- время ---------- */
  // Календарная проверка без нормализации: Date.UTC молча превращает 30.02 25:00 в 03.03 01:00 — такие значения отклоняем.
  function validYMD(y, mo, d) {
    if (!(y >= 1900 && y <= 2999 && mo >= 1 && mo <= 12 && d >= 1)) return false;
    var dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    return d <= dim;
  }
  function validDate(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return !!m && validYMD(+m[1], +m[2], +m[3]); }
  function parseTime(s) {
    var m = ISO_RE.exec(String(s || '')); if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], se = +(m[6] || 0);
    if (!validYMD(y, mo, d) || h > 23 || mi > 59 || se > 59) return null;
    if (!m[7]) { var oh = +m[9], om = +m[10]; if (om > 59 || oh > 14 || (oh === 14 && om > 0) || (m[8] === '-' && oh * 60 + om > 12 * 60)) return null; }   // смещения UTC−12:00…UTC+14:00
    var off = m[7] ? 0 : (m[8] === '-' ? -1 : 1) * (+m[9] * 60 + +m[10]);
    var ms = Date.UTC(y, mo - 1, d, h, mi, se) - off * 60000;
    return isNaN(ms) ? null : ms;
  }
  var pad = function (x) { return ('0' + x).slice(-2); };
  function local(ms) { var d = new Date(ms + TZ_MIN * 60000); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; }
  function isoLocal(ms) { var t = local(ms); return t.y + '-' + pad(t.mo) + '-' + pad(t.d) + 'T' + pad(t.h) + ':' + pad(t.mi) + ':' + pad(t.s) + TZ_STR; }
  function hm(ms) { var t = local(ms); return pad(t.h) + ':' + pad(t.mi); }
  function ddmm(ms) { var t = local(ms); return pad(t.d) + '.' + pad(t.mo); }
  function dateStr(ms) { var t = local(ms); return t.y + '-' + pad(t.mo) + '-' + pad(t.d); }
  function at(date, hhmm) { return parseTime(date + 'T' + hhmm + ':00' + TZ_STR); }
  function addDay(date) { return dateStr(at(date, '12:00') + 86400000); }
  /* смена, к которой относится момент: до 08:30 — смена предыдущих суток */
  function shiftOf(ms) { var d = dateStr(ms); return hm(ms) < '08:30' ? dateStr(at(d, '12:00') - 86400000) : d; }
  function interval(shiftDate, i) {
    var s = SLOTS[i]; if (!s || !validDate(shiftDate)) return null;
    var d0 = i <= 4 ? shiftDate : addDay(shiftDate), d1 = i <= 3 ? shiftDate : addDay(shiftDate);
    return { shift_date: shiftDate, index: i, label: s[0] + '–' + s[1], start: isoLocal(at(d0, s[0])), end: isoLocal(at(d1, s[1])), startMs: at(d0, s[0]), endMs: at(d1, s[1]) };
  }
  function intervalOf(ms) {
    var sd = shiftOf(ms);
    for (var i = 0; i < SLOTS.length; i++) { var iv = interval(sd, i); if (ms >= iv.startMs && ms < iv.endMs) return iv; }
    return null;
  }

  /* ---------- контракт события v1 ---------- */
  function isMeasure(x, units) { return x && typeof x === 'object' && typeof x.value === 'number' && isFinite(x.value) && typeof x.unit === 'string' && (!units || units.indexOf(x.unit) >= 0); }
  function checkMeasures(obj, spec, where, errs) {
    Object.keys(obj || {}).forEach(function (k) {
      if (!spec[k]) { errs.push(where + '.' + k + ': неизвестный показатель'); return; }
      if (!isMeasure(obj[k], spec[k].u)) errs.push(where + '.' + k + ': нужно {value:число, unit:' + spec[k].u.join('|') + '}');
    });
  }
  function validateData(type, d, errs) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) { errs.push('data: нужен объект'); return; }
    var str = function (k, req) { if (d[k] == null) { if (req) errs.push('data.' + k + ': обязательно'); } else if (typeof d[k] !== 'string' || !d[k].trim()) errs.push('data.' + k + ': нужна непустая строка'); };
    switch (type) {
      case 'exam': str('findings', true); if (d.vitals != null) checkMeasures(d.vitals, VITALS, 'data.vitals', errs); break;
      case 'vitals': if (!d.vitals || !Object.keys(d.vitals).length) errs.push('data.vitals: обязательно'); else checkMeasures(d.vitals, VITALS, 'data.vitals', errs); break;
      case 'support_change': str('mode', true); if (d.params != null) checkMeasures(d.params, SUPPORT, 'data.params', errs); break;
      case 'feeding_plan': case 'feeding_given':
        if (!isMeasure(d.volume, VOLUME_UNITS)) errs.push('data.volume: нужно {value:число, unit:мл}');
        str('route', false); str('formula', false);
        if (type === 'feeding_plan' && d.every_h != null && !(typeof d.every_h === 'number' && d.every_h > 0)) errs.push('data.every_h: нужно положительное число');
        if (type === 'feeding_given' && d.every_h != null) errs.push('data.every_h: у факта кормления нет кратности (это поле плана)');
        if (type === 'feeding_plan' && d.partial != null) errs.push('data.partial: только у факта кормления');
        if (d.partial != null && d.partial !== true) errs.push('data.partial: только true (введено частично / прервано)');
        break;
      default: str('text', true);
    }
  }
  function validateEvent(e) {
    var errs = [];
    if (!e || typeof e !== 'object') return { ok: false, errors: ['событие не объект'] };
    if (typeof e.event_id !== 'string' || !e.event_id) errs.push('event_id: обязательно');
    if (typeof e.patient_id !== 'string' || !e.patient_id) errs.push('patient_id: обязательно');
    else if (BED_RE.test(e.patient_id)) errs.push('patient_id: похоже на койку/метку — нужен устойчивый id пациента');
    if (parseTime(e.event_time) == null) errs.push('event_time: нужно ISO-время со смещением, напр. 2026-11-29T21:20:00+05:00');
    if (e.recorded_at != null && parseTime(e.recorded_at) == null) errs.push('recorded_at: нужно ISO-время со смещением или null');
    if (SOURCES.indexOf(e.source) < 0) errs.push('source: ' + SOURCES.join('|'));
    if (!('author' in e) || (e.author !== null && (typeof e.author !== 'string' || !e.author.trim()))) errs.push('author: строка или null (неизвестен — null, не выдумывать)');
    if (STATUSES.indexOf(e.status) < 0) errs.push('status: ' + STATUSES.join('|'));
    if (TYPES.indexOf(e.type) < 0) errs.push('type: ' + TYPES.join('|'));
    else validateData(e.type, e.data, errs);
    if (e.supersedes != null && (typeof e.supersedes !== 'string' || !e.supersedes)) errs.push('supersedes: id заменяемой версии или null');
    if (!(typeof e.revision === 'number' && e.revision >= 1 && Math.floor(e.revision) === e.revision)) errs.push('revision: целое ≥ 1');
    if (e.supersedes == null && e.revision !== 1 && typeof e.revision === 'number') errs.push('revision: у первой версии = 1');
    if (e.status === 'cancelled' && e.supersedes == null) errs.push('status cancelled: нужна ссылка supersedes на отменяемую версию');
    return { ok: !errs.length, errors: errs };
  }

  /* ---------- журнал ---------- */
  function emptyJournal() { return { v: 1, events: [], docs: [], ops: {}, conflicts: [] }; }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function freeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.keys(o).forEach(function (k) { freeze(o[k]); }); } return o; }
  function byId(list, key) { var m = {}; (list || []).forEach(function (x) { if (x && x[key]) m[x[key]] = x; }); return m; }
  function canon(x) {
    if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
    if (x && typeof x === 'object') return '{' + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ':' + canon(x[k]); }).join(',') + '}';
    return JSON.stringify(x);
  }
  function fnv(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); }
  function sortEvents(list) { return list.slice().sort(function (a, b) { var x = parseTime(a.event_time) - parseTime(b.event_time); return x || (a.event_id < b.event_id ? -1 : a.event_id > b.event_id ? 1 : 0); }); }

  /* Добавление: новый журнал (старый не меняется). Ошибка → {ok:false}. Проверки уровня журнала:
     id уникален; supersedes указывает на существующую версию того же пациента; revision = прежняя + 1. */
  function append(journal, ev) {
    var v = validateEvent(ev); if (!v.ok) return { ok: false, error: 'invalid', errors: v.errors };
    var j = journal || emptyJournal(), idx = byId(j.events, 'event_id'), ex = idx[ev.event_id];
    if (ex) return canon(ex) === canon(ev) ? { ok: true, journal: j, duplicate: true } : { ok: false, error: 'id_conflict', errors: ['event_id уже занят другим содержимым'] };
    if (ev.supersedes != null) {
      var t = idx[ev.supersedes];
      if (!t) return { ok: false, error: 'invalid', errors: ['supersedes: версия ' + ev.supersedes + ' не найдена'] };
      if (t.patient_id !== ev.patient_id) return { ok: false, error: 'wrong_patient', errors: ['supersedes: исправление другого пациента запрещено'] };
      if (ev.revision !== t.revision + 1) return { ok: false, error: 'invalid', errors: ['revision: ожидалось ' + (t.revision + 1)] };
    }
    var n = clone(j); n.events.push(clone(ev)); return { ok: true, journal: n };
  }
  /* Действующие события пациента: подтверждённые и не заменённые никакой версией (исправлением или отменой).
     Черновики не действуют и ничего не заменяют. Две параллельные замены одной версии — расхождение (conflict). */
  function effective(journal, pid) {
    var evs = (journal.events || []).filter(function (e) { return e.patient_id === pid; });
    var replaced = {}, by = {};
    evs.forEach(function (e) { if (e.supersedes && (e.status === 'confirmed' || e.status === 'cancelled')) { replaced[e.supersedes] = 1; (by[e.supersedes] = by[e.supersedes] || []).push(e.event_id); } });
    var conflicts = Object.keys(by).filter(function (k) { return by[k].length > 1; }).map(function (k) { return { replaced: k, versions: by[k].slice().sort() }; });
    return { events: sortEvents(evs.filter(function (e) { return e.status === 'confirmed' && !replaced[e.event_id]; })), conflicts: conflicts };
  }
  /* Ревизия, от которой зависит черновик интервала: все версии пациента со временем события до конца интервала
     плюс все версии, заменяющие их (исправление, записанное позже, всё равно меняет черновик). */
  function relevantIds(journal, pid, endMs) {
    var evs = (journal.events || []).filter(function (e) { return e.patient_id === pid; }), rel = {};
    evs.forEach(function (e) { if (parseTime(e.event_time) < endMs) rel[e.event_id] = 1; });
    for (var changed = true; changed;) { changed = false; evs.forEach(function (e) { if (!rel[e.event_id] && e.supersedes && rel[e.supersedes]) { rel[e.event_id] = 1; changed = true; } }); }
    return Object.keys(rel).sort();
  }
  function revisionOf(ids) { return 'r' + ids.length + '-' + fnv(ids.join('|')); }
  function journalRevision(journal, pid, endMs) { return revisionOf(relevantIds(journal, pid, endMs)); }

  /* ---------- проекция: текущее состояние ---------- */
  function fact(e, value, extra) { var o = { value: value, event_id: e.event_id, event_time: e.event_time, source: e.source, author: e.author }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }
  function stateAt(journal, pid, untilMs) {
    var ef = effective(journal, pid), st = { patient_id: pid, as_of: untilMs == null ? null : isoLocal(untilMs), vitals: {}, exam: null, support: null, feeding_plan: null, last_feeding_given: null, conflicts: ef.conflicts };
    VITAL_ORDER.forEach(function (k) { st.vitals[k] = null; });
    ef.events.forEach(function (e) {
      if (untilMs != null && parseTime(e.event_time) >= untilMs) return;
      var vs = (e.type === 'exam' || e.type === 'vitals') ? (e.data.vitals || {}) : {};
      Object.keys(vs).forEach(function (k) { st.vitals[k] = fact(e, vs[k].value, { unit: vs[k].unit }); });
      if (e.type === 'exam') st.exam = fact(e, e.data.findings);
      if (e.type === 'support_change') st.support = fact(e, e.data.mode, { params: clone(e.data.params || {}) });
      if (e.type === 'feeding_plan') st.feeding_plan = fact(e, clone(e.data));
      if (e.type === 'feeding_given') st.last_feeding_given = fact(e, clone(e.data));
    });
    return st;
  }

  /* Краткие строки «последнее известное» для диспетчера и передачи дежурства: только подтверждённые события, с их временем.
     Это не актуальный осмотр — вызывающий обязан подписывать строки как «последнее известное». */
  function stateText(st) {
    var out = { support: null, feeding: null, vitals: null, given: null };
    if (!st) return out;
    if (st.last_feeding_given) out.given = { text: feedText(st.last_feeding_given.value, false) + (st.last_feeding_given.value.partial ? ' (частично / прервано)' : ''), at: st.last_feeding_given.event_time };
    if (st.support) out.support = { text: supportText(st.support.value, st.support.params), at: st.support.event_time };
    if (st.feeding_plan) out.feeding = { text: feedText(st.feeding_plan.value, true), at: st.feeding_plan.event_time };
    var vs = {}, at = null, times = {};
    VITAL_ORDER.forEach(function (k) { var f = st.vitals && st.vitals[k]; if (f) { vs[k] = { value: f.value, unit: f.unit }; times[f.event_time] = 1; if (!at || parseTime(f.event_time) < parseTime(at)) at = f.event_time; } });
    // at — самое раннее из показанных (ни одно значение не старше подписи); mixed — значения из разных моментов
    if (Object.keys(vs).length) out.vitals = { text: vitalsText(vs), at: at, mixed: Object.keys(times).length > 1 };
    return out;
  }

  /* ---------- черновик интервала ---------- */
  function lowerFirst(s) { s = String(s || ''); return s.length > 1 && s.slice(1, 2) === s.slice(1, 2).toLowerCase() ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function dot(s) { s = String(s || '').trim(); return /[.!?]$/.test(s) ? s : s + '.'; }
  function num(v) { return String(v).replace('.', ','); }
  function meas(lbl, m) { return lbl + ' ' + num(m.value) + (m.unit === '%' || m.unit === '/мин' ? m.unit : ' ' + m.unit); }
  function vitalsText(vs) { return VITAL_ORDER.filter(function (k) { return vs && vs[k]; }).map(function (k) { return meas(VITALS[k].l, vs[k]); }).join(', '); }
  function supportText(mode, params) { var p = SUPPORT_ORDER.filter(function (k) { return params && params[k]; }).map(function (k) { return meas(SUPPORT[k].l, params[k]); }); return [mode].concat(p).join(', '); }
  function feedText(d, plan) {
    var s = (d.formula ? d.formula + ' ' : '') + num(d.volume.value) + ' мл';
    if (plan && d.every_h) s += ' каждые ' + num(d.every_h) + ' ч';
    if (d.route) s += ', ' + d.route;
    return s;
  }
  function when(e, iv) { var ms = parseTime(e.event_time); return hm(ms) + (dateStr(ms) !== dateStr(iv.startMs) ? ' ' + ddmm(ms) : ''); }
  function lateNote(e) { var r = parseTime(e.recorded_at), t = parseTime(e.event_time); return r != null && r - t >= 30 * 60000 ? ' (внесено позже: ' + ddmm(r) + ' ' + hm(r) + ')' : ''; }
  function since(f) { var ms = parseTime(f.event_time); return ddmm(ms) + ' ' + hm(ms); }

  function buildDraft(journal, pid, shiftDate, slotIndex, opts) {
    opts = opts || {};
    var iv = interval(shiftDate, slotIndex); if (!iv) return { ok: false, error: 'bad_interval' };
    var ef = effective(journal, pid), inI = ef.events.filter(function (e) { var t = parseTime(e.event_time); return t >= iv.startMs && t < iv.endMs; });
    var ctx = stateAt(journal, pid, iv.startMs), ids = relevantIds(journal, pid, iv.endMs);
    var lines = [], missing = [], used = [], ctxUsed = [], plan = [], given = [];
    var of = function (t) { return inI.filter(function (e) { return e.type === t; }); };
    var seen = {}; VITAL_ORDER.forEach(function (k) { seen[k] = 0; });
    // осмотр
    var exams = of('exam');
    if (exams.length) exams.forEach(function (e) {
      var v = vitalsText(e.data.vitals); Object.keys(e.data.vitals || {}).forEach(function (k) { seen[k] = 1; });
      lines.push('Осмотр (' + when(e, iv) + '): ' + dot(e.data.findings) + (v ? ' ' + v + '.' : '') + lateNote(e)); used.push(e.event_id);
    });
    else { lines.push('Осмотр: в интервале не записан.'); missing.push('осмотр'); }
    of('vitals').forEach(function (e) { Object.keys(e.data.vitals).forEach(function (k) { seen[k] = 1; }); lines.push(dot('Показатели (' + when(e, iv) + '): ' + vitalsText(e.data.vitals)) + lateNote(e)); used.push(e.event_id); });
    VITAL_ORDER.forEach(function (k) { if (!seen[k]) missing.push(VITALS[k].l); });
    // респираторная поддержка
    var sup = of('support_change');
    if (sup.length) lines.push(dot('Респираторная поддержка: ' + sup.map(function (e) { used.push(e.event_id); return 'в ' + when(e, iv) + ' — ' + supportText(e.data.mode, e.data.params) + lateNote(e); }).join('; ')));
    else if (ctx.support) { lines.push('Респираторная поддержка: в интервале изменений не записано; последняя запись — ' + supportText(ctx.support.value, ctx.support.params) + ' (от ' + since(ctx.support) + ').'); ctxUsed.push(ctx.support.event_id); }
    else { lines.push('Респираторная поддержка: нет данных.'); missing.push('респираторная поддержка'); }
    // питание: план отдельно от факта; введённый объём — только из feeding_given
    var fp = of('feeding_plan'), fg = of('feeding_given');
    if (fp.length) fp.forEach(function (e) { used.push(e.event_id); plan.push(e.event_id); lines.push(dot('Питание, план (назначено в ' + when(e, iv) + '): ' + feedText(e.data, true)) + lateNote(e)); });
    else if (ctx.feeding_plan) { ctxUsed.push(ctx.feeding_plan.event_id); plan.push(ctx.feeding_plan.event_id); lines.push(dot('Питание, план (последнее назначение от ' + since(ctx.feeding_plan) + '): ' + feedText(ctx.feeding_plan.value, true))); }
    else missing.push('план питания');
    if (fg.length) {
      var total = 0, unitsOk = true;
      lines.push(dot('Питание, введено: ' + fg.map(function (e) { used.push(e.event_id); given.push(e.event_id); if (e.data.volume.unit !== 'мл') unitsOk = false; total += e.data.volume.value; return 'в ' + when(e, iv) + ' — ' + feedText(e.data, false) + lateNote(e); }).join('; ')) + (fg.length > 1 && unitsOk ? ' Итого введено по записям: ' + num(Math.round(total * 100) / 100) + ' мл.' : ''));
    } else missing.push('введённый объём питания');
    // прочие события — дословно
    var other = inI.filter(function (e) { return ['intervention', 'lab', 'note'].indexOf(e.type) >= 0; });
    if (other.length) lines.push(dot('События: ' + other.map(function (e) { used.push(e.event_id); return when(e, iv) + ' — ' + lowerFirst(String(e.data.text).trim().replace(/[.;\s]+$/, '')) + lateNote(e); }).join('; ')));
    if (missing.length) lines.push('Не указано: ' + missing.join(', ') + '.');
    var head = ddmm(iv.startMs) + ' ' + iv.label + '.';
    var text = [head].concat(lines).join('\n');
    var rev = revisionOf(ids);
    var d = {
      kind: 'interval_draft', draft_id: 'dr-' + fnv(pid + '|' + shiftDate + '|' + slotIndex + '|' + rev + '|' + text), patient_id: pid,
      interval: { shift_date: iv.shift_date, index: iv.index, label: iv.label, start: iv.start, end: iv.end },
      revision: rev, relevant_ids: ids, source_event_ids: used, context_event_ids: ctxUsed, plan_event_ids: plan, given_event_ids: given,
      missing: missing, conflicts: ef.conflicts, blocked: ef.conflicts.length > 0, text: text, built_at: opts.now != null ? isoLocal(opts.now) : null
    };
    return { ok: true, draft: freeze(d) };
  }

  /* ---------- подтверждение с оптимистичной блокировкой ---------- */
  function confirm(journal, draft, expectedRevision, operationId, opts) {
    opts = opts || {};
    var j = journal || emptyJournal();
    if (!draft || draft.kind !== 'interval_draft' || typeof operationId !== 'string' || !operationId) return { ok: false, error: 'bad_request' };
    var ops = j.ops || {}, docs = byId(j.docs, 'doc_id');
    if (ops[operationId]) {      // повтор той же операции: тот же документ, второго не создаём
      var prev = docs[ops[operationId]];
      if (prev && prev.draft_id === draft.draft_id) return { ok: true, doc: prev, journal: j, duplicate: true };
      return { ok: false, error: 'operation_reused', errors: ['operation_id уже использован для другого черновика'] };
    }
    if (expectedRevision !== draft.revision) return { ok: false, error: 'bad_request', errors: ['expected_revision не совпадает с ревизией черновика'] };
    if (draft.blocked) return { ok: false, error: 'unresolved_conflict', conflicts: draft.conflicts };
    var endMs = parseTime(draft.interval.end), cur = relevantIds(j, draft.patient_id, endMs);
    if (revisionOf(cur) !== expectedRevision || cur.join('|') !== draft.relevant_ids.join('|')) {
      var added = cur.filter(function (x) { return draft.relevant_ids.indexOf(x) < 0; });
      return { ok: false, error: 'conflict', current_revision: revisionOf(cur), expected_revision: expectedRevision, changed_event_ids: added };
    }
    var same = (j.docs || []).filter(function (d) { return d.patient_id === draft.patient_id && d.interval.shift_date === draft.interval.shift_date && d.interval.index === draft.interval.index; });
    var dup = same.filter(function (d) { return d.draft_id === draft.draft_id; })[0];
    var n = clone(j); n.ops = n.ops || {};
    if (dup) { n.ops[operationId] = dup.doc_id; return { ok: true, doc: dup, journal: n, duplicate: true }; }
    var ver = same.reduce(function (m, d) { return Math.max(m, d.doc_version); }, 0) + 1;
    var last = same.filter(function (d) { return d.doc_version === ver - 1; })[0];
    var doc = {
      kind: 'interval_doc', doc_id: 'doc-' + fnv(draft.draft_id + '|' + operationId), doc_version: ver, supersedes_doc: last ? last.doc_id : null,
      patient_id: draft.patient_id, interval: clone(draft.interval), journal_revision: draft.revision, relevant_ids: draft.relevant_ids.slice(),
      source_event_ids: draft.source_event_ids.slice(), context_event_ids: draft.context_event_ids.slice(), missing: draft.missing.slice(),
      text: draft.text, draft_id: draft.draft_id, operation_id: operationId, author: opts.author == null ? null : opts.author,
      confirmed_at: opts.now != null ? isoLocal(opts.now) : null
    };
    n.docs.push(doc); n.ops[operationId] = doc.doc_id;
    return { ok: true, doc: freeze(clone(doc)), journal: n, duplicate: false };
  }
  /* Документ устарел, если после подтверждения в журнале появились версии, влияющие на его интервал. */
  function docStale(journal, doc) { var cur = relevantIds(journal, doc.patient_id, parseTime(doc.interval.end)); return cur.join('|') !== doc.relevant_ids.join('|'); }

  /* ---------- экспорт ---------- */
  function exportDoc(journal, docId) {
    var doc = byId(journal.docs, 'doc_id')[docId];
    if (!doc) return { ok: false, error: 'not_found' };
    return { ok: true, final: true, doc_id: doc.doc_id, doc_version: doc.doc_version, journal_revision: doc.journal_revision, patient_id: doc.patient_id, stale: docStale(journal, doc), text: doc.text };
  }
  function exportDraft(draft) {
    if (!draft || draft.kind !== 'interval_draft') return { ok: false, error: 'not_a_draft' };
    return { ok: true, final: false, text: 'ЧЕРНОВИК — НЕ ПОДТВЕРЖДЁН, НЕ ДЛЯ ВНЕСЕНИЯ В ИСТОРИЮ\n' + draft.text };
  }
  /* «Окончательный» экспорт только по документу; черновик окончательным быть не может. */
  function exportFinal(journal, x) {
    if (!x) return { ok: false, error: 'not_found' };
    if (x.kind === 'interval_draft') return { ok: false, error: 'not_confirmed' };
    return exportDoc(journal, typeof x === 'string' ? x : x.doc_id);
  }

  /* ---------- синхронизация двух копий журнала ---------- */
  function mergeJournals(a, b) {
    a = a || emptyJournal(); b = b || emptyJournal();
    var out = emptyJournal(), conflicts = [];
    var mergeList = function (la, lb, key, kind) {
      var m = {}, keys = [];
      la.concat(lb).forEach(function (x) {
        var id = x[key]; if (!m[id]) { m[id] = x; keys.push(id); return; }
        var c1 = canon(m[id]), c2 = canon(x); if (c1 === c2) return;
        var win = c1 < c2 ? m[id] : x, lose = c1 < c2 ? x : m[id];      // детерминированно, проигравшая версия сохраняется в conflicts
        m[id] = win; conflicts.push({ kind: kind, id: id, kept: canon(win), lost: canon(lose) });
      });
      return keys.sort().map(function (k) { return m[k]; });
    };
    out.events = mergeList(a.events || [], b.events || [], 'event_id', 'event');
    out.docs = mergeList(a.docs || [], b.docs || [], 'doc_id', 'doc');
    var ops = {}; [a.ops || {}, b.ops || {}].forEach(function (o) { Object.keys(o).forEach(function (k) {
      if (ops[k] && ops[k] !== o[k]) conflicts.push({ kind: 'op', id: k, docs: [ops[k], o[k]].sort() });
      if (!ops[k] || o[k] < ops[k]) ops[k] = o[k];
    }); });
    var ok = Object.keys(ops).sort(); out.ops = {}; ok.forEach(function (k) { out.ops[k] = ops[k]; });
    var seenC = {}; out.conflicts = (a.conflicts || []).concat(b.conflicts || [], conflicts).filter(function (c) { var k = canon(c); if (seenC[k]) return false; seenC[k] = 1; return true; }).sort(function (x, y) { return canon(x) < canon(y) ? -1 : 1; });
    return out;
  }

  /* ---------- исправление одного факта ---------- */
  function correction(journal, eventId, newData, o) {
    o = o || {};
    var t = byId(journal.events, 'event_id')[eventId]; if (!t) return { ok: false, error: 'not_found' };
    var ev = { event_id: o.event_id || ('ev-' + fnv(eventId + '|' + canon(newData) + '|' + (o.now || 0))), patient_id: t.patient_id, event_time: t.event_time,
      recorded_at: o.now != null ? isoLocal(o.now) : null, source: o.source || 'manual', author: o.author == null ? null : o.author,
      status: 'confirmed', type: t.type, data: clone(newData), supersedes: t.event_id, revision: t.revision + 1 };
    return append(journal, ev);
  }
  function cancel(journal, eventId, o) {
    o = o || {};
    var t = byId(journal.events, 'event_id')[eventId]; if (!t) return { ok: false, error: 'not_found' };
    var ev = clone(t); ev.event_id = o.event_id || ('ev-' + fnv(eventId + '|cancel|' + (o.now || 0))); ev.status = 'cancelled'; ev.supersedes = t.event_id; ev.revision = t.revision + 1;
    ev.recorded_at = o.now != null ? isoLocal(o.now) : null; ev.source = o.source || 'manual'; ev.author = o.author == null ? null : o.author;
    return append(journal, ev);
  }

  /* ---------- гидробаланс → факт кормления ----------
     Источник — отметки кормлений в карточке ребёнка (kid.fluid, гидробаланс экспресс-дневника): «введено» и «введено
     частично / прервано» с объёмом > 0 становятся feeding_given со временем отметки; «пропущено», «отменено», инфузии
     и масса фактом кормления не являются. Отменённая отметка (void) → отмена события новой версией. Синхронизация
     идемпотентна: id событий детерминированы (fl:<пациент>:<id отметки>), повтор ничего не дублирует. */
  function fluidEventId(pid, id) { return 'fl:' + pid + ':' + id; }
  function fromFluid(journal, kid, o) {
    o = o || {}; var j = journal || emptyJournal(), pid = kid && kid.id, rep = { added: 0, cancelled: 0, skipped: 0 };
    if (typeof pid !== 'string' || !pid || BED_RE.test(pid)) return { ok: false, error: 'bad_patient' };
    var items = ((kid.fluid) || []).filter(function (x) { return x && x.kind === 'feed' && x.id; });
    for (var i = 0; i < items.length; i++) {
      var x = items[i], id = fluidEventId(pid, x.id), ml = typeof x.ml === 'number' ? x.ml : NaN;
      var t = validDate(x.date) && /^\d{2}:\d{2}$/.test(x.hm || '') ? at(x.date, x.hm) : null;
      var fact = (x.st === 'given' || x.st === 'partial') && isFinite(ml) && ml > 0 && t != null;
      if (!fact) { rep.skipped++; continue; }
      var have = byId(j.events, 'event_id')[id];
      if (!have) {
        var data = { volume: { value: ml, unit: 'мл' } }; if (x.st === 'partial') data.partial = true;
        var ev = { event_id: id, patient_id: pid, event_time: isoLocal(t), recorded_at: typeof x.ts === 'number' ? isoLocal(x.ts) : null, source: 'manual', author: null, status: 'confirmed', type: 'feeding_given', data: data, supersedes: null, revision: 1 };
        var r = append(j, ev); if (!r.ok) return r; j = r.journal; rep.added++; have = ev;
      }
      if (x.void) {
        var cid = 'cx-' + fnv(id + '|void'), done = byId(j.events, 'event_id')[cid];
        if (!done) { var c = cancel(j, id, { now: typeof x.void.at === 'number' ? x.void.at : o.now, event_id: cid }); if (!c.ok) return c; j = c.journal; rep.cancelled++; }
      }
    }
    return { ok: true, journal: j, report: rep };
  }

  /* ---------- экспресс-дневник → события журнала ----------
     Структурные значения, которые врач продиктовал/ввёл в ЭТОМ сеансе и сохранил кнопкой «Записать», становятся
     подтверждёнными событиями. Время не выдумывается: если передано время осмотра врача (o.exam, ЧЧ:ММ), оно и есть
     event_time и обязано лежать внутри интервала и не в будущем (иначе skipped:'bad_exam'); recorded_at — момент записи.
     Без времени осмотра событие создаётся, только если момент сохранения лежит внутри выбранного интервала
     (event_time = момент сохранения). Режим «весь день» событий не создаёт (решение врача 2026-11-30). Кормление переносится только как назначение (feeding_plan):
     факт введения (feeding_given) из экспресс-формы не создаётся никогда. Пустое — не событие; число должно быть конечным и > 0. */
  function posNum(x) { if (x == null || x === '') return null; var v = typeof x === 'number' ? x : parseFloat(String(x).trim().replace(',', '.')); return isFinite(v) && v > 0 && /^\s*\d+(?:[.,]\d+)?\s*$/.test(String(x)) ? v : null; }
  function fromExpress(journal, o) {
    o = o || {}; var j = journal || emptyJournal();
    if (typeof o.pid !== 'string' || !o.pid || BED_RE.test(o.pid)) return { ok: false, error: 'bad_patient' };
    var now = o.now, iv, tEv = now, slot = String(o.slot || '').replace(/[-–]24:00$/, '–00:00'); // в дневнике «21:00–24:00», в журнале «21:00–00:00»
    if (typeof now !== 'number' || !isFinite(now)) return { ok: true, journal: j, ids: [], skipped: 'not_current_interval' };
    if (o.exam != null) {
      // время осмотра врача (ЧЧ:ММ) — момент наблюдения. Должно лежать внутри интервала o.slot смены o.date и не в будущем.
      // Ночные интервалы (после 00:00) относятся к смене o.date, но календарно — к следующему дню.
      var em = /^(\d{2}):(\d{2})$/.exec(String(o.exam)), ems = null;
      if (em && +em[1] < 24 && +em[2] < 60 && validDate(o.date)) ems = at(o.exam < '08:30' ? addDay(o.date) : o.date, o.exam);
      iv = ems != null ? intervalOf(ems) : null;
      if (!iv || iv.shift_date !== o.date || iv.label !== slot || ems > now) return { ok: true, journal: j, ids: [], skipped: 'bad_exam' };
      tEv = ems;
    } else {
      iv = intervalOf(now);
      if (!iv || iv.shift_date !== o.date || iv.label !== slot) return { ok: true, journal: j, ids: [], skipped: 'not_current_interval' };
    }
    var planTime = null, timedSkipped = 0;
    // собственное время факта: ЧЧ:ММ внутри интервала осмотра той же смены, не в будущем (ночью — календарно следующий день)
    var ownTime = function (hm) {
      var m = /^(\d{2}):(\d{2})$/.exec(String(hm || '')); if (!m || +m[1] > 23 || +m[2] > 59 || !validDate(o.date)) return null;
      var ms = at(hm < '08:30' ? addDay(o.date) : o.date, hm), iv2 = ms <= now ? intervalOf(ms) : null;
      return iv2 && iv2.shift_date === o.date && iv2.label === iv.label ? ms : null;
    };
    var f = o.f || {}, t = isoLocal(tEv), tRec = isoLocal(now), src = o.source === 'dictation' ? 'dictation' : 'manual', evs = [];
    var base = function (type, data, own) { var te = own != null ? own : tEv; return { event_id: 'ex-' + fnv(o.pid + '|' + now + '|' + (te === now ? '' : te + '|') + type + '|' + canon(data)), patient_id: o.pid, event_time: own != null ? isoLocal(own) : t, recorded_at: tRec, source: src, author: o.author == null ? null : o.author, status: 'confirmed', type: type, data: data, supersedes: null, revision: 1 }; };
    var vit = {}, map = { hr: ['hr', '/мин'], rr: ['rr', '/мин'], spo2: ['spo2', '%'], t: ['temp', '°C'] };
    Object.keys(map).forEach(function (k) { var v = posNum(f[k]); if (v != null) vit[map[k][0]] = { value: v, unit: map[k][1] }; });
    if (Object.keys(vit).length) evs.push(base('vitals', { vitals: vit }));
    if (typeof f.mode === 'string' && f.mode.trim()) {
      var par = {}, pm = { fio2: '%', peep: 'см вод.ст.', pip: 'см вод.ст.' };
      Object.keys(pm).forEach(function (k) { var v = posNum(f[k]); if (v != null) par[k] = { value: v, unit: pm[k] }; });
      var d = { mode: f.mode.trim() }; if (Object.keys(par).length) d.params = par; evs.push(base('support_change', d));
    }
    // кормление из экспресс-формы — это НАЗНАЧЕНИЕ (объём на кормление и кратность), а не факт введения: только feeding_plan.
    // Кратность не подставляется по умолчанию; нарастание объёма не переносится (это расписание, не одно значение).
    var vol = posNum(f.feed);
    if (vol != null) {
      var fp = { volume: { value: vol, unit: 'мл' } }, q = posNum(f.feedQ);
      if (q != null) fp.every_h = q;
      if (f.feedRt === 'зонд') fp.route = 'зонд'; else if (f.feedRt === 'сам') fp.route = 'самостоятельно';
      if (typeof f.feedTp === 'string' && f.feedTp.trim()) fp.formula = f.feedTp.trim();
      // явное время начала плана («план с 21:05»): своё время события, а не время осмотра/записи; вне интервала или в
      // будущем — не угадывается, остаётся время осмотра, а в отчёте помечается plan_time:'bad'
      var pf = o.planFrom != null ? ownTime(o.planFrom) : null;
      if (o.planFrom != null && pf == null) planTime = 'bad';
      evs.push(base('feeding_plan', fp, pf));
    }
    // факты с собственным временем, подтверждённые врачом (процедуры): intervention, время события = названное время,
    // текст — как у врача. Вне интервала осмотра / в будущем / пустой текст — не записывается (timed_skipped), не угадывается.
    (Array.isArray(o.timed) ? o.timed : []).forEach(function (x) {
      var ms = x && typeof x.text === 'string' && x.text.trim().length <= 400 && x.text.trim() ? ownTime(x.hm) : null;
      if (ms == null) { timedSkipped++; return; }
      evs.push(base('intervention', { text: x.text.trim() }, ms));
    });
    var ids = [];
    for (var i = 0; i < evs.length; i++) { var r = append(j, evs[i]); if (!r.ok) return r; j = r.journal; ids.push(evs[i].event_id); }
    return { ok: true, journal: j, ids: ids, skipped: ids.length ? null : 'no_values', plan_time: planTime, timed_skipped: timedSkipped };
  }

  /* ---------- миграция kid.log (журнал смены) ---------- */
  var LEGACY = { proc: 'intervention', lab: 'lab' };
  function fromKidLog(kid, journal) {
    var j = journal || emptyJournal(), rep = { mapped: 0, skipped: [], cancelled: [], unchanged: 0 }, idx = byId(j.events, 'event_id');
    var latest = {}; (j.events || []).forEach(function (e) { var m = /^log:([^:]+):(.+):[0-9a-f]{8}$/.exec(e.event_id); if (m && m[1] === kid.id) { var k = m[2]; if (!latest[k] || e.revision > latest[k].revision) latest[k] = e; } });
    (kid.log || []).forEach(function (it) {
      if (!it || !it.id) { rep.skipped.push({ id: null, why: 'нет id' }); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || '') || !/^\d{2}:\d{2}$/.test(it.hm || '')) { rep.skipped.push({ id: it.id, why: 'нет даты/времени — не выдумываем' }); return; }
      if (!String(it.text || '').trim()) { rep.skipped.push({ id: it.id, why: 'пустой текст' }); return; }
      var src = it.src && it.src.via === 'dict' ? 'dictation' : it.src && it.src.via === 'nurse' ? 'nurse_qr' : 'manual';
      var data = { text: String(it.text).trim(), legacy_type: it.type || null };
      var body = { patient_id: kid.id, event_time: it.date + 'T' + it.hm + ':00' + TZ_STR, recorded_at: typeof it.ts === 'number' ? isoLocal(it.ts) : null,
        source: src, author: null, status: it.unsaved ? 'draft' : 'confirmed', type: LEGACY[it.type] || 'note', data: data };
      var id = 'log:' + kid.id + ':' + it.id + ':' + fnv(canon(body)), prev = latest[it.id];
      if (idx[id]) { rep.unchanged++; return; }
      body.event_id = id; body.supersedes = prev ? prev.event_id : null; body.revision = prev ? prev.revision + 1 : 1;
      var r = append(j, body); if (r.ok) { j = r.journal; rep.mapped++; latest[it.id] = body; } else rep.skipped.push({ id: it.id, why: (r.errors || []).join('; ') });
    });
    Object.keys(kid.ldel || {}).forEach(function (lid) {       // удалено в журнале смены → отмена ранее перенесённой версии
      var p = latest[lid]; if (!p || p.status === 'cancelled') return;
      var r = cancel(j, p.event_id, { event_id: 'log:' + kid.id + ':' + lid + ':' + fnv('cancel|' + p.event_id), source: 'import' }); if (r.ok) { j = r.journal; rep.cancelled.push(lid); }
    });
    return { journal: j, report: rep };
  }

  var core = {
    SLOTS: SLOTS, TYPES: TYPES, SOURCES: SOURCES, STATUSES: STATUSES, VITALS: VITALS, SUPPORT: SUPPORT,
    parseTime: parseTime, isoLocal: isoLocal, shiftOf: shiftOf, interval: interval, intervalOf: intervalOf,
    validateEvent: validateEvent, emptyJournal: emptyJournal, append: append, effective: effective, relevantIds: relevantIds,
    journalRevision: journalRevision, stateAt: stateAt, stateText: stateText, buildDraft: buildDraft, confirm: confirm, docStale: docStale,
    exportDoc: exportDoc, exportDraft: exportDraft, exportFinal: exportFinal, mergeJournals: mergeJournals,
    correction: correction, cancel: cancel, fromKidLog: fromKidLog, fromExpress: fromExpress, fromFluid: fromFluid, canon: canon
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  /* ====================== браузер: хранилище и интерфейс (только под флагом) ====================== */
  var KEY = 'neo.cm.v1', FLAG = 'neo.exp.memory';
  var PENDING = 'neo.cm.pending';   // записи экспресс-дневника, ещё не попавшие в журнал (повтор при запуске)
  function pendGet() { try { var a = JSON.parse(localStorage.getItem(PENDING) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function pendSet(a) { if (!a.length) localStorage.removeItem(PENDING); else localStorage.setItem(PENDING, JSON.stringify(a)); }
  function flagOn() { try { return localStorage.getItem(FLAG) === '1'; } catch (e) { return false; } }
  function load() { try { var s = localStorage.getItem(KEY); var j = s ? JSON.parse(s) : null; return j && Array.isArray(j.events) ? j : emptyJournal(); } catch (e) { return emptyJournal(); } }
  function save(j) { var s = JSON.stringify(j); localStorage.setItem(KEY, s); if (localStorage.getItem(KEY) !== s) throw new Error('verify'); }
  /* Синхронная транзакция: прочитать свежий журнал → чистая функция → записать с проверкой. Внутри нет await, поэтому
     между проверкой ревизии и записью в этой вкладке ничего не вклинится. */
  function commit(fn) {
    var j = load(), r = fn(j); if (!r || !r.ok) return r;
    if (r.journal !== j) { try { save(r.journal); } catch (e) { return { ok: false, error: 'storage', errors: [String(e && e.message)] }; } }
    return r;
  }
  var store = {
    load: load, flagOn: flagOn,
    append: function (ev) { return commit(function (j) { return append(j, ev); }); },
    correct: function (id, data, o) { return commit(function (j) { return correction(j, id, data, o || { now: Date.now() }); }); },
    confirm: function (d, rev, op, o) { return commit(function (j) { return confirm(j, d, rev, op, o || { now: Date.now() }); }); },
    syncMerge: function (incoming) { return commit(function (j) { return { ok: true, journal: mergeJournals(j, incoming) }; }); },
    flagOn: flagOn,
    raw: function () { return localStorage.getItem(KEY); },
    restoreRaw: function (s) { if (s == null) localStorage.removeItem(KEY); else { localStorage.setItem(KEY, s); if (localStorage.getItem(KEY) !== s) throw new Error('verify'); } },
    addPending: function (op) { var a = pendGet().filter(function (x) { return x.op !== op.op; }); a.push(op); pendSet(a); },
    dropPending: function (id) { pendSet(pendGet().filter(function (x) { return x.op !== id; })); },
    pending: function () { return pendGet(); },
    retryPending: function () { var left = []; pendGet().forEach(function (op) { var r; try { r = store.recordExpress(op); } catch (e) { r = null; } if (!r || !r.ok) left.push(op); }); pendSet(left); return { left: left.length }; },
    syncFluid: function (kid) { if (!flagOn()) return { ok: true, skipped: 'flag_off' }; return commit(function (j) { return fromFluid(j, kid, { now: Date.now() }); }); },
    recordExpress: function (o) { if (!flagOn()) return { ok: true, ids: [], skipped: 'flag_off' }; return commit(function (j) { return fromExpress(j, o); }); },
    cancelIds: function (ids, o) { o = o || { now: Date.now() }; return commit(function (j) { for (var i = 0; i < ids.length; i++) { var r = cancel(j, ids[i], o.op ? { now: o.now, event_id: 'cx-' + fnv(ids[i] + '|' + o.op) } : o); if (!r.ok) return r; j = r.journal; } return { ok: true, journal: j }; }); },
    migrateKid: function (kid) { return commit(function (j) { var r = fromKidLog(kid, j); return { ok: true, journal: r.journal, report: r.report }; }); },
    draft: function (pid, sd, i) { return buildDraft(load(), pid, sd, i, { now: Date.now() }); },
    exportDoc: function (id) { return exportDoc(load(), id); }
  };
  var N = function () { return window.__neo || {}; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var UI = { pid: null, sd: null, slot: null, draft: null, doc: null, msg: '', fix: null, lastExport: null, actions: { taps: 0, chars: 0 } };
  function getKid(id) { return ((N().kids && N().kids()) || []).filter(function (k) { return k.id === id; })[0]; }
  function close() { invalidateCopy(); var s = document.getElementById('cmsh'); if (s) s.remove(); if (!document.getElementById('vsh') && !document.getElementById('slsh') && !document.getElementById('exsh')) document.body.classList.remove('vopen'); }
  function factRows(e) {
    var rows = [], d = e.data;
    if (e.type === 'exam' || e.type === 'vitals') { if (e.type === 'exam') rows.push({ p: 'findings', l: 'Осмотр', v: d.findings, t: 'text' }); VITAL_ORDER.forEach(function (k) { if (d.vitals && d.vitals[k]) rows.push({ p: 'vitals.' + k, l: VITALS[k].l + ', ' + d.vitals[k].unit, v: d.vitals[k].value, t: 'num' }); }); }
    else if (e.type === 'support_change') { rows.push({ p: 'mode', l: 'Режим', v: d.mode, t: 'text' }); SUPPORT_ORDER.forEach(function (k) { if (d.params && d.params[k]) rows.push({ p: 'params.' + k, l: SUPPORT[k].l + ', ' + d.params[k].unit, v: d.params[k].value, t: 'num' }); }); }
    else if (e.type === 'feeding_plan' || e.type === 'feeding_given') rows.push({ p: 'volume', l: 'Объём, мл', v: d.volume.value, t: 'num' });
    else rows.push({ p: 'text', l: 'Текст', v: d.text, t: 'text' });
    return rows;
  }
  var TL = { exam: 'осмотр', vitals: 'показатели', support_change: 'поддержка', feeding_plan: 'питание — план', feeding_given: 'питание — введено', intervention: 'вмешательство', lab: 'анализ', note: 'запись' };
  function render() {
    var k = getKid(UI.pid), j = load();
    if (!UI.sd) UI.sd = shiftOf(Date.now());
    var body = '';
    if (UI.slot != null) {
      var r = buildDraft(j, UI.pid, UI.sd, UI.slot, { now: Date.now() }); UI.draft = r.ok ? r.draft : null;
      if (UI.draft) {
        var d = UI.draft, evIdx = byId(j.events, 'event_id');
        body += '<p class="cm-badge">ЧЕРНОВИК · не подтверждён</p><pre id="cmText" class="cm-text">' + esc(d.text) + '</pre>';
        if (d.missing.length) body += '<div class="cm-miss" id="cmMiss"><b>Не указано:</b> ' + d.missing.map(function (m) { return '<span class="cm-m">' + esc(m) + '</span>'; }).join(' ') + '</div>';
        if (d.context_event_ids.length) body += '<p class="meta">Строки «последняя запись/последнее назначение» — прошлые данные с их временем, не новый осмотр.</p>';
        if (d.blocked) body += '<p class="pill warn">Расхождение версий одной записи (два исправления). Подтверждение недоступно, пока его не устранить.</p>';
        body += '<details class="cm-facts" id="cmFacts"' + (UI.fix ? ' open' : '') + '><summary>Факты интервала (' + d.source_event_ids.length + ') — исправить</summary><ul>' + d.source_event_ids.map(function (id) {
          var e = evIdx[id]; if (!e) return '';
          var form = UI.fix === id ? '<div class="cm-fix" data-ev="' + esc(id) + '">' + factRows(e).map(function (f) { return '<label>' + esc(f.l) + (f.t === 'num' ? '<input type="number" step="any" inputmode="decimal" data-p="' + f.p + '" value="' + esc(f.v) + '">' : '<textarea rows="2" data-p="' + f.p + '">' + esc(f.v) + '</textarea>') + '</label>'; }).join('') + '<div class="actions"><button type="button" class="btn pro-btn" id="cmFixSave">Сохранить исправление</button><button type="button" class="btn ghost" data-fixcancel>Отмена</button></div></div>' : '';
          return '<li><span>' + esc(hm(parseTime(e.event_time))) + ' · ' + esc(TL[e.type] || e.type) + (e.revision > 1 ? ' · испр. ' + e.revision : '') + '</span> <button type="button" class="cm-lnk" data-fix="' + esc(id) + '">Исправить</button>' + form + '</li>';
        }).join('') + '</ul></details>';
        body += '<div class="actions cm-act"><button type="button" class="btn pro-btn" id="cmConfirm"' + (d.blocked ? ' disabled' : '') + '>Подтвердить</button><button type="button" class="btn ghost" id="cmDraftCopy">Копия черновика</button></div>';
      }
    }
    if (UI.msg) body += '<p class="pill warn" id="cmMsg">' + esc(UI.msg) + '</p>';
    if (UI.copied) body += '<p class="pill" id="cmCopied">' + esc(UI.copied) + '</p>';
    if (UI.manual) body += '<textarea id="cmManual" class="cm-out" rows="8" readonly>' + esc(UI.manual) + '</textarea>';
    if (UI.doc) {
      var ex = exportDoc(j, UI.doc.doc_id);
      body += '<div class="card cm-doc" id="cmDoc"><p><b>Подтверждено</b> · документ ' + esc(ex.doc_id) + ', версия ' + ex.doc_version + ', ревизия журнала ' + esc(ex.journal_revision) + '</p>' +
        (ex.stale ? '<p class="pill warn" id="cmStale">После подтверждения в журнале появились исправления этого интервала — постройте и подтвердите новую версию.</p>' : '') +
        '<textarea id="cmOut" class="cm-out" rows="8" readonly>' + esc(ex.text) + '</textarea><div class="actions"><button type="button" class="btn pro-btn" id="cmCopy">Скопировать для Дамумед</button></div></div>';
    }
    var html = '<div class="cm-h"><b>Черновик интервала</b><button type="button" class="cm-x" data-close aria-label="Закрыть">✕</button></div>' +
      '<p class="cm-exp" id="cmExp">🧪 Экспериментально, синтетические данные. Не для клинического использования.</p>' +
      '<p class="cm-kid">Пациент: <b>' + esc(k ? k.label : UI.pid) + '</b> · смена с <input type="date" id="cmDate" value="' + esc(UI.sd) + '"> 08:30</p>' +
      '<div class="chips cm-slots" id="cmSlots">' + SLOTS.map(function (s, i) { return '<button type="button" class="chip" data-slot="' + i + '"' + (UI.slot === i ? ' aria-pressed="true"' : '') + '>' + s[0] + '–' + s[1] + '</button>'; }).join('') + '</div>' +
      '<div id="cmBody">' + (body || '<p class="meta">Выберите интервал — черновик соберётся из подтверждённых событий журнала.</p>') + '</div>';
    var sh = document.getElementById('cmsh');
    if (!sh) { sh = document.createElement('div'); sh.id = 'cmsh'; sh.className = 'vsheet'; sh.innerHTML = '<div class="vbox cm-box"></div>'; document.body.appendChild(sh); document.body.classList.add('vopen'); sh.addEventListener('click', onClick); sh.addEventListener('change', onChange); sh.addEventListener('input', function (e) { if (e.data) UI.actions.chars += e.data.length; }); }
    sh.querySelector('.vbox').innerHTML = html;
  }
  function setPath(o, p, v) { var a = p.split('.'), x = o; for (var i = 0; i < a.length - 1; i++) x = x[a[i]]; if (a[a.length - 1] === 'findings' || a[a.length - 1] === 'mode' || a[a.length - 1] === 'text') x[a[a.length - 1]] = v; else x[a[a.length - 1]].value = v; }
  // Успех показываем только после выполненного writeText. Нет API или отказ — явная ошибка и текст для ручного копирования;
  // lastExport (факт экспорта) не обновляется.
  // Ревью #16 (P0): операция копирования привязана к неизменяемой идентичности (пациент, смена, интервал, документ/черновик)
  // и номеру операции. Закрытие листа, открытие другого пациента, любое нажатие/смена даты и новое копирование делают
  // прежнюю операцию устаревшей: её завершение не меняет текущий UI, не пишет lastExport и не показывает текст.
  // Отменить уже начатую запись в буфер нельзя, поэтому устаревший УСПЕХ при открытом листе даёт только предупреждение
  // без текста и без имени пациента: буфер может содержать предыдущий текст — скопировать заново.
  var copySeq = 0;
  function invalidateCopy() { copySeq++; }
  function copyKey() { return [UI.pid, UI.sd, UI.slot, UI.doc ? UI.doc.doc_id + '#' + UI.doc.doc_version : (UI.draft ? UI.draft.draft_id : '')].join('|'); }
  function copyText(t, okMsg) {
    UI.manual = null;
    var op = { n: ++copySeq, ui: UI, key: copyKey() };
    var live = function () { return op.n === copySeq && op.ui === UI && op.key === copyKey() && !!document.getElementById('cmsh'); };
    var stale = function (ok) {
      if (ok && document.getElementById('cmsh')) { UI.copied = null; UI.manual = null; UI.msg = 'Предыдущее копирование завершилось уже после перехода к другому пациенту, интервалу или документу. Буфер обмена может содержать ПРЕДЫДУЩИЙ текст — не вставляйте его, скопируйте нужный документ заново.'; render(); }
      return false;
    };
    var fail = function () { if (!live()) return stale(false); UI.copied = null; UI.msg = 'Не удалось скопировать в буфер обмена (нет доступа). Буфер НЕ изменён. Выделите текст ниже и скопируйте вручную.'; UI.manual = t; render(); return false; };
    var p;
    try { p = navigator.clipboard && typeof navigator.clipboard.writeText === 'function' ? navigator.clipboard.writeText(t) : null; } catch (e) { p = null; }
    if (!p || typeof p.then !== 'function') { return Promise.resolve(fail()); }
    return p.then(function () { if (!live()) return stale(true); UI.lastExport = t; UI.copied = okMsg; UI.msg = ''; render(); return true; }, function () { return fail(); });
  }
  function onChange(e) { if (e.target.id === 'cmDate' && e.target.value) { invalidateCopy(); UI.sd = e.target.value; UI.doc = null; UI.msg = ''; render(); } }
  function onClick(e) {
    var b = e.target.closest('button'); if (!b) return; invalidateCopy(); UI.actions.taps++; UI.copied = null; UI.manual = null;
    if (b.hasAttribute('data-close')) { close(); return; }
    if (b.dataset.slot != null) { UI.slot = +b.dataset.slot; UI.doc = null; UI.msg = ''; UI.fix = null; render(); return; }
    if (b.dataset.fix) { UI.fix = UI.fix === b.dataset.fix ? null : b.dataset.fix; render(); return; }
    if (b.hasAttribute('data-fixcancel')) { UI.fix = null; render(); return; }
    if (b.id === 'cmFixSave') {
      var box = b.closest('.cm-fix'), id = box.dataset.ev, ev = byId(load().events, 'event_id')[id]; if (!ev) return;
      var nd = clone(ev.data), bad = false;
      Array.prototype.forEach.call(box.querySelectorAll('[data-p]'), function (inp) {
        var v = inp.tagName === 'INPUT' ? (inp.value === '' ? NaN : +inp.value) : inp.value.trim();
        if ((inp.tagName === 'INPUT' && !isFinite(v)) || v === '') bad = true; else setPath(nd, inp.dataset.p, v);
      });
      if (bad) { UI.msg = 'Пустое значение не сохраняется: отсутствие данных не заменяем нулём.'; render(); return; }
      if (canon(nd) === canon(ev.data)) { UI.fix = null; UI.msg = ''; render(); return; }
      var r = store.correct(id, nd, { now: Date.now() });
      UI.fix = null; UI.doc = null; UI.msg = r.ok ? '' : 'Исправление не сохранено: ' + (r.errors || [r.error]).join('; '); render(); return;
    }
    if (b.id === 'cmConfirm' && UI.draft) {
      var d = UI.draft, res = store.confirm(d, d.revision, 'op-' + d.draft_id, { now: Date.now() });
      if (res.ok) { UI.doc = res.doc; UI.msg = res.duplicate ? 'Этот черновик уже подтверждён — показан тот же документ.' : ''; }
      else if (res.error === 'conflict') { UI.doc = null; UI.msg = 'Журнал изменился после сборки черновика (исправление или синхронизация). Ничего не подтверждено. Черновик пересобран — проверьте его заново.'; }
      else UI.msg = 'Не подтверждено: ' + (res.errors || [res.error]).join('; ');
      render(); return;
    }
    if (b.id === 'cmCopy' && UI.doc) { var x = exportDoc(load(), UI.doc.doc_id); if (x.ok) copyText(x.text, '✓ Скопировано'); else { UI.msg = 'Экспорт невозможен: ' + (x.error || ''); render(); } return; }
    if (b.id === 'cmDraftCopy' && UI.draft) { copyText(exportDraft(UI.draft).text, '✓ Скопировано как ЧЕРНОВИК'); return; }
  }
  function openFor(pid) {
    invalidateCopy();
    UI = { pid: pid, sd: shiftOf(Date.now()), slot: null, draft: null, doc: null, msg: '', fix: null, lastExport: null, actions: { taps: 0, chars: 0 } };
    var k = getKid(pid); if (k && (k.log || []).length) store.migrateKid(k);
    render();
  }
  function kidBtn() {
    if (!flagOn()) return;
    var m = /^#kid-(.+)$/.exec(location.hash); if (!m || document.getElementById('cmKidBtn')) return;
    var h1 = document.querySelector('main h1, #app h1, h1'); if (!h1) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'cmKidBtn'; b.className = 'btn ghost cm-kidbtn'; b.textContent = '🧪 Черновик интервала (эксперимент)';
    var pid = decodeURIComponent(m[1]); b.onclick = function () { openFor(pid); };
    var after = document.getElementById('exKidBtn') || h1; after.parentNode.insertBefore(b, after.nextSibling);
  }
  var st = document.createElement('style');
  st.textContent = '.cm-kidbtn{width:100%;margin:0 0 10px}.cm-box{padding-bottom:calc(18px + env(safe-area-inset-bottom))}.cm-h{display:flex;justify-content:space-between;align-items:center;font-size:18px}.cm-x{border:0;background:none;font-size:20px;color:var(--muted);padding:6px 10px;cursor:pointer}' +
    '.cm-exp{margin:4px 0 8px;padding:6px 10px;border-radius:8px;background:var(--warn-bg);color:var(--warn);font-weight:600;font-size:13px}.cm-kid input{font:inherit;width:140px}.cm-slots button{font-size:13px}.cm-badge{display:inline-block;margin:10px 0 4px;padding:2px 10px;border-radius:99px;background:var(--warn-bg);color:var(--warn);font-weight:700;font-size:12.5px}' +
    '.cm-text{white-space:pre-wrap;font:15px/1.5 var(--font);background:var(--card-2);border-radius:10px;padding:10px;margin:4px 0}.cm-miss{margin:8px 0;padding:8px 10px;border-left:3px solid var(--warn);background:var(--warn-bg);border-radius:6px;font-size:14px}.cm-m{display:inline-block;margin:2px 4px 2px 0;padding:1px 8px;border-radius:99px;border:1px solid var(--warn);color:var(--warn);font-weight:600}' +
    '.cm-facts ul{list-style:none;padding:0;margin:6px 0}.cm-facts li{padding:6px 0;border-top:1px solid var(--line)}.cm-lnk{border:0;background:none;color:var(--accent);font:600 14px var(--font);cursor:pointer}.cm-fix label{display:flex;flex-direction:column;gap:4px;margin:6px 0;font-size:13px;color:var(--muted)}.cm-fix input,.cm-fix textarea{font:inherit;font-size:16px;padding:7px;width:100%;box-sizing:border-box}' +
    '.cm-act{gap:8px;flex-wrap:wrap}.cm-act .btn{flex:1 1 40%}.cm-doc{margin:10px 0;padding:10px}.cm-out{width:100%;box-sizing:border-box;font-size:15px}';
  document.head.appendChild(st);
  new MutationObserver(function () { clearTimeout(kidBtn._t); kidBtn._t = setTimeout(kidBtn, 100); }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('hashchange', function () { setTimeout(kidBtn, 170); });
  setTimeout(kidBtn, 750);
  // восстановление после перезагрузки: незаписанные операции экспресс-дневника повторяются; остаток — явное предупреждение
  function pendingBanner() {
    if (!flagOn()) return;
    var r = store.retryPending(), old = document.getElementById('cmPend'); if (old) old.remove();
    var fl = 0; ((N().kids && N().kids()) || []).forEach(function (k) { if (k && k.fluid && k.fluid.length) { var x; try { x = store.syncFluid(k); } catch (e) { x = null; } if (!x || !x.ok) fl++; } });  // отметки кормлений, не попавшие в журнал раньше
    if (!r.left && !fl) return;
    var d = document.createElement('div'); d.id = 'cmPend'; d.className = 'vundo ex warn';
    d.innerHTML = '<span>⚠ В клиническую память не записано: ' + [r.left ? 'записей экспресс-дневника — ' + r.left : '', fl ? 'кормлений гидробаланса — у ' + fl + ' дет.' : ''].filter(Boolean).join('; ') + ' (дневник и гидробаланс сохранены)</span><button type="button">Повторить</button>';
    d.querySelector('button').onclick = function () { d.remove(); pendingBanner(); };
    document.body.appendChild(d);
  }
  setTimeout(pendingBanner, 900);
  var api = {}; Object.keys(core).forEach(function (k) { api[k] = core[k]; });
  api.store = store; api.open = openFor; api.ui = function () { return { pid: UI.pid, draft: UI.draft, doc: UI.doc, msg: UI.msg, copied: UI.copied || null, manual: UI.manual || null, lastExport: UI.lastExport, actions: clone(UI.actions) }; };
  window.__neoMemory = api;
})(this);
