/* Диспетчер смены (до 21 койки и больше): что не оформлено по каждому ребёнку в смене 08:30 → 08:30
   и текст передачи дежурства. Ничего не назначает и не оценивает: показывает только записанное —
   записи дневника по интервалам, черновики, ждущие осмотра, и (если включена клиническая память)
   последнее известное из подтверждённых событий, всегда со временем события.
   Ядро (scan, handover) — чистые функции от списка детей и момента времени; интерфейс — #disp. */
(function () {
  var N = function () { return window.__neo || {}; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var pad = function (x) { return ('0' + x).slice(-2); };
  var SHIFT0 = 510; // 08:30
  var SLOTS = ['08:30–12:00', '12:00–15:00', '15:00–18:00', '18:00–21:00', '21:00–24:00', '00:00–03:00', '03:00–06:00', '06:00–08:30'];

  function hm2m(s) { var m = /^(\d{2}):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; }
  // границы интервала в минутах от 00:00 даты смены: 08:30 → 510 … 08:30 следующего дня → 1950
  function range(slot) {
    var p = String(slot).split(/[–-]/), a = hm2m(p[0]), b = hm2m(p[1]);
    if (a == null || b == null) return null;
    if (a < SHIFT0) a += 1440; if (b <= SHIFT0) b += 1440;
    return b > a ? [a, b] : null;
  }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(date, n) { var d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  // смена, к которой относится момент: до 08:30 — смена предыдущих суток
  function shiftOf(now) { var d = new Date(now), m = d.getHours() * 60 + d.getMinutes(), t = ymd(d); return m < SHIFT0 ? addDays(t, -1) : t; }
  // минуты от 00:00 даты смены до момента now (для прошлых смен — «всё прошло», для будущих — «ничего не наступило»)
  function rel(shift, now) {
    var d = new Date(now), t = ymd(d), m = d.getHours() * 60 + d.getMinutes();
    if (t === shift) return m; if (addDays(shift, 1) === t) return m + 1440;
    return t > shift ? 1e6 : -1;
  }
  function ddmm(date) { return date ? date.split('-').reverse().slice(0, 2).join('.') : ''; }
  function slotText(e, slot) { if (!e) return ''; return slot === SLOTS[0] ? (e.note || '') : ((e.slotNote || {})[slot] || ''); }

  /* Состояние интервалов одного ребёнка за смену.
     st: past | current | future; rec: note (запись есть) | draft (черновик ждёт осмотра) | empty. */
  function kidSlots(k, shift, now) {
    var e = (k.days || {})[shift] || null, r = rel(shift, now), out = [];
    SLOTS.forEach(function (slot) {
      var g = range(slot), st = r >= g[1] ? 'past' : r >= g[0] ? 'current' : 'future';
      var dr = e && e.drafts && e.drafts[slot], txt = slotText(e, slot).trim();
      var rec = txt ? 'note' : dr ? 'draft' : 'empty', ex = e && e.exams && e.exams[slot];
      out.push({ slot: slot, st: st, rec: rec, exam: ex && ex.hm ? ex.hm : null, draftToo: !!(txt && dr) });
    });
    return out;
  }
  function tasksOf(slots) {
    var t = [];
    slots.forEach(function (s) {
      if (s.st === 'future') return;
      if (s.rec === 'draft' || s.draftToo) t.push({ kind: 'confirm', slot: s.slot, text: 'черновик ' + s.slot + ' — подтвердить после осмотра' });
      else if (s.rec === 'empty' && s.st === 'past') t.push({ kind: 'missing', slot: s.slot, text: 'нет записи за ' + s.slot });
    });
    return t;
  }
  function dolOf(k, shift) {
    try { var v = N().G0 ? N().G0(k, shift) : null; v = v ? +v : null; return v ? { dam: v - 1, act: v } : null; } catch (e) { return null; }
  }
  // последнее известное из клинической памяти (только если эксперимент включён); время — время события
  function memOf(k, now) {
    var M = window.__neoMemory;
    if (!M || !M.store || !M.store.flagOn || !M.store.flagOn() || !M.stateAt || !M.stateText) return null;
    try { var j = M.store.load(), st = M.stateAt(j, k.id, now + 1), t = M.stateText(st); t.every_h = st.feeding_plan && st.feeding_plan.value && st.feeding_plan.value.every_h || null; t.plan_at = st.feeding_plan ? st.feeding_plan.event_time : null; return t; } catch (e) { return null; }
  }
  /* Кормление по назначению: если в памяти есть назначение с кратностью, а после последней отметки кормления
     (любой: введено, частично, пропущено, отменено) прошло больше кратности + 30 мин — задача «не отмечено».
     Срок считается только от отметки, сделанной НЕ РАНЬШЕ времени действующего назначения: отметка по прежней схеме
     (до нового назначения или смены кратности) к новой схеме не привязана. Нет такой отметки — срок неизвестен,
     задача не создаётся, в передаче пишется «срок не вычисляется». Момент начала схемы не выдумывается. */
  var FEED_GRACE = 30, FEED_UNKNOWN = 'Срок кормления не вычисляется: после действующего назначения отметок кормления нет';
  function markMs(x) { return new Date(x.date + 'T' + x.hm + ':00').getTime(); }
  function lastFeedMark(k, sinceMs) {
    var a = ((k && k.fluid) || []).filter(function (x) { return x && x.kind === 'feed' && !x.void && x.date && x.hm && !(markMs(x) < sinceMs); });
    a.sort(function (x, y) { return (x.date + x.hm) < (y.date + y.hm) ? -1 : 1; });
    return a.length ? a[a.length - 1] : null;
  }
  function feedTask(k, mem, now) {
    if (!mem || !mem.every_h || !mem.plan_at) return null;
    var since = Date.parse(mem.plan_at); if (isNaN(since)) return null;
    var m = lastFeedMark(k, since); if (!m) return null;
    var t0 = markMs(m), due = t0 + mem.every_h * 3600000;
    if (isNaN(t0) || now < due + FEED_GRACE * 60000) return null;
    var d = new Date(due), hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    return { kind: 'feed', slot: null, text: 'кормление по назначению (каждые ' + String(mem.every_h).replace('.', ',') + ' ч): после отметки в ' + m.hm + ' следующее не отмечено (ожидалось ≈' + hm + ')' };
  }

  /* Ухудшение: после последней карточки «⚠ Ухудшение» текущей смены задача «после ухудшения более поздних записей нет»,
     пока по ребёнку не появится любая более поздняя запись: журнал смены или (при включённой памяти) осмотр/показатели.
     Это только факт отсутствия записи: ни срок повторной оценки, ни её содержание не определяются; запись другого типа
     (например, «Назначил») осмотром не считается и в тексте задачи так не называется. Записи позже «сейчас» игнорируются. */
  function logMs(x) { return new Date(x.date + 'T' + x.hm + ':00').getTime(); }
  function recheckTask(k, shift, now) {
    var L = ((k && k.log) || []).filter(function (x) { return x && x.date && /^\d{2}:\d{2}$/.test(x.hm || '') && !isNaN(logMs(x)) && logMs(x) <= now; });   // записи «из будущего» (сдвиг часов, импорт) не учитываются вовсе
    var w = L.filter(function (x) { return x.type === 'wors' && shiftOf(logMs(x)) === shift; });
    if (!w.length) return null;
    w.sort(function (a, b) { return logMs(a) - logMs(b); }); var last = w[w.length - 1], t0 = logMs(last);
    if (L.some(function (x) { return x !== last && logMs(x) > t0; })) return null;
    try {
      var M = window.__neoMemory;
      if (M && M.store && M.store.flagOn && M.store.flagOn() && M.effective) {
        var ev = M.effective(M.store.load(), k.id).events || [];
        if (ev.some(function (e) { return (e.type === 'exam' || e.type === 'vitals') && Date.parse(e.event_time) > t0 && Date.parse(e.event_time) <= now; })) return null;
      }
    } catch (e) { }
    return { kind: 'recheck', slot: null, text: 'после ухудшения в ' + last.hm + ' более поздних записей по ребёнку нет' };
  }

  /* scan: { shift, now, current, rows: [{ id, label, dol, slots, tasks, mem }], totals } */
  function scan(kids, o) {
    o = o || {};
    var now = o.now != null ? o.now : Date.now(), cur = shiftOf(now), shift = o.shift || cur;
    var rows = (kids || []).filter(function (k) { return k && !k.out; }).map(function (k) {
      var slots = kidSlots(k, shift, now), mem = o.mem === false ? null : memOf(k, now), tasks = tasksOf(slots);
      var ft = shift === cur ? feedTask(k, mem, now) : null; if (ft) tasks.push(ft);
      var rc = shift === cur ? recheckTask(k, shift, now) : null; if (rc) tasks.push(rc);
      var fu = shift === cur && !!(mem && mem.every_h && mem.plan_at) && !lastFeedMark(k, Date.parse(mem.plan_at));
      return { id: k.id, label: k.label || '', dol: dolOf(k, shift), slots: slots, tasks: tasks, mem: mem, feedUnknown: fu };
    });
    var totals = { kids: rows.length, confirm: 0, missing: 0, feed: 0, recheck: 0, clean: 0 };
    rows.forEach(function (r) { r.tasks.forEach(function (t) { totals[t.kind]++; }); if (!r.tasks.length) totals.clean++; });
    return { shift: shift, now: now, current: shift === cur, rows: rows, totals: totals };
  }

  function hmOf(iso) { var m = /T(\d{2}:\d{2})/.exec(iso || ''); return m ? m[1] : ''; }
  function dmOf(iso) { var m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso || ''); return m ? m[2] + '.' + m[1] : ''; }
  function atText(iso) { return dmOf(iso) + ' ' + hmOf(iso); }
  function dolText(d) { return d ? d.dam + '-е сут по Дамумед (' + d.act + '-е факт.)' : ''; }

  /* Текст передачи дежурства: по каждому ребёнку — сутки жизни, последнее известное (с временем) и что не оформлено.
     Ничего не выводит сверх записанного; пустое — не упоминается как норма. */
  function handover(S, o) {
    o = o || {};
    var d = new Date(S.now), head = 'Передача дежурства ' + ddmm(ymd(d)) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) +
      ' · смена ' + ddmm(S.shift) + ' 08:30 · детей: ' + S.totals.kids;
    var rows = o.onlyTasks ? S.rows.filter(function (r) { return r.tasks.length; }) : S.rows;
    var body = rows.map(function (r) {
      var L = [r.label + (r.dol ? ', ' + dolText(r.dol) : '')];
      if (r.mem) {
        if (r.mem.support) L.push('  Поддержка (последнее известное, ' + atText(r.mem.support.at) + '): ' + r.mem.support.text);
        if (r.mem.feeding) L.push('  Кормление назначено (' + atText(r.mem.feeding.at) + '): ' + r.mem.feeding.text);
        if (r.mem.given) L.push('  Последнее отмеченное кормление (' + atText(r.mem.given.at) + '): ' + r.mem.given.text);
        if (r.feedUnknown) L.push('  ' + FEED_UNKNOWN);
        if (r.mem.vitals) L.push('  Показатели (последние известные, ' + (r.mem.vitals.mixed ? 'с ' : '') + atText(r.mem.vitals.at) + '): ' + r.mem.vitals.text);
      }
      L.push(r.tasks.length ? '  Не оформлено: ' + r.tasks.map(function (t) { return t.text; }).join('; ') : '  Дневник за прошедшие интервалы оформлен');
      return L.join('\n');
    });
    return head + '\n\n' + body.join('\n\n') + '\n\nСведения — только из записанного в приложении; актуальное состояние — по осмотру.';
  }

  var api = { SLOTS: SLOTS, range: range, shiftOf: shiftOf, scan: scan, handover: handover };
  window.__neoDispatch = api;
  if (typeof document === 'undefined') return;

  /* ====================== интерфейс: #disp ====================== */
  var UI = { shift: null, only: false };
  var REC = { note: ['✓', 'записано'], draft: ['📝', 'черновик'], empty: ['—', 'нет записи'] };
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'vundo dp'; t.innerHTML = '<span>' + msg + '</span>';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 5000);
  }
  function cell(s) {
    var cls = s.st === 'future' ? 'fu' : s.rec === 'note' && !s.draftToo ? 'ok' : (s.rec === 'empty' && s.st !== 'past') ? 'cu' : 'bad';
    var r = REC[s.rec], t = s.slot + ': ' + (s.st === 'future' ? 'ещё не наступил' : r[1] + (s.exam ? ', осмотр ' + s.exam : '') + (s.st === 'current' ? ' (текущий)' : ''));
    return '<span class="dp-c ' + cls + '" title="' + esc(t) + '" aria-label="' + esc(t) + '">' + esc(s.slot.split('–')[0]) + '<br>' + (s.st === 'future' ? '·' : r[0]) + '</span>';
  }
  function render(J) {
    var n = N(); if (!n.kids) return;
    var now = Date.now(), cur = shiftOf(now); UI.shift = UI.shift || cur;
    var S = scan(n.kids(), { now: now, shift: UI.shift }), rows = UI.only ? S.rows.filter(function (r) { return r.tasks.length; }) : S.rows;
    J.className = 'pro-page';
    J.innerHTML = '<a class="back" href="#kids">Дети</a><h1>Диспетчер смены</h1>' +
      '<div class="card"><div class="chips">' + [[cur, 'Текущая смена'], [addDays(cur, -1), 'Прошлая']].map(function (d) { return '<button type="button" data-shift="' + d[0] + '"' + (UI.shift === d[0] ? ' aria-pressed="true"' : '') + '>' + d[1] + ' · ' + ddmm(d[0]) + ' 08:30</button>'; }).join('') + '</div>' +
      '<p class="meta" id="dpTot">Детей: ' + S.totals.kids + ' · черновиков к подтверждению: ' + S.totals.confirm + ' · пропущенных интервалов: ' + S.totals.missing + (S.totals.feed ? ' · кормлений не отмечено: ' + S.totals.feed : '') + (S.totals.recheck ? ' · после ухудшения нет записей: ' + S.totals.recheck : '') + ' · всё оформлено: ' + S.totals.clean + '</p>' +
      '<div class="chips"><button type="button" id="dpOnly"' + (UI.only ? ' aria-pressed="true"' : '') + '>Только с задачами</button></div>' +
      '<p class="meta">Показано только записанное в приложении. Диспетчер ничего не назначает; «последнее известное» — не осмотр.</p>' +
      '<div class="actions"><button type="button" class="btn pro-btn" id="dpCopy">Копировать передачу дежурства</button></div>' + metBlock() + '</div>' +
      (rows.length ? rows.map(function (r) {
        return '<section class="card dp-kid' + (r.tasks.length ? '' : ' dp-done') + '" data-id="' + esc(r.id) + '"><div class="dp-h"><b>' + esc(r.label) + '</b><a href="#kid-' + encodeURIComponent(r.id) + '">карта →</a></div>' +
          (r.dol ? '<p class="meta">' + esc(dolText(r.dol)) + '</p>' : '') +
          '<div class="dp-row">' + r.slots.map(cell).join('') + '</div>' +
          (r.tasks.length ? '<ul class="dp-t">' + r.tasks.map(function (t) { return '<li class="' + t.kind + '">' + esc(t.text) + '</li>'; }).join('') + '</ul>' : '<p class="meta">Прошедшие интервалы оформлены.</p>') +
          (r.mem ? '<p class="meta dp-m">' + [r.mem.support && ('Поддержка: ' + esc(r.mem.support.text) + ' (' + esc(atText(r.mem.support.at)) + ')'), r.mem.feeding && ('Кормление назначено: ' + esc(r.mem.feeding.text) + ' (' + esc(atText(r.mem.feeding.at)) + ')'), r.mem.given && ('Последнее отмеченное кормление: ' + esc(r.mem.given.text) + ' (' + esc(atText(r.mem.given.at)) + ')'), r.feedUnknown && FEED_UNKNOWN, r.mem.vitals && ('Последние показатели: ' + esc(r.mem.vitals.text) + ' (' + (r.mem.vitals.mixed ? 'с ' : '') + esc(atText(r.mem.vitals.at)) + ')')].filter(Boolean).join('<br>') + '</p>' : '') +
          (r.tasks.some(function (t) { return t.kind === 'confirm'; }) && window.__neoExpress && window.__neoExpress.openDrafts ? '<div class="actions"><button type="button" class="btn ghost" data-drafts="' + esc(r.id) + '">📝 Подтвердить черновики</button></div>' : '') +
          '</section>';
      }).join('') : '<p class="muted">' + (UI.only && S.rows.length ? 'Задач нет: всё оформлено.' : 'В отделении нет детей.') + '</p>');
    J.querySelectorAll('[data-shift]').forEach(function (b) { b.onclick = function () { UI.shift = b.dataset.shift; render(J); }; });
    J.querySelector('#dpOnly').onclick = function () { UI.only = !UI.only; render(J); };
    J.querySelectorAll('[data-drafts]').forEach(function (b) { b.onclick = function () { window.__neoExpress.openDrafts(b.dataset.drafts); }; });
    var mc = J.querySelector('#dpMetClear'); if (mc) mc.onclick = function () { if (window.__neoMetrics) window.__neoMetrics.clear(); render(J); };
    J.querySelector('#dpCopy').onclick = async function () {
      var S2 = scan(N().kids(), { now: Date.now(), shift: UI.shift }), txt = handover(S2, { onlyTasks: false });
      try { await navigator.clipboard.writeText(txt); toast('✓ Передача дежурства скопирована: ' + S2.totals.kids + ' дет.'); }
      catch (e) { toast('⚠ Не удалось скопировать — выделите текст вручную.'); var ta = document.createElement('textarea'); ta.className = 'ctext'; ta.rows = 12; ta.value = txt; ta.id = 'dpText'; J.querySelector('.card').appendChild(ta); }
    };
  }
  // локальный счётчик ввода (metrics.js): только на этом телефоне, без фамилий и текста; показывается как есть
  function metBlock() {
    var M = window.__neoMetrics, t = M && M.text ? M.text() : '';
    return t ? '<p class="meta" id="dpMet"><b>Моя статистика ввода</b> (только на этом телефоне; для замера, не оценка работы)<br>' + esc(t).replace(/\n/g, '<br>') + '</p><div class="actions"><button type="button" class="btn ghost" id="dpMetClear">Сбросить статистику</button></div>' : '';
  }
  api.render = render;
  window.__neoDisp = render;
  // приложение отрисовывает первый экран раньше, чем загружается этот модуль: открытая ссылка #disp — перерисовать
  if (location.hash === '#disp') setTimeout(function () { try { N().rerender(); } catch (e) { } }, 0);

  function link() {
    if (location.hash !== '#kids' && location.hash !== '') return;
    var bar = document.getElementById('rdLink'); if (!bar || document.getElementById('dpLink')) return;
    var a = document.createElement('a'); a.id = 'dpLink'; a.className = 'btn ghost'; a.href = '#disp'; a.textContent = '🗂 Диспетчер смены';
    bar.appendChild(a);
  }
  var st = document.createElement('style');
  st.textContent = '.dp-h{display:flex;justify-content:space-between;align-items:baseline;gap:10px}.dp-h b{font-size:1.05em}.dp-row{display:grid;grid-template-columns:repeat(8,1fr);gap:3px;margin:8px 0}' +
    '.dp-c{font-size:11px;text-align:center;padding:4px 0;border-radius:6px;line-height:1.3;background:var(--line,#eee)}.dp-c.ok{background:#e3f4e8;color:#1e7a3c}.dp-c.bad{background:var(--warn-bg,#fff3e0);color:var(--warn,#a35a00);font-weight:700}.dp-c.cu{outline:2px solid var(--accent,#2b6cb0)}.dp-c.fu{opacity:.45}' +
    '.dp-t{margin:4px 0;padding-left:18px}.dp-t li{font-size:13.5px;margin:2px 0}.dp-t li.missing,.dp-t li.feed,.dp-t li.recheck{color:var(--warn,#a35a00)}.dp-done{opacity:.9;border-left:4px solid var(--green-ink,#2a9d63)}.dp-m{margin-top:6px}';
  document.head.appendChild(st);
  new MutationObserver(function () { clearTimeout(link._t); link._t = setTimeout(link, 90); }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('hashchange', function () { setTimeout(link, 170); });
  setTimeout(link, 600);
})();
