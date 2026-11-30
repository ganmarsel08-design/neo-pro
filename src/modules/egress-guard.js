/* Защита исходящих данных к внешним моделям ИИ (Issue #3, P0 «Конфиденциальность»).
   Единая точка на всех путях: диктовка (app.js), фото карты (quick-input.js), фото бланка (shift-tools.js) —
   все они вызывают глобальный fetch к generativelanguage.googleapis.com или api.anthropic.com.
   • Текст: имена/фамилии из карточек детей, ИИН (12 цифр), телефоны и даты рождения детей
     заменяются до отправки. Склонения фамилий ловятся по основе слова.
   • Фото: замазать идентификаторы на снимке автоматически нельзя, поэтому каждое отправление фото
     требует явного подтверждения врача, что на снимке нет ФИО, ИИН, номера истории, штрихкода/QR.
     Отказ — запрос не уходит.
   • Тело разбирается по разрешённой схеме провайдера: неизвестное поле или структура — запрос не уходит (запрет по умолчанию).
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
  /* Разбор тела по СХЕМЕ ПРОВАЙДЕРА (разрешённый список; ревью #17, P0). Любое неизвестное поле, неожиданная структура
     или «соседний» ключ рядом с картинкой → запрос не уходит. Каждое текстовое поле (включая системные инструкции)
     очищается. Картинка — только {inline_data|inlineData:{mime_type,data}} или {type:'image',source:{type:'base64',media_type,data}}. */
  function Bad(why) { this.why = why; }
  function only(o, keys, where) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Bad(where + ': ожидался объект');
    Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) throw new Bad(where + ': неизвестное поле ' + k); });
  }
  function arr(a, where) { if (!Array.isArray(a)) throw new Bad(where + ': ожидался массив'); return a; }
  function str(v, where) { if (typeof v !== 'string') throw new Bad(where + ': ожидалась строка'); return v; }
  function num(v, where) { if (typeof v !== 'number' || !isFinite(v)) throw new Bad(where + ': ожидалось число'); return v; }
  var IMG_MIME = ['image/jpeg', 'image/png', 'image/webp'];
  function b64(v, where) { if (typeof v !== 'string' || !/^[A-Za-z0-9+/=\s]*$/.test(v)) throw new Bad(where + ': картинка не base64'); return v; }
  function sanitize(host, obj) {
    var words = nameWords(), ds = dates(), info = { images: 0, redacted: 0 };
    var T = function (v, where) { str(v, where); var r = redactText(v, words, ds); if (r !== v) info.redacted++; return r; };
    var out = {};
    if (host === 'gemini') {
      only(obj, ['contents', 'systemInstruction', 'system_instruction', 'generationConfig'], 'тело');
      var sysParts = function (si, where) { only(si, ['parts', 'role'], where); var o = { parts: arr(si.parts, where + '.parts').map(function (p, i) { only(p, ['text'], where + '.parts[' + i + ']'); return { text: T(p.text, where + '.parts[' + i + '].text') }; }) }; if (si.role != null) o.role = str(si.role, where + '.role'); return o; };
      if (obj.systemInstruction != null) out.systemInstruction = sysParts(obj.systemInstruction, 'systemInstruction');
      if (obj.system_instruction != null) out.system_instruction = sysParts(obj.system_instruction, 'system_instruction');
      out.contents = arr(obj.contents, 'contents').map(function (c, i) {
        var w = 'contents[' + i + ']'; only(c, ['role', 'parts'], w);
        return { role: str(c.role, w + '.role'), parts: arr(c.parts, w + '.parts').map(function (p, k) {
          var wp = w + '.parts[' + k + ']', key = p && (p.inline_data ? 'inline_data' : p.inlineData ? 'inlineData' : null);
          if (key) {
            only(p, [key], wp); var d = p[key]; only(d, key === 'inline_data' ? ['mime_type', 'data'] : ['mimeType', 'data'], wp + '.' + key);
            var mt = key === 'inline_data' ? d.mime_type : d.mimeType; if (IMG_MIME.indexOf(mt) < 0) throw new Bad(wp + ': тип файла ' + mt);
            b64(d.data, wp); info.images++; var o = {}; o[key] = d; return o;
          }
          only(p, ['text'], wp); return { text: T(p.text, wp + '.text') };
        }) };
      });
      if (obj.generationConfig != null) {
        var g = obj.generationConfig; only(g, ['responseMimeType', 'maxOutputTokens', 'temperature'], 'generationConfig');
        out.generationConfig = {};
        if (g.responseMimeType != null) { if (['application/json', 'text/plain'].indexOf(g.responseMimeType) < 0) throw new Bad('generationConfig.responseMimeType'); out.generationConfig.responseMimeType = g.responseMimeType; }
        if (g.maxOutputTokens != null) out.generationConfig.maxOutputTokens = num(g.maxOutputTokens, 'maxOutputTokens');
        if (g.temperature != null) out.generationConfig.temperature = num(g.temperature, 'temperature');
      }
      return { body: out, info: info };
    }
    only(obj, ['model', 'max_tokens', 'system', 'messages', 'tools', 'tool_choice', 'temperature'], 'тело');
    out.model = str(obj.model, 'model'); out.max_tokens = num(obj.max_tokens, 'max_tokens');
    if (obj.temperature != null) out.temperature = num(obj.temperature, 'temperature');
    if (obj.system != null) out.system = typeof obj.system === 'string' ? T(obj.system, 'system') : arr(obj.system, 'system').map(function (b, i) { only(b, ['type', 'text'], 'system[' + i + ']'); if (b.type !== 'text') throw new Bad('system[' + i + '].type'); return { type: 'text', text: T(b.text, 'system[' + i + '].text') }; });
    if (obj.tools != null) {   // только собственная схема приложения, байт в байт
      var own = window.__neo && window.__neo.tool;
      if (!own || JSON.stringify(obj.tools) !== JSON.stringify([own])) throw new Bad('tools: допускается только схема fill_chart приложения');
      out.tools = obj.tools;
    }
    if (obj.tool_choice != null) { only(obj.tool_choice, ['type', 'name'], 'tool_choice'); if (obj.tool_choice.type !== 'tool' || obj.tool_choice.name !== 'fill_chart') throw new Bad('tool_choice'); out.tool_choice = { type: 'tool', name: 'fill_chart' }; }
    out.messages = arr(obj.messages, 'messages').map(function (m, i) {
      var w = 'messages[' + i + ']'; only(m, ['role', 'content'], w);
      if (['user', 'assistant'].indexOf(m.role) < 0) throw new Bad(w + '.role');
      if (typeof m.content === 'string') return { role: m.role, content: T(m.content, w + '.content') };
      return { role: m.role, content: arr(m.content, w + '.content').map(function (b, k) {
        var wb = w + '.content[' + k + ']';
        if (b && b.type === 'image') {
          only(b, ['type', 'source'], wb); only(b.source, ['type', 'media_type', 'data'], wb + '.source');
          if (b.source.type !== 'base64' || IMG_MIME.indexOf(b.source.media_type) < 0) throw new Bad(wb + '.source');
          b64(b.source.data, wb); info.images++; return { type: 'image', source: b.source };
        }
        only(b, ['type', 'text'], wb); if (b.type !== 'text') throw new Bad(wb + '.type: ' + b.type);
        return { type: 'text', text: T(b.text, wb + '.text') };
      }) };
    });
    return { body: out, info: info };
  }
  function guardBody(obj, host) {
    try { return sanitize(host || 'gemini', obj); } catch (e) { if (e instanceof Bad) return { error: e.why }; throw e; }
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
    var g = guardBody(obj, /anthropic\.com/i.test(url) ? 'anthropic' : 'gemini');
    if (g.error) return Promise.reject(new Error('Запрос к ИИ не отправлен: неожиданная структура данных (' + g.error + '). Защита данных пропускает только известные поля.'));
    var go = g.info.images ? E.askPhoto(g.info.images) : Promise.resolve(true);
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
