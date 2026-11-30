/* Защита исходящих данных к внешним моделям ИИ (Issue #3, P0 «Конфиденциальность»).
   Единая точка на всех путях: диктовка (app.js), фото карты (quick-input.js), фото бланка (shift-tools.js) —
   все они вызывают глобальный fetch к generativelanguage.googleapis.com или api.anthropic.com.
   • Текст: имена/фамилии из карточек детей, ИИН (12 цифр), телефоны и даты рождения детей
     заменяются до отправки. Склонения фамилий ловятся по основе слова.
   • Фото: замазать идентификаторы на снимке автоматически нельзя, поэтому каждое отправление фото
     требует явного подтверждения врача, что на снимке нет ФИО, ИИН, номера истории, штрихкода/QR.
     Отказ — запрос не уходит.
   • Тело, которое не удаётся разобрать, к модели не уходит (запрет по умолчанию).
   Ограничения: это не анонимизация в юридическом смысле. Фамилию, которой нет в карточках, распознать нельзя;
   серверное размещение и требования к данным решает владелец с ответственным за данные. */
(function () {
  'use strict';
  var AI = /^https:\/\/(?:generativelanguage\.googleapis\.com|api\.anthropic\.com)\//i;
  var L = 'А-Яа-яЁёA-Za-z';
  var STOP = { 'кювез': 1, 'кувез': 1, 'койка': 1, 'бокс': 1, 'палата': 1, 'пост': 1, 'ребенок': 1, 'ребёнок': 1, 'мальчик': 1, 'девочка': 1,
    'двойня': 1, 'тройня': 1, 'близнец': 1, 'близнецы': 1, 'пациент': 1, 'новорожденный': 1, 'новорождённый': 1, 'недоношенный': 1, 'мать': 1, 'мама': 1, 'от': 1, 'для': 1 };
  var orig = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  var E = { send: orig, AI: AI };

  function kids() { try { var n = window.__neo; return (n && typeof n.kids === 'function' && n.kids()) || []; } catch (e) { return []; } }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  // основа слова для склонений: «Ахметова» → «Ахметов», «Сейткали» → «Сейткал»
  function stem(w) { var s = w.replace(/(?:ая|яя|ой|ий|ый|ов|ев|ин|[аяоеёиыуюйь])$/i, function (m) { return /^(ов|ев|ин)$/i.test(m) ? m : ''; }); return s.length >= 3 ? s : w; }
  function nameWords() {
    var out = {};
    kids().forEach(function (k) {
      [k && k.label, k && k.name, k && k.fio, k && k.mother].forEach(function (v) {
        String(v == null ? '' : v).split(new RegExp('[^' + L + ']+')).forEach(function (w) {
          if (w.length < 3 || STOP[w.toLowerCase()]) return;
          out[stem(w).toLowerCase()] = 1;
        });
      });
    });
    return Object.keys(out).sort(function (a, b) { return b.length - a.length; });
  }
  function dates() {
    var out = [];
    kids().forEach(function (k) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String((k && k.bd) || ''));
      if (m) out.push(m[0], m[3] + '.' + m[2] + '.' + m[1], m[3] + '.' + m[2] + '.' + m[1].slice(2));
    });
    return out;
  }
  function redactText(s, words, ds) {
    if (typeof s !== 'string' || !s) return s;
    words = words || nameWords(); ds = ds || dates();
    var t = s;
    ds.forEach(function (d) { t = t.split(d).join('[дата рождения скрыта]'); });
    t = t.replace(/(^|\D)\d{12}(?!\d)/g, '$1[ИИН скрыт]');
    t = t.replace(/(?:\+7|(?:^|[^\d])8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/g, function (m) { return (/^[^\d+]/.test(m) ? m[0] : '') + '[телефон скрыт]'; });
    if (words.length) {
      var re = new RegExp('(^|[^' + L + '])(' + words.map(esc).join('|') + ')[а-яё]{0,4}(?=$|[^' + L + '])', 'gi');
      t = t.replace(re, '$1[пациент]');
    }
    return t;
  }
  // Обход тела запроса: текст в contents/messages очищается, картинки отмечаются.
  function guardBody(obj) {
    var words = nameWords(), ds = dates(), info = { images: 0, redacted: 0 };
    function walk(v, k) {
      if (typeof v === 'string') { var r = redactText(v, words, ds); if (r !== v) info.redacted++; return r; }
      if (Array.isArray(v)) return v.map(function (x) { return walk(x, k); });
      if (v && typeof v === 'object') {
        if (v.inline_data || v.inlineData || v.type === 'image' || v.type === 'document') { info.images++; return v; }
        var o = {}; Object.keys(v).forEach(function (kk) { o[kk] = walk(v[kk], kk); }); return o;
      }
      return v;
    }
    var out = {};
    Object.keys(obj || {}).forEach(function (k) { out[k] = (k === 'contents' || k === 'messages' || k === 'system' || k === 'systemInstruction') ? walk(obj[k], k) : obj[k]; });
    return { body: out, info: info };
  }
  // Подтверждение перед отправкой фото. Возвращает Promise<boolean>.
  E.askPhoto = function (n) {
    return new Promise(function (done) {
      var sh = document.createElement('div'); sh.id = 'egsh'; sh.className = 'vsheet';
      sh.innerHTML = '<div class="vbox"><h3>Фото уходит внешней модели ИИ</h3>' +
        '<p>Снимков: ' + n + '. Сервер находится за пределами Казахстана. Убедитесь, что на фото <b>нет</b> ФИО, ИИН, номера истории болезни, штрихкода или QR, лица ребёнка или родителей.</p>' +
        '<label class="f"><input type="checkbox" id="egOk"> На фото нет идентификаторов пациента</label>' +
        '<div class="actions"><button type="button" class="btn pro-btn" id="egSend" disabled>Отправить</button><button type="button" class="btn ghost" id="egCancel">Не отправлять</button></div></div>';
      document.body.appendChild(sh); document.body.classList.add('vopen');
      var fin = function (v) { sh.remove(); if (!document.querySelector('.vsheet')) document.body.classList.remove('vopen'); done(v); };
      sh.querySelector('#egOk').addEventListener('change', function (e) { sh.querySelector('#egSend').disabled = !e.target.checked; });
      sh.querySelector('#egSend').addEventListener('click', function () { if (sh.querySelector('#egOk').checked) fin(true); });
      sh.querySelector('#egCancel').addEventListener('click', function () { fin(false); });
    });
  };
  function urlOf(input) { try { return typeof input === 'string' ? input : (input && input.url) || String(input); } catch (e) { return ''; } }
  function guarded(input, init) {
    var url = urlOf(input);
    if (!AI.test(url)) return E.send(input, init);
    if (typeof input !== 'string' || !init || typeof init.body !== 'string') return Promise.reject(new Error('Запрос к ИИ не отправлен: защита данных не смогла проверить его содержимое.'));
    var obj;
    try { obj = JSON.parse(init.body); } catch (e) { return Promise.reject(new Error('Запрос к ИИ не отправлен: защита данных не смогла проверить его содержимое.')); }
    var g = guardBody(obj), go = g.info.images ? E.askPhoto(g.info.images) : Promise.resolve(true);
    return go.then(function (ok) {
      if (!ok) throw new Error('Фото не отправлено: вы не подтвердили, что на нём нет идентификаторов пациента.');
      E.last = { url: url, images: g.info.images, redacted: g.info.redacted };
      return E.send(input, Object.assign({}, init, { body: JSON.stringify(g.body) }));
    });
  }
  if (orig) window.fetch = guarded;
  E.redactText = function (s) { return redactText(s); };
  E.guardBody = guardBody;
  window.__neoEgress = E;
})();
