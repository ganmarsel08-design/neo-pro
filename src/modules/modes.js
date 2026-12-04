/* Режимы карточки: «Экспресс» / «Экспертный» — КАРКАС. Типовая тактика (готовые карточки действий) — клиническое
   содержание, оно появляется только по решению врача: пока TACTICS пуст, в экспресс-режиме показывается пометка
   «не утверждено врачом», ни одна тактика не предлагается и не активируется. Карточка показывается лишь при записи
   об утверждении (автор + дата). Режим хранится на этом телефоне (localStorage) и ничего не меняет в записях. */
(function () {
  var KEY = 'neo.mode', TACTICS = { status: 'не утверждено врачом', cards: [] };   // card: { id, title, steps:[…], approval:{author,date} }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  function get() { try { return localStorage.getItem(KEY) === 'express' ? 'express' : 'expert'; } catch (e) { return 'expert'; } }
  function set(m) { try { localStorage.setItem(KEY, m === 'express' ? 'express' : 'expert'); } catch (e) { } return get(); }
  function cards() {
    return TACTICS.cards.filter(function (c) { return c && c.id && c.title && c.approval && c.approval.author && /^\d{4}-\d{2}-\d{2}$/.test(c.approval.date || ''); });
  }
  function note() { return cards().length ? '' : 'Типовая тактика: ' + TACTICS.status + ' (готовых карточек нет)'; }
  window.__neoModes = { get: get, set: set, cards: cards, note: note, status: function () { return TACTICS.status; } };

  function bar() {
    if (location.hash !== '#kids' && location.hash !== '') return;
    var host = document.getElementById('rdLink'); if (!host) return;
    var old = document.getElementById('mdBar'), m = get(), nt = m === 'express' ? note() : '';
    var html = '<div class="chips" role="group" aria-label="Режим карточки"><button type="button" data-md="express"' + (m === 'express' ? ' aria-pressed="true"' : '') + '>⚡ Экспресс</button><button type="button" data-md="expert"' + (m === 'expert' ? ' aria-pressed="true"' : '') + '>Экспертный</button></div>' + (nt ? '<p class="meta" id="mdNote">' + esc(nt) + '</p>' : '');
    if (old && old.dataset.sig === m + '|' + nt) return;
    if (old) old.remove();
    var d = document.createElement('div'); d.id = 'mdBar'; d.dataset.sig = m + '|' + nt; d.innerHTML = html;
    d.addEventListener('click', function (e) { var b = e.target.closest('[data-md]'); if (b) { set(b.dataset.md); bar(); } });
    host.parentNode.insertBefore(d, host.nextSibling);
  }
  new MutationObserver(function () { clearTimeout(bar._t); bar._t = setTimeout(bar, 110); }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('hashchange', function () { setTimeout(bar, 190); });
  setTimeout(bar, 700);
})();
