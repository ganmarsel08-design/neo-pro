/* Реестр знаний — КАРКАС. Клинического содержания здесь нет и быть не должно до решения врача.
   Что есть: версия базы правил (из proto-hints), статус каждого правила и проверка «утверждено ли».
   Правило считается утверждённым только при записи об утверждении в APPROVALS: автор, дата и версия базы,
   совпадающая с текущей. APPROVALS пуст: утверждённых правил нет, все правила — кандидаты (advisory-only).
   Ни кандидат, ни утверждённое правило запись не блокирует: blocking всегда false (решение о блокировке — за врачом,
   в код оно не закладывается). Исходные 29 клинических протоколов и пороги не затрагиваются. */
(function () {
  var APPROVALS = {};   // { 'RDS-002': { author: 'ФИО врача', date: 'YYYY-MM-DD', v: 'rules-0.3' } } — заполняется только по решению врача
  var D = function () { return (window.__neoHints && window.__neoHints.data) || null; };

  function version() { var d = D(); return d ? { rules: d.v || null, revised: d.revised || null, status: d.status || null } : null; }
  function ids() { var d = D(); return d && d.R ? Object.keys(d.R) : []; }
  function approval(id) {
    var a = APPROVALS[id], v = version();
    if (!a || !a.author || !/^\d{4}-\d{2}-\d{2}$/.test(a.date || '') || !v || a.v !== v.rules) return null;
    return { author: a.author, date: a.date, v: a.v };
  }
  function status(id) { return ids().indexOf(id) < 0 ? 'unknown' : (approval(id) ? 'approved' : 'candidate'); }
  function summary() {
    var n = { candidate: 0, approved: 0 }; ids().forEach(function (id) { n[status(id)]++; });
    var v = version(); return { version: v && v.rules, total: ids().length, candidate: n.candidate, approved: n.approved };
  }
  window.__neoRegistry = {
    version: version, ids: ids, status: status, approval: approval, summary: summary,
    blocking: function () { return false; },       // всегда: подсказка не запрещает запись
    // метка версии базы правил для записей (только чтение; в хранилище дневника пока не пишется)
    stamp: function () { var v = version(); return v ? { rv: v.rules } : null; }
  };
})();
