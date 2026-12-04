/* Локальный счётчик ввода: сколько времени и нажатий уходит от открытия листа записи до сохранения.
   Считается только в экспресс-дневнике (лист #exsh) и журнале смены (лист #slsh). Данные остаются на этом телефоне
   (localStorage), никуда не отправляются. В запись НЕ попадают ни фамилия, ни ребёнок, ни текст: только вид листа,
   длительность, число нажатий и число набранных символов. Без замера утверждать экономию времени нельзя —
   счётчик нужен, чтобы замер вообще можно было сделать (docs/benchmark-zero-typing.md). Клиническую логику не затрагивает. */
(function () {
  var KEY = 'neo.metrics.v1', CAP = 300, MAX_MS = 30 * 60000;
  var SHEETS = { exsh: 'express', slsh: 'shiftlog' };
  var cur = null;

  function load() { try { var j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && j.v === 1 && Array.isArray(j.runs)) return j; } catch (e) { } return { v: 1, runs: [] }; }
  function store(j) { try { localStorage.setItem(KEY, JSON.stringify(j)); return true; } catch (e) { return false; } }
  function push(r) { var j = load(); j.runs.push(r); if (j.runs.length > CAP) j.runs = j.runs.slice(-CAP); store(j); }

  function start(kind) { cur = { k: kind, t0: Date.now(), taps: 0, chars: 0 }; }
  // Замер фиксирует САМО приложение после успешного сохранения (saved()), а не нажатие кнопки: пустой текст, нет ребёнка,
  // отказ памяти, «закрыл без записи» замером не становятся. Каждая успешная запись — отдельный замер; после неё
  // («Записать и ещё») счёт начинается заново.
  function saved() {
    var c = cur; if (!c) return;
    var now = Date.now(), ms = now - c.t0;
    if (ms >= 0 && ms <= MAX_MS) push({ k: c.k, ms: ms, taps: c.taps, chars: c.chars, at: c.t0 });
    c.t0 = now; c.taps = 0; c.chars = 0;
  }
  function finish() { if (cur && cur.timer) clearTimeout(cur.timer); cur = null; }

  function init() {
    if (!document.body) return;
    document.addEventListener('click', function (e) {
      if (!cur) return;
      cur.taps++;
    }, true);
    document.addEventListener('input', function (e) {
      if (!cur) return;
      if (/^insertFrom/.test(e.inputType || '')) return;                 // вставка/перетаскивание — не набор (проверяем тип раньше data)
      if (typeof e.data === 'string') cur.chars += e.data.length;
    }, true);
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        // лист перерисовывается как «удалить + добавить» (выбор ребёнка, шаги): это тот же сеанс, а не новый
        m.removedNodes.forEach(function (n) { if (cur && n.id && SHEETS[n.id] === cur.k && !cur.timer) { var c = cur; c.timer = setTimeout(function () { if (cur === c) finish(); }, 0); } });
        m.addedNodes.forEach(function (n) {
          if (!n.id || !SHEETS[n.id]) return;
          if (cur && cur.timer && SHEETS[n.id] === cur.k) { clearTimeout(cur.timer); cur.timer = null; return; }
          if (cur) finish(); start(SHEETS[n.id]);
        });
      });
    }).observe(document.body, { childList: true });
  }

  function med(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function sum(kind) {
    var r = load().runs.filter(function (x) { return !kind || x.k === kind; });
    if (!r.length) return { n: 0 };
    var ms = r.map(function (x) { return x.ms; }), tp = r.map(function (x) { return x.taps; });
    return { n: r.length, ms: { med: med(ms), min: Math.min.apply(null, ms), max: Math.max.apply(null, ms) }, taps: { med: med(tp), min: Math.min.apply(null, tp), max: Math.max.apply(null, tp) }, chars: { med: med(r.map(function (x) { return x.chars; })) } };
  }
  var sec = function (ms) { return Math.round(ms / 1000) + ' с'; };
  var NAMES = { express: 'Экспресс-дневник', shiftlog: 'Журнал смены' };
  function text() {
    var L = Object.keys(NAMES).map(function (k) {
      var s = sum(k); if (!s.n) return null;
      return NAMES[k] + ': записей ' + s.n + ', время — медиана ' + sec(s.ms.med) + ' (' + sec(s.ms.min) + '–' + sec(s.ms.max) + '), нажатий — медиана ' + s.taps.med + ' (' + s.taps.min + '–' + s.taps.max + '), набрано символов — медиана ' + s.chars.med;
    }).filter(Boolean);
    return L.length ? L.join('\n') : '';
  }
  function clear() { try { localStorage.removeItem(KEY); } catch (e) { } return true; }

  window.__neoMetrics = { runs: function () { return load().runs; }, summary: sum, text: text, clear: clear, saved: saved };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
