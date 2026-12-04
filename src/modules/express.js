/* НеоДневник Pro — главный экран и экспресс-дневник.
   Диктовка → разбор по разделам → вопросы кнопками → готовый дневник в выбранный интервал.
   Карточка ОАП: значимость, «как в мире», дозы на текущую массу, обоснование в запись.
   Решение всегда за врачом: в дневник ничего не уходит без нажатия. */
(function () {
  var N = function () { return window.__neo || {}; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var norm = function (s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); };
  var pad = function (x) { return ('0' + x).slice(-2); };
  var nowHM = function () { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  var today = function () { return N().ae ? N().ae(Date.now()) : new Date().toISOString().slice(0, 10); };
  var ddmm = function (d) { return d ? d.split('-').reverse().slice(0, 2).join('.') : ''; };
  var dmy = function (d) { return d ? d.split('-').reverse().join('.') : ''; };
  var num = function (s) { if (s == null || s === '') return null; var v = parseFloat(String(s).replace(',', '.')); return isNaN(v) ? null : v; };
  var fmt = function (v, d) { if (v == null) return ''; var r = Math.round(v * Math.pow(10, d || 0)) / Math.pow(10, d || 0); return String(r).replace('.', ','); };
  var cap = function (s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); };
  var lsGet = function (k) { try { return localStorage.getItem('neo.ex.' + k); } catch (e) { return null; } };
  var lsSet = function (k, v) { try { localStorage.setItem('neo.ex.' + k, v); } catch (e) { } };
  var NA = 'не указано';

  function saveOK(k) { var f0 = window.__neoSaveFails || 0; N().save(k); return (window.__neoSaveFails || 0) === f0; }
  function kidsList() { return (N().kids() || []).filter(function (k) { return !k.out; }); }
  function getKid(id) { return (N().kids() || []).find(function (k) { return k.id === id; }); }
  function dol(k, date) { try { var v = N().G0(k, date); return v ? +v : null; } catch (e) { return null; } }
  function slotFor(hm) { return window.__neoLog ? window.__neoLog.slotFor(hm) : (N().F0 || [])[0]; }

  /* ================= РАЗБОР ДИКТОВКИ ================= */
  var R = {
    dol: [/(\d{1,3})\s*[-–]?\s*(?:е|ые|ие|ье|й)?\s*(?:сутки|суток|сут\.?|день жизни|дн[ея] жизни)/, /(?:день|сутки)\s+жизни\s*(\d{1,3})/],
    w: [/(?:масса|вес|массой)\s*(?:тела\s*)?(?:сегодня\s*)?(\d{3,4})(?:\s*г(?:р|рамм)?)?/],
    fio2: [/(?:fio2|fio₂|фио2|фио ?₂|фио два|фи о два|кислород[а-я]*)\s*[-–:]?\s*(\d{2,3})/],
    spo2: [/(?:spo2|spo₂|сатурац[а-я]*|сат\.?|сао2)\s*[-–:]?\s*(\d{2,3})/],
    hr: [/(?:чсс|пульс)\s*[-–:]?\s*(\d{2,3})/],
    rr: [/(?:чд|частота дыхани[а-я]*)\s*[-–:]?\s*(\d{2,3})/],
    t: [/(?:температур[а-я]*|(?:^|[^а-я])т)\s*[-–:]?\s*(3\d[.,]\d)/],
    bp: [/(?:(?:^|[^а-я])ад|артериальн[а-я]* давлени[а-я]*)\s*[-–:]?\s*(\d{2,3}\s*\/\s*\d{2,3}(?:\s*\/\s*\d{2,3})?)/],
    peep: [/(?:peep|пдкв|пэп)\s*[-–:]?\s*(\d{1,2}(?:[.,]\d)?)/],
    pip: [/(?:\bpip|пик[а-я]* давлени[а-я]*)\s*[-–:]?\s*(\d{1,2})/],
    map: [/(?:\bmap|(?:^|[^а-я])мап|средн[а-я]* давлени[а-я]*)\s*[-–:]?\s*(\d{1,2}(?:[.,]\d)?)/],
    pda: [/(?:оап|открыт[а-я]* артериальн[а-я]* проток[а-я]*|артериальн[а-я]* проток[а-я]*|(?:^|[^а-я])пда(?![а-я])|\bpda\b)/],
    pdaD: [/(?:оап|проток[а-я]*|пда|\bpda\b)[^.;]{0,40}?(\d(?:[.,]\d{1,2})?)\s*мм/],
    lpao: [/(?:лп\s*\/\s*ао|лп\s*к\s*ао|лп на ао|la\s*\/\s*ao)\s*[-–:]?\s*(\d(?:[.,]\d{1,2})?)/]
  };
  var MODES = [
    [/вч\s*ивл|вчо|вчосц|hfov|высокочастотн[а-я]*/, 'ВЧ ИВЛ', 'inv'],
    [/ивл|a\/c|\bsimv\b|\bippv\b|\bpsv\b|интубирован[а-я]*|на аппарат[а-я]*/, 'ИВЛ', 'inv'],
    [/nippv|ниппв|нипв|неинвазивн[а-я]* ивл|bipap|бипап|дуопап|duopap/, 'неинвазивная ИВЛ (NIPPV)', 'niv'],
    [/cpap|сипап|сипэп|сепап|сипап[а-я]*/, 'CPAP', 'niv'],
    [/hfnc|высокопоточн[а-я]*|канюл[а-я]*/, 'высокопоточные канюли', 'o2'],
    [/самостоятельн[а-я]* дыш[а-я]*|самостоятельн[а-я]* дыхани[а-я]*|без респираторн[а-я]* поддержк[а-я]*|на воздухе|дышит сам/, 'самостоятельное дыхание', 'none'],
    [/кислородн[а-я]* палатк[а-я]*|кислород через маску|потоков[а-я]* кислород/, 'дотация кислорода', 'o2']
  ];
  var ORDN = { 'перв': 1, 'втор': 2, 'трет': 3, 'четверт': 4, 'пят': 5, 'шест': 6, 'седьм': 7, 'восьм': 8, 'девят': 9, 'десят': 10, 'одиннадцат': 11, 'двенадцат': 12, 'тринадцат': 13, 'четырнадцат': 14, 'пятнадцат': 15, 'шестнадцат': 16, 'семнадцат': 17, 'восемнадцат': 18, 'девятнадцат': 19, 'двадцат': 20 };
  var ORD = /(одиннадцат|двенадцат|тринадцат|четырнадцат|пятнадцат|шестнадцат|семнадцат|восемнадцат|девятнадцат|двадцат|перв|втор|трет|четверт|пят|шест|седьм|восьм|девят|десят)[а-я]*\s+(?:сутки|сут|день жизни|дн[яе] жизни)/;
  function grab(low, list) { for (var i = 0; i < list.length; i++) { var m = list[i].exec(low); if (m) return m[1]; } return null; }
  function phrase(low, re) { var m = re.exec(low); return m ? m[1].replace(/\s+/g, ' ').trim() : null; }

  // Факт кормления сохраняем в формулировке врача, но не переносим в план.
  var FEED_VOL = /(?:кормлени[а-я]*|энтеральн[а-я]*|питани[а-я]*|грудн[а-я]* молок[а-я]*|смес[а-я]*|сцеж[а-я]*|(?:^|[^а-я])сгм)[^.;]{0,40}?(\d+(?:[.,]\d+)?)\s*мл/;
  var FEED_REF = /кормлен|питан|молок|смес|энтеральн|(?:^|[^а-я])сгм(?:$|[^а-я])/;
  var FEED_FACT = /фактически|по факту|(?:^|[^а-я])факт\s*:|введен|ввели|ввел|получил|получает|дают|дан[ао]?\s+\d|дали|скорм|проведен|провели|проводилос|пропущен|пропустил|отменен|не состоялос/;
  var FEED_PLAN = /план|назнач|предстоит|рекоменд|(?:^|[^а-я])по\s+\d+(?:[.,]\d+)?\s*мл|каждые\s+\d+\s*ч/;
  var FEED_OFF = /(?:кормлени[а-я]*|энтеральн[а-я]*)\s+не\s+(?:проводит|получа)|(?:^|[^а-я])голод(?:$|[^а-я])|энтерально не|(?:^|[^а-я])нпо(?:$|[^а-я])|ничего через рот/;
  function dictated(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); }
  function phrases(s) {
    return String(s || '').replace(/([.!?;])\s+/g, '$1\u0001')
      .split(/\u0001|\n+|;\s*|,\s*(?=(?:(?:а|но)\s+)?(?:фактически|факт\s*:|по факту|по плану|план(?:\s|:)|(?:в\s+\d{1,2}:\d{2}\s+)?(?:не\s+)?(?:введен|проведен|пропущен)))/i)
      .map(function (x) { return x.trim().replace(/[.;]+$/, ''); }).filter(Boolean);
  }
  function unsafeFeedVolume(x) {
    return (FEED_OFF.test(x) && FEED_PLAN.test(x)) ||
      (FEED_REF.test(x) && (FEED_FACT.test(x) || (FEED_VOL.test(x) && !FEED_PLAN.test(x))));
  }
  function tubeProcedure(x) {
    return /зонд[а-я]*/.test(x) && /переустанов|установ|замен|извлек|извлеч|удал|поставл|введен|ввели|провер[еи]/.test(x);
  }

  function parse(text, kid) {
    var low = norm(text), o = { raw: text };
    o.dol = num(grab(low, R.dol)); if (o.dol == null) { var om = ORD.exec(low); if (om) o.dol = ORDN[om[1]]; } o.w = num(grab(low, R.w));
    o.fio2 = num(grab(low, R.fio2)); o.spo2 = num(grab(low, R.spo2)); o.hr = num(grab(low, R.hr)); o.rr = num(grab(low, R.rr));
    o.t = grab(low, R.t); o.bp = (grab(low, R.bp) || '').replace(/\s+/g, '') || null;
    o.peep = grab(low, R.peep); o.pip = grab(low, R.pip); o.map = grab(low, R.map);
    if (o.fio2 && o.fio2 < 21) o.fio2 = null;
    for (var i = 0; i < MODES.length; i++) if (MODES[i][0].test(low)) { o.mode = MODES[i][1]; o.modeK = MODES[i][2]; break; }
    if (o.fio2 === 21 && !o.mode) { o.mode = 'самостоятельное дыхание'; o.modeK = 'none'; }
    var st = /состояни[а-я]*\s+(?:ребенка\s+)?(крайне тяжел[а-я]*|тяжел[а-я]*|средн[а-я]*(?: степени)?(?: тяжести)?|удовлетворительн[а-я]*|стабильн[а-я]*)/.exec(low);
    if (st) o.state = /крайне/.test(st[1]) ? 'крайне тяжёлое' : /средн/.test(st[1]) ? 'средней тяжести' : /тяж/.test(st[1]) ? 'тяжёлое' : /удовл/.test(st[1]) ? 'удовлетворительное' : 'стабильное';
    o.abd = phrase(low, /живот[а-я]*\s+((?:не\s+)?(?:мягк|вздут|напряж|безболезн|болезн|доступ|увелич|умерен|плотн|запавш|ладьевид|выбуха)[а-я]*(?:(?:\s*,\s*|\s+и\s+|\s+)(?:не\s+)?(?:мягк|вздут|напряж|безболезн|болезн|доступ|увелич|умерен|плотн|пальпац)[а-я]*)*)/);
    var fl = phrases(text).map(dictated).filter(function (x) { return !unsafeFeedVolume(x); });
    var fl0 = fl.find(function (x) { return FEED_VOL.test(x); }) || '';
    var fm = FEED_VOL.exec(fl0); if (fm) o.feed = fm[1].replace('.', ',');
    var ff = /(?:каждые|через)\s*(\d)\s*(?:ч|час)/.exec(fl0); if (ff) o.feedQ = ff[1];
    var fi = /(?:нараст[а-я]*|наращива[а-я]*|увелич[а-я]*|прибавл[а-я]*|добавл[а-я]*)[^.;]{0,30}?(?:по|на)?\s*\+?\s*(\d+(?:[.,]\d)?)\s*мл/.exec(fl0) || /(?:^|[\s(,])(?:\+|плюс)\s*(\d+(?:[.,]\d)?)\s*мл/.exec(fl0);
    if (fi) o.feedInc = fi[1].replace('.', ',');
    var fx = /(?:кормлени|нараст|наращива|увелич)[^.;]{0,60}?до\s*(\d+(?:[.,]\d)?)\s*мл/.exec(fl0); if (fx) o.feedMax = fx[1].replace('.', ',');
    if (/(?:через|по)\s+(?:ж\/?\s?зонд|желудочн[а-я]* зонд|зонд)/.test(fl0)) o.feedRt = 'зонд'; else if (/сос[её]т|из бутылочк|из соски|прикладыва|грудь/.test(fl0)) o.feedRt = 'сам';
    if (/(?:^|[^а-я])сгм(?![а-я])|сцеж[а-я]* грудн/.test(fl0)) o.feedTp = 'СГМ'; else if (/донорск[а-я]* молок/.test(fl0)) o.feedTp = 'донорское молоко'; else if (/смес[а-я]*/.test(fl0)) o.feedTp = 'смесь'; else if (/грудн[а-я]* молок/.test(fl0)) o.feedTp = 'грудное молоко';
    var iv = /(?:инфузи[а-я]*|в\/в|внутривенн[а-я]*|парентеральн[а-я]*)[^.;]{0,30}?(\d{2,4})\s*мл/.exec(low); if (iv) o.iv = iv[1];
    var nv = /неврологическ[а-я]*\s+статус[а-я]*\s*[:\-–]?\s*([^.;]+)/.exec(low); if (nv) o.neuro = nv[1].trim();
    var fw = fl0 || fl.find(function (x) { return FEED_REF.test(x); }) || '';
    if (/не переносит|не усваива|застой|сбрасыва|по зонду сброс|рвот[а-я]*|срыгив[а-я]*|желудочн[а-я]* остат/.test(fw)) o.tol = 'no'; else if (/переносит|усваива|без остатк/.test(fw)) o.tol = 'yes';
    if (fl.some(function (x) { return FEED_OFF.test(x); })) o.feed = '0';
    var dm = /диурез[а-я]*\s*[-–:]?\s*(\d+(?:[.,]\d)?)\s*(?:мл\s*\/\s*кг\s*\/\s*ч|мл\/кг\/час|мл\/кг)/.exec(low);
    if (dm) o.diur = dm[1].replace('.', ',') + ' мл/кг/ч';
    else { var dw = /диурез[а-я]*\s+(адекватн[а-я]*|достаточн[а-я]*|сохран[а-я]*|снижен[а-я]*|олигури[а-я]*|норм[а-я]*|не было|отсутств[а-я]*)/.exec(low); if (dw) o.diur = /снижен|олиг/.test(dw[1]) ? 'снижен' : /не было|отсутств/.test(dw[1]) ? 'не было' : 'адекватный'; }
    if (/стул[а-я]*\s+(?:не было|отсутств[а-я]*|нет)|стула не было|без стула/.test(low)) o.stool = 'не было';
    else { var sm = /стул[а-я]*\s+(был[а-я]*|меконий[а-я]*|переходн[а-я]*|желт[а-я]*|кашиц[а-я]*|жидк[а-я]*|с примес[а-я]*[а-я ]*|после клизм[а-я]*)/.exec(low); if (sm) o.stool = /^был/.test(sm[1]) ? 'был' : sm[1]; }
    // остальное, что сказано, — отдельными фразами, чтобы ничего не потерять
    o.kid = kid || null;
    return o;
  }
  // фразы-события (назначения, процедуры) — для проверки по протоколам и для текста
  var EVW = /назнач|начат|начал|ввел|введен|вводим|отмен|сурфактант|куросурф|порактант|ампицил|гентамиц|амоксиц|меропен|ванкомиц|пеницил|цефотакс|метронидаз|иммуноглобул|интубир|экстубир|переведен|переливан|трансфуз|пункц|катетер|ибупрофен|парацетамол|индометац|допамин|добутамин|адреналин|норадреналин|милринон|фуросемид|кофеин/;
  function eventPhrases(text) {
    return phrases(text).filter(function (x) {
      var y = dictated(x);
      return unsafeFeedVolume(y) || tubeProcedure(y) || (EVW.test(y) && !/(оап|проток)/.test(y));
    });
  }

  /* ================= ФАКТЫ СО ВРЕМЕНЕМ ИЗ ДИКТОВКИ (Issue #29) =================
     Фразы с явным временем («план с 21:05», «фактически в 21:00 введено … 12 мл», «в 23:55 переустановлен зонд») — это
     НЕ время осмотра. Программа лишь предлагает их врачу; записывается только то, что врач отметил галочкой (по умолчанию
     — ничего), и записывается со своим временем: план — началом плана, факт кормления — в гидробаланс (как отметка),
     процедура — событием клинической памяти. Неясная фраза остаётся только в тексте. Время и статус не угадываются. */
  var lowN = function (s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); };
  var hmN = function (s) { var m = /^(\d{1,2})[:.](\d{2})$/.exec(s); if (!m || +m[1] > 23 || +m[2] > 59) return null; return ('0' + m[1]).slice(-2) + ':' + m[2]; };
  var hash6 = function (s) { var h = 5381; s = String(s); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
  var PROCV = /переустановлен|установлен|санац|санирован|катетериз|промыт|пункци|проведен|выполнен/;
  function timedFrom(text) {
    var out = [], plan = null, warn = [];
    String(text || '').replace(/([.!?;])\s+/g, '$1\u0001').split(/\u0001|\n+/).forEach(function (raw) {
      var c = raw.trim().replace(/[.;]+$/, ''); if (!c) return;
      var n = lowN(c), mp = /(?:^|\s)план\s+с\s+(\d{1,2}[:.]\d{2})(?!\d)/.exec(n);
      if (mp) { var hp = hmN(mp[1]); if (hp && !plan) plan = { k: 'plan', hm: hp, text: c }; return; }
      var mt = /(?:^|\s)в\s+(\d{1,2}[:.]\d{2})(?!\d)/.exec(n), h = mt && hmN(mt[1]); if (!h) return;
      var ml = /(\d+(?:[.,]\d+)?)\s*мл/.exec(n);
      if (/введен|введён|получил|выпил|съел/.test(n) && ml && !/(^|\s)план(\s|$)/.test(n)) { out.push({ k: 'fact', hm: h, ml: ml[1].replace(',', '.'), text: c }); return; }
      if (PROCV.test(n)) { out.push({ k: 'proc', hm: h, text: cap(c.replace(/^\s*в\s+\d{1,2}[:.]\d{2}\s*[,:—-]?\s*/i, '')) }); return; }
      if (/cpap|ивл|nippv|канюл|fio2|peep/.test(n)) warn.push('«' + c + '»: поддержка/параметры записываются временем осмотра — время ' + h + ' из фразы не используется; при необходимости внесите отдельным событием.');
    });
    if (plan) out.unshift(plan);
    out.forEach(function (x) { x.id = 'tf' + hash6(x.k + '|' + x.hm + '|' + (x.ml || '') + '|' + x.text); });
    return { items: out, warn: warn };
  }
  var tfLabel = function (x) { return x.k === 'plan' ? 'План с ' + x.hm + ' (время начала плана)' : x.k === 'fact' ? 'В ' + x.hm + ' введено ' + String(x.ml).replace('.', ',') + ' мл (факт → гидробаланс)' : 'В ' + x.hm + ': ' + x.text + ' (процедура → клиническая память)'; };
  // выбранное врачом → части для журнала (plan, procs) и гидробаланса (facts)
  function tfSel(items) {
    var on = (items || []).filter(function (x) { return x && x.on; }), pl = on.filter(function (x) { return x.k === 'plan'; })[0];
    return { planFrom: pl ? pl.hm : null, procs: on.filter(function (x) { return x.k === 'proc'; }).map(function (x) { return { hm: x.hm, text: x.text }; }), facts: on.filter(function (x) { return x.k === 'fact'; }) };
  }
  // факт кормления → отметка гидробаланса со своим временем; уже есть такая же отметка — не дублируется; результат — по каждому
  function tfFacts(kid, date, facts) {
    var res = { ids: [], fail: [] }, k = getKid(kid);
    (facts || []).forEach(function (x) {
      var id = 'xf-' + hash6(kid + '|' + date + '|' + x.hm + '|' + x.ml), cal = x.hm < '08:30' ? nextDay(date) : date;
      if (k && (k.fluid || []).some(function (f) { return f.kind === 'feed' && !f.void && f.date === cal && f.hm === x.hm && f.id !== id; })) { res.fail.push('в ' + x.hm + ' отметка кормления уже есть — не дублируется'); return; }
      var r; try { r = fluidAdd(kid, { kind: 'feed', date: date, hm: x.hm, st: 'given', ml: x.ml, id: id }); } catch (e) { r = { ok: false, why: 'ошибка' }; }
      if (r && r.ok) res.ids.push(id); else res.fail.push('в ' + x.hm + ': ' + ((r && r.why) || 'не записано'));
    });
    return res;
  }

  /* ================= КАРТОЧКИ ЗАБОЛЕВАНИЙ (conds.js) ================= */
  var C = function () { return window.__neoConds; };
  // Единый вход расчёта доз: только строгие конечные положительные числа; масса — ТЕКУЩАЯ, названная врачом (масса при рождении для доз не подставляется);
  // возраст/срок не подставляются нулями — null означает «неизвестно», и режимы, зависящие от них, не выбираются.
  function numS(x) { if (x == null) return null; if (typeof x === 'number') return isFinite(x) && x > 0 ? x : null; var s = String(x).trim(); if (!/^\d+(?:[.,]\d+)?$/.test(s)) return null; var v = parseFloat(s.replace(',', '.')); return isFinite(v) && v > 0 ? v : null; }
  // Сутки жизни — отдельный валидатор (домен другой, чем у массы). Уточнение врача-владельца 30.11.2026:
  // «Дамумед считает с 0 суток, но фактически — с 1». Поэтому:
  //  • ввод/диктовка и текст для Дамумед — счёт С НУЛЯ (день рождения = 0-е сутки), b.dol0;
  //  • клиника (выбор режимов и границы карточек) — ФАКТИЧЕСКИЕ сутки, счёт с 1, b.dol = dol0 + 1 (как G0 в app.js);
  //  • на экране оба числа подписаны явно. Клинические пороги не менялись.
  // Дробь, отрицательное, текст → null. Введённые сутки, расходящиеся с датой рождения, — конфликт: режим по возрасту не выбирается.
  function dolS(x) { if (x == null || x === '') return null; var s = String(x).trim(); if (!/^\d{1,3}$/.test(s)) return null; return +s; }
  function dol0(k, date) { var v = dol(k, date); return v != null ? dolS(v - 1) : null; }
  function base(E) {
    var k = E.kid && E.kid !== '-' ? getKid(E.kid) : null, typedRaw = E.f.dol, hasTyped = typedRaw != null && typedRaw !== '';
    var typed = hasTyped ? dolS(typedRaw) : null, calc = k ? dol0(k, E.date) : null, issue = null;
    if (hasTyped && typed == null) issue = 'invalid';
    else if (typed != null && calc != null && typed !== calc) issue = 'conflict';
    var d0 = issue ? null : (typed != null ? typed : calc);
    return { k: k, ga: k ? numS(k.ga) : null, dol: d0 != null ? d0 + 1 : null, dol0: d0, dolIssue: issue, dolCalc: calc, w: numS(E.f.w), wBasis: numS(E.f.w) ? 'current' : null, wBirth: k ? numS(k.bw) : null, f: E.f, date: E.date };
  }
  function cctx(E, e) { var d = C().by[e.id]; return d.ctx(e.st, base(E)); }
  function ctext(E, e) {
    var d = C().by[e.id], c = cctx(E, e), t = d.text(c, e.tact) || '';
    if (e.tact) { var l = C().line(d, c, e.tact, e.why); if (l) t += (t ? ' ' : '') + l; }
    return t;
  }
  /* ================= СМЕНА 08:30–08:30 и черновики интервалов ================= */
  // Интервал, который ещё не наступил (или наступил, но врач по нему ничего не ввёл), — только черновик:
  // в дневник он попадает после подтверждения врачом. Осмотр и факт заранее не пишутся.
  var SHIFT0 = 510; // 08:30
  function shiftDate(date, hm) { return hm && hm < '08:30' && N().prev ? N().prev(date) : date; }
  function slotStart(slot) { var a = hm2m(String(slot).split(/[–-]/)[0]); return a < SHIFT0 ? a + 1440 : a; }
  function nowRel(date) { var t = today(), m = hm2m(nowHM()); if (t === date) return m; if (N().prev && N().prev(t) === date) return m + 1440; return t > date ? 1e6 : -1; }
  var slotDue = function (date, slot) { return slotStart(slot) <= nowRel(date); };
  // строгое ЧЧ:ММ; для границ интервала допускается 24:00 («21:00–24:00»)
  function hmStrict(s, bound) { var m = /^(\d{2}):(\d{2})$/.exec(s || ''); if (!m || +m[2] > 59) return null; var h = +m[1]; if (h > 23 && !(bound && h === 24 && +m[2] === 0)) return null; return h * 60 + +m[2]; }
  // границы интервала в минутах от начала суток смены (08:30 → 510 … 08:30 следующего дня → 1950); null — интервал не распознан
  function slotBounds(slot) {
    var p = String(slot || '').split(/[–-]/); if (p.length !== 2) return null;
    var a = hmStrict(p[0].trim(), true), b = hmStrict(p[1].trim(), true); if (a == null || b == null) return null;
    if (a < SHIFT0) a += 1440; if (b <= SHIFT0) b += 1440;
    return b > a ? [a, b] : null;
  }
  // время осмотра врача: корректное ЧЧ:ММ, внутри [начало, конец) интервала и не в будущем
  function examOk(date, slot, hm) {
    var t = hmStrict(hm), ab = slotBounds(slot); if (t == null || !ab) return false;
    if (t < SHIFT0) t += 1440;
    return t >= ab[0] && t < ab[1] && t <= nowRel(date);
  }
  // единые ворота записи в дневник — для всех интервалов, обоих режимов и копирования
  function gate(date, slot, exam) {
    if (!slotDue(date, slot)) return { ok: false, why: 'future' };
    if (!examOk(date, slot, exam)) return { ok: false, why: 'exam' };
    return { ok: true };
  }
  // время осмотра всегда видно в тексте, в любом формате (с абзацами, одним абзацем, после правки врача)
  function withExam(text, hm) {
    text = String(text || ''); if (!hm) return text;
    if (text.indexOf('Осмотр в ' + hm) >= 0) return text;
    var tag = 'Осмотр в ' + hm + '.', i = text.indexOf('\n\n');
    return i < 0 ? tag + ' ' + text : text.slice(0, i + 2) + tag + ' ' + text.slice(i + 2);
  }
  // осмотр хранится и структурно: e.exams[интервал] = { hm, at }
  function markExam(e, slot, hm) { e.exams = e.exams || {}; e.exams[slot] = { hm: hm, at: Date.now(), src: 'express' }; }
  // события и план — отдельно от осмотра: без времени осмотра, но с явной пометкой «без осмотра»
  function evPlanText(E) {
    var fp = feedPlan(E), p = [];
    if (E.events && E.events.length) p.push(E.events.map(function (x) { return cap(x.replace(/[.\s]+$/, '')) + '.'; }).join(' '));
    if (fp) p.push('План лечения: ' + feedPlanLine(E, fp));
    return p.length ? 'Без осмотра — события и план: ' + p.join(' ') : '';
  }
  // что сказано про сам интервал (заметка врача): смена поддержки, пропущенное кормление
  function slotFacts(v) {
    var t = String((v && v.note) || '').trim(); if (!t) return {};
    var o = parse(t), low = norm(t);
    return { mode: o.mode, modeK: o.modeK, missed: o.feed === '0' || /пропущ|не кормил|не получал[а-я]* (?:кормлен|питани)|кормлени[а-я]* (?:не (?:провод|был|дава)|отмен|пропущ)|отменен[а-я]* кормлен/.test(low) };
  }
  var vsHas = function (v) { return !!v && Object.keys(v).some(function (x) { return String(v[x] || '').trim(); }); };

  /* ================= КОРМЛЕНИЕ: наращивание и мл/кг/сут ================= */
  var ml = function (v) { return (Math.round(v * 10) / 10).toFixed(1).replace('.', ','); };
  var hm2m = function (s) { var m = /(\d{1,2}):(\d{2})/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : 0; };
  function feedPlan(E) {
    var f = E.f, v0 = num(f.feed); if (v0 == null || v0 === 0) return null;
    var k = E.kid && E.kid !== '-' ? getKid(E.kid) : null, w = num(f.w) || (k ? num(k.bw) : null);
    var q = num(f.feedQ) || 3, n = Math.max(1, Math.round(24 / q)), inc = num(f.feedInc) || 0, mx = num(f.feedMax);
    var F0 = N().F0 || [], s0 = hm2m((F0[0] || '08:30').split(/[–-]/)[0]), first = Math.ceil(s0 / 60) * 60, vols = [], times = [];
    for (var i = 0; i < n; i++) { var v = v0 + i * inc; if (mx != null && v > mx) v = mx; vols.push(Math.round(v * 10) / 10); times.push(first + i * q * 60); }
    var tot = vols.reduce(function (a, b) { return a + b; }, 0), iv = num(f.iv);
    var r = { v0: v0, q: q, n: n, inc: inc, mx: mx, vols: vols, times: times, tot: Math.round(tot * 10) / 10, w: w, wSrc: num(f.w) ? 'масса из диктовки' : (w ? 'масса при рождении' : ''), last: vols[vols.length - 1] };
    if (w) { r.mlkg = tot / (w / 1000); if (iv) { r.ivkg = iv / (w / 1000); r.allkg = r.mlkg + r.ivkg; } }
    r.iv = iv;
    return r;
  }
  // объём на кормлениях внутри интервала («12:00–15:00»)
  function slotVols(fp, slot) {
    var p = slot.split(/[–-]/), a = hm2m(p[0]), b = hm2m(p[1]) || 1440, base = fp.times[0] - 60;
    if (a < base) a += 1440; if (b <= a) b += 1440;
    var v = []; fp.times.forEach(function (t, i) { if (t >= a && t < b) v.push(fp.vols[i]); });
    return v;
  }
  function volTxt(v) { if (!v.length) return ''; var lo = Math.min.apply(null, v), hi = Math.max.apply(null, v); return lo === hi ? ml(lo) : ml(lo) + '–' + ml(hi); }
  function feedBox(E) {
    var fp = feedPlan(E);
    if (!fp) return '<p class="meta">Скажите объём кормления — посчитаю наращивание и мл/кг/сут.</p>';
    return '<div class="ex-fcalc"><p><b>' + fp.n + ' кормлений</b> каждые ' + fmt(fp.q) + ' ч: ' + fp.vols.map(function (v) { return fmt(v, 1); }).join(' → ') + ' мл</p>' +
      '<p>За сутки энтерально: <b>' + fmt(fp.tot, 1) + ' мл</b>' + (fp.mlkg != null ? ' = <b>' + fmt(fp.mlkg, 0) + ' мл/кг/сут</b>' : '') + '</p>' +
      (fp.ivkg != null ? '<p>В/в ' + fp.iv + ' мл = ' + fmt(fp.ivkg, 0) + ' мл/кг/сут · всего жидкости <b>' + fmt(fp.allkg, 0) + ' мл/кг/сут</b></p>' : '') +
      (fp.w ? '<p class="ex-src">Расчёт на массу ' + fp.w + ' г' + (num(E.f.w) ? '' : ' (при рождении — укажите текущую, если другая)') + '. Первое кормление — в начале утреннего интервала.</p>' : '<p class="ex-src">Укажите массу — посчитаю мл/кг/сут.</p>') + '</div>';
  }
  function fdraw() { var el = document.getElementById('exFeed'); if (el && E) el.innerHTML = feedBox(E); }
  function feedPlanLine(E, fp) {
    var f = E.f;
    return 'Энтеральное кормление' + (f.feedTp ? ' ' + f.feedTp : '') + ' по ' + ml(fp.v0) + ' мл' + (f.feedRt === 'зонд' ? ' через ж/зонд' : '') + ' каждые ' + fmt(fp.q) + ' ч' +
      (fp.inc ? ' с наращиванием по ' + ml(fp.inc) + ' мл на каждое кормление' + (fp.mx != null ? ' до ' + ml(fp.mx) + ' мл' : '') : '') +
      '; расчётный объём за сутки ' + fmt(fp.tot, 1) + ' мл' + (fp.mlkg != null ? ' (' + fmt(fp.mlkg, 0) + ' мл/кг/сут)' : '') + '.' +
      (fp.ivkg != null ? ' Инфузионная терапия ' + fp.iv + ' мл/сут (' + fmt(fp.ivkg, 0) + ' мл/кг/сут), общий объём жидкости ' + fmt(fp.allkg, 0) + ' мл/кг/сут.' : '');
  }
  var B = '___';
  var has = function (x) { return x != null && x !== ''; };
  function vitals(v, inv) { return 'ЧД – ' + (inv ? 'ИВЛ' : (has(v.rr) ? v.rr : B)) + '  ЧСС – ' + (has(v.hr) ? v.hr : B) + '  Т – ' + (has(v.t) ? String(v.t).replace('.', ',') : B) + '  АД – ' + (has(v.bp) ? v.bp : B) + ' мм рт. ст.  Sat – ' + (has(v.spo2) ? v.spo2 : B) + '%'; }
  var DYN = { stab: 'без отрицательной динамики', pos: 'с положительной динамикой', neg: 'с отрицательной динамикой' };

  /* ================= ФАКТ ВВЕДЕНИЯ ЖИДКОСТИ: только подтверждённые события ================= */
  // k.fluid[] = { id, kind:'feed'|'iv'|'wt', date, hm, ml | g, st:'given'|'partial'|'skipped'|'cancelled', ts, src }
  // Неизвестное не равно нулю и не равно плану: нет события — в тексте «___». Масса — только с датой измерения.
  var FKIND = { feed: 'Кормление', iv: 'В/в инфузия', wt: 'Масса' }, FST = { given: 'введено', partial: 'введено частично / прервано', skipped: 'пропущено', cancelled: 'отменено' };
  var nextDay = function (d) { var t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  function fRel(x) { var t = hm2m(x.hm); return t < SHIFT0 ? t + 1440 : t; }
  var active = function (x) { return !x.void; }; // отменённые/исправленные события остаются в истории, но в расчёт не входят
  function fluidEvents(k, date, all) { return ((k && k.fluid) || []).filter(function (x) { return x.kind !== 'wt' && shiftDate(x.date, x.hm) === date && (all || active(x)); }).sort(function (a, b) { return fRel(a) - fRel(b); }); }
  // масса: «на утро» — только измерение с назначением «утренняя» в эту смену; иное измерение не подменяет утреннее
  function weightPick(k, date) {
    var w = ((k && k.fluid) || []).filter(function (x) { return x.kind === 'wt' && active(x) && shiftDate(x.date, x.hm) <= date; }).sort(function (a, b) { return (a.date + a.hm) < (b.date + b.hm) ? -1 : 1; });
    var m = w.filter(function (x) { return x.purpose === 'morning' && shiftDate(x.date, x.hm) === date; });
    return { morning: m.length ? m[m.length - 1] : null, last: w.length ? w[w.length - 1] : null };
  }
  function fluidFact(k, date) {
    var ev = fluidEvents(k, date), out = {};
    ['feed', 'iv'].forEach(function (kd) {
      var a = ev.filter(function (x) { return x.kind === kd; });
      var done = a.filter(function (x) { return x.st === 'given' || x.st === 'partial'; });
      out[kd] = { n: a.length, done: done.length, partial: a.filter(function (x) { return x.st === 'partial'; }).length, off: a.filter(function (x) { return x.st === 'skipped' || x.st === 'cancelled'; }).length,
        ml: Math.round(done.reduce(function (t, x) { return t + (+x.ml || 0); }, 0) * 10) / 10 };
    });
    return out;
  }
  // сумма зарегистрированных введений и полнота периода — разное: полнота подтверждается только отметкой всех плановых кормлений
  function factTxt(a, planN, noun) {
    if (!a.n) return B + ' мл (событий нет)';
    var reg = a.done ? 'зарегистрировано ' + ml(a.ml) + ' мл по ' + a.done + ' подтверждённым ' + noun : 'введений не зарегистрировано; итог за период ' + B + ' мл';
    return reg + (planN && a.done ? ' из ' + planN + ' плановых' : '') + (a.partial ? ' (частично/прервано: ' + a.partial + ')' : '') + (a.off ? ', пропущено/отменено ' + a.off : '') +
      (planN && a.n >= planN ? '' : '; полнота периода не подтверждена — по остальному данных нет');
  }
  function validHm(h) { var m = /^(\d{1,2}):(\d{2})$/.exec(h || ''); return !!m && +m[1] <= 23 && +m[2] <= 59; }
  function validDate(d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return false; var t = new Date(d + 'T00:00:00Z'); return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; }
  function numOk(x) { if (x == null || String(x).trim() === '') return null; var n = Number(String(x).replace(',', '.')); return isFinite(n) ? n : null; }
  // event_time = date+hm (когда было), document_time = ts (когда записано); исправление = отмена исходного (void) + новое событие с from
  function fluidAdd(kid, o) {
    var k = getKid(kid); if (!k) return { ok: false, why: 'нет ребёнка' };
    var kind = o.kind, st = kind === 'wt' ? 'given' : o.st;
    if (!FKIND[kind]) return { ok: false, why: 'Неизвестный тип' };
    if (!validDate(o.date)) return { ok: false, why: 'Неверная дата' };
    if (!validHm(o.hm)) return { ok: false, why: 'Укажите время ЧЧ:ММ (00–23 : 00–59)' };
    var hm = pad2(o.hm), date = hm2m(hm) < SHIFT0 ? nextDay(o.date) : o.date, v;
    if (kind === 'wt') {
      v = numOk(o.g); if (v == null || v <= 0) return { ok: false, why: 'Масса в граммах — положительное число' };
      if (o.purpose !== 'morning' && o.purpose !== 'other') return { ok: false, why: 'Укажите назначение массы: утренняя или другая' };
    } else {
      if (!FST[st]) return { ok: false, why: 'Укажите статус' };
      if (st === 'given' || st === 'partial') { v = numOk(o.ml); if (v == null || v < 0) return { ok: false, why: 'Укажите объём в мл — число от 0' }; }
    }
    var rel = hm2m(hm); if (rel < SHIFT0) rel += 1440; if (rel > nowRel(o.date)) return { ok: false, why: 'Время в будущем — факт записать нельзя' };
    if (o.from && !((k.fluid || []).some(function (x) { return x.id === o.from; }))) return { ok: false, why: 'Исходное событие не найдено' };
    var it = { id: o.id || ('f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)), kind: kind, date: date, hm: hm, ts: Date.now(), src: 'express' };
    if (o.from) it.from = o.from;
    if (kind === 'wt') { it.g = v; it.purpose = o.purpose; } else { it.st = st; if (st === 'given' || st === 'partial') it.ml = v; }
    k.fluid = k.fluid || [];
    if (k.fluid.some(function (x) { return x.id === it.id; })) return { ok: true, it: it, dup: true };
    k.fluid.push(it);
    if (!saveOK(k)) { k.fluid = k.fluid.filter(function (x) { return x.id !== it.id; }); if (!k.fluid.length) delete k.fluid; return { ok: false, why: 'Не сохранено — память заполнена' }; }
    return { ok: true, it: it, cm: cmFluid(k) };
  }
  // гидробаланс сохранён → отметки кормлений в клиническую память (эксперимент, под флагом). Отказ журнала не откатывает
  // гидробаланс: он показывается, а синхронизация идемпотентно повторяется при следующем запуске приложения.
  function cmFluid(k) {
    var M = window.__neoMemory, st = M && M.store; if (!st || !st.syncFluid || !st.flagOn || !st.flagOn()) return 'off';
    var r; try { r = st.syncFluid(k); } catch (e) { r = null; } return r && r.ok ? 'ok' : 'failed';
  }
  // «удаление» — только версионная отмена с причиной; история остаётся
  function fluidVoid(kid, id, reason) {
    var k = getKid(kid), x = k && (k.fluid || []).filter(function (q) { return q.id === id; })[0];
    if (!x) return { ok: false, why: 'Событие не найдено' };
    if (x.void) return { ok: true, dup: true };
    if (!reason || !String(reason).trim()) return { ok: false, why: 'Укажите причину отмены или исправления' };
    x.void = { at: Date.now(), reason: String(reason).trim(), by: 'express' };
    if (saveOK(k)) return { ok: true, cm: cmFluid(k) };
    delete x.void; return { ok: false, why: 'Не сохранено — память заполнена' };
  }
  // записанный дневник хранит отпечаток источников гидробаланса; если события потом менялись — запись устарела
  function hydroIds(k, date) { var w = weightPick(k, date); return fluidEvents(k, date).map(function (x) { return x.id; }).concat(w.morning ? [w.morning.id] : []).sort(); }
  function stampHydro(k, e, date) { e.hsrc = { at: Date.now(), ids: hydroIds(k, date) }; }
  function hydroStale(k, date) { var e = k && k.days && k.days[date]; if (!e || !e.hsrc) return false; return JSON.stringify(e.hsrc.ids) !== JSON.stringify(hydroIds(k, date)); }
  var HY_RE = /Гидробаланс \(смена[^\n]*/;
  function refreshHydro(text, hy, k, date) { if (!hy) return text; var h = hydro({ iv: hy.iv }, hy.fp, k, date); return HY_RE.test(text) ? text.replace(HY_RE, function () { return h; }) : text.replace(/\s+$/, '') + '\n\n' + h; }
  function pad2(hm) { var m = /^(\d{1,2}):(\d{2})$/.exec(hm); return ('0' + m[1]).slice(-2) + ':' + m[2]; }
  function hydro(f, fp, k, date) {
    var fa = fluidFact(k, date), w = weightPick(k, date), wt, d0 = new Date(), cut = ddmm(d0.getFullYear() + '-' + ('0' + (d0.getMonth() + 1)).slice(-2) + '-' + ('0' + d0.getDate()).slice(-2)) + ' ' + ('0' + d0.getHours()).slice(-2) + ':' + ('0' + d0.getMinutes()).slice(-2);
    var PU = { morning: 'утренняя', other: 'не утренняя' };
    if (w.morning) wt = 'Масса на утро ' + w.morning.g + ' г (измерена ' + ddmm(w.morning.date) + ' ' + w.morning.hm + ')';
    else wt = 'Масса на утро ' + B + ' г' + (w.last ? ' (последнее измерение ' + w.last.g + ' г, ' + ddmm(w.last.date) + ' ' + w.last.hm + ', ' + PU[w.last.purpose] + ' — за утреннюю не принимается)' : '');
    return 'Гидробаланс (смена ' + ddmm(date) + ' 08:30 – ' + ddmm(nextDay(date)) + ' 08:30; данные на ' + cut + '): энтерально по плану ' + (fp ? fmt(fp.tot, 1) + ' мл' + (fp.mlkg != null ? ' (' + fmt(fp.mlkg, 0) + ' мл/кг по массе ' + fmt(fp.w, 0) + ' г — ' + fp.wSrc + ')' : '') : B + ' мл') + ', ' + factTxt(fa.feed, fp ? fp.n : 0, 'кормлениям') +
      '; в/в по плану ' + (num(f.iv) ? f.iv + ' мл' : B + ' мл') + ', ' + factTxt(fa.iv, 0, 'записям') + '; диурез ' + B + ' мл/кг/ч; стул ' + B + ' раз(а). ' + wt + '.';
  }
  // mode: 'doc' — врач ввёл данные по интервалу; 'draft' — черновик, осмотра нет; 'same' — врач подтвердил «без изменений»
  function shortSlot(E, slot, last, fp, mode) {
    var f = E.f, v = (E.vs || {})[slot] || {}, p = [], same = mode === 'same';
    // клинические утверждения («как утром», динамика, неврологический статус «прежний») — только при явном подтверждении осмотра по ЭТОМУ интервалу;
    // одно измерение или заметка осмотр не подтверждают
    var claims = same || (mode === 'doc' && v.same === '1'), dr = !claims, sf = slotFacts(v), chg = !!(sf.mode && sf.mode !== f.mode);
    var dyn = same ? 'stab' : (claims ? E.dyn : '');
    p.push(dr ? 'Состояние ребёнка: ' + B + '.' : 'При осмотре состояние ребёнка ' + (f.state || B) + (dyn ? ', ' + DYN[dyn] : '') + '.');
    // поддержка, названная в заметке интервала, важнее утренней; утренняя — только при подтверждении «как утром»
    if (chg) p.push('Респираторная поддержка в интервале: ' + sf.mode + (f.mode ? ' (утром — ' + f.mode + ')' : '') + '.');
    else if (f.modeK === 'none') p.push(dr ? 'Дыхание: ' + B + '.' : 'Дышит самостоятельно' + (f.fio2 && f.fio2 > 21 ? ', FiO₂ ' + f.fio2 + '%' : '') + '.');
    else if (f.mode) p.push(dr ? 'Респираторная поддержка: ' + B + ' (утром — ' + f.mode + ').' : 'Продолжается респираторная поддержка: ' + f.mode + (f.fio2 ? ' по прежним параметрам' : '') + '.');
    if (f.feed === '0') p.push(dr ? 'Энтеральное питание: ' + B + '.' : 'Энтерально не кормится.');
    else if (fp) {
      // план — всегда как план; введённый объём — только из факта («___», пока факта нет)
      var sv = slotVols(fp, slot), how = (f.feedTp ? ' ' + f.feedTp : '') + (sv.length ? ' по ' + volTxt(sv) + ' мл' : '') + (f.feedRt === 'зонд' ? ' через ж/зонд' : '');
      if (sf.missed) p.push('Энтеральное кормление в интервале не проведено (по записи врача); по плану было' + how + '.');
      else p.push('Энтеральное кормление по плану' + how + '; введено ' + B + ', усвоение ' + (claims && f.tol === 'yes' ? 'без особенностей (как утром)' : B) + '.');
    }
    if (dr) p.push('Неврологический статус: ' + B + '.');
    else if (dyn === 'stab' || dyn === 'pos') p.push('Неврологический статус: прежний.');
    if (v.note && v.note.trim()) p.push(cap(v.note.trim().replace(/([^.])$/, '$1.')));
    // «ЧД – ИВЛ» — только если ИВЛ подтверждена для этого интервала (как утром или названа в заметке интервала)
    var inv = chg ? sf.modeK === 'inv' : (sf.modeK ? sf.modeK === 'inv' : (claims && f.modeK === 'inv'));
    var t = vitals(v, inv) + '\n\n' + p.join(' ');
    if (mode === 'doc' && v.exam) t = withExam(t, v.exam);
    if (last) t += '\n\n' + hydro(f, fp, E.kid && E.kid !== '-' ? getKid(E.kid) : null, E.date);
    return t;
  }
  function buildDay(E) {
    var F0 = N().F0 || [], fp = feedPlan(E), out = [];
    var t1 = build(E).replace(/^.*\n/, '').replace(/^\n/, '');
    if (fp) t1 += '\n\nПлан лечения: ' + feedPlanLine(E, fp);
    var g0 = gate(E.date, F0[0], E.exam);
    out.push({ slot: F0[0], draft: !g0.ok, due: slotDue(E.date, F0[0]), exam: g0.ok ? E.exam : '', text: g0.ok ? withExam(t1, E.exam) : t1, same: null });
    for (var i = 1; i < F0.length; i++) {
      var sl = F0[i], last = i === F0.length - 1, vv = (E.vs || {})[sl] || {}, gi = gate(E.date, sl, vv.exam), dr = !gi.ok;
      out.push({ slot: sl, hy: last ? { iv: num(E.f.iv), fp: fp ? { tot: fp.tot, mlkg: fp.mlkg != null ? fp.mlkg : null, n: fp.n, w: fp.w, wSrc: fp.wSrc } : null } : null, draft: dr, due: slotDue(E.date, sl), exam: dr ? '' : vv.exam, text: shortSlot(E, sl, last, fp, dr ? 'draft' : 'doc'), same: dr ? shortSlot(E, sl, last, fp, 'same') : null });
    }
    return out;
  }

  function build(E) {
    var f = E.f, k = E.kid ? getKid(E.kid) : null, L = [];
    var inv = f.modeK === 'inv';
    L.push(dmy(E.date) + ' ' + E.slot);
    L.push(vitals(f, inv));
    var hd = [];
    var d = f.dol != null ? dolS(f.dol) : (k ? dol0(k, E.date) : null);
    if (d != null) hd.push(d + '-е сутки жизни'); if (k && k.ga) hd.push('ГВ ' + k.ga + ' нед');
    if (f.w) hd.push('масса ' + f.w + ' г' + (k && num(k.bw) ? ' (при рождении ' + k.bw + ' г)' : ''));
    var p = [];
    if (hd.length) p.push(cap(hd.join(', ')) + '.');
    p.push(f.state ? 'Состояние ребёнка ' + f.state + '.' : 'Состояние ребёнка: ' + NA + '.');
    var resp;
    if (!f.mode) resp = 'Респираторная поддержка: ' + NA;
    else if (f.modeK === 'none') resp = 'Дышит самостоятельно' + (f.fio2 && f.fio2 > 21 ? ', FiO₂ ' + f.fio2 + '%' : '');
    else {
      var pr = []; if (f.pip) pr.push('PIP ' + f.pip); if (f.peep) pr.push('PEEP ' + String(f.peep).replace('.', ',')); if (f.map) pr.push('MAP ' + String(f.map).replace('.', ',')); if (f.fio2) pr.push('FiO₂ ' + f.fio2 + '%');
      resp = 'Находится на ' + (f.modeK === 'inv' ? 'аппаратной ' : '') + 'респираторной поддержке: ' + f.mode + (pr.length ? ' с параметрами ' + pr.join(', ') : '');
    }
    p.push(resp + '.');
    (E.conds || []).forEach(function (e) { if (e.on) { var t = ctext(E, e); if (t) p.push(t); } });
    var fe;
    if (f.feed === '0') fe = 'Энтеральное питание не проводится';
    else if (f.feed) { var fp1 = feedPlan(E); fe = 'План энтерального питания:' + (f.feedTp ? ' ' + f.feedTp : '') + ' по ' + (num(f.feed) != null ? ml(num(f.feed)) : f.feed) + ' мл' + (f.feedRt === 'зонд' ? ' через ж/зонд' : f.feedRt === 'сам' ? ', самостоятельно' : '') + (f.feedQ ? ' каждые ' + f.feedQ + ' ч' : '') + (fp1 && fp1.inc ? ' с наращиванием по ' + ml(fp1.inc) + ' мл на каждое кормление' : '') + (fp1 && fp1.mlkg != null ? ' (расчётно ' + fmt(fp1.mlkg, 0) + ' мл/кг/сут' + (fp1.allkg != null ? ', всего жидкости ' + fmt(fp1.allkg, 0) + ' мл/кг/сут' : '') + ')' : ''); }
    else fe = 'План энтерального питания: не указан';
    p.push(fe + '.');
    if (f.tol) p.push('Усвоение: ' + (f.tol === 'yes' ? 'усваивает' : 'не усваивает') + '.');
    p.push((f.abd ? 'Живот ' + f.abd : 'Живот: ' + NA) + '. ' + (f.diur === 'не было' ? 'Мочи не было' : f.diur ? 'Диурез ' + f.diur : 'Диурез: ' + NA) + '. ' + (f.stool === 'не было' ? 'Стула не было' : f.stool ? 'Стул ' + f.stool : 'Стул: ' + NA) + '.');
    p.push('Неврологический статус: ' + (f.neuro ? f.neuro.replace(/[.\s]+$/, '') : NA) + '.');
    if (E.events.length) p.push(E.events.map(function (x) { return cap(x.replace(/[.\s]+$/, '')) + '.'; }).join(' '));
    var jt = Object.keys(E.justs).length && window.__neoHints ? window.__neoHints.justText({ just: Object.keys(E.justs).map(function (r) { return E.justs[r]; }) }) : '';
    if (jt) p.push(jt + '.');
    if (E.extra && E.extra.trim()) p.push(E.extra.trim().replace(/([^.])$/, '$1.'));
    L.push(''); L.push(p.join(' '));
    return L.join('\n');
  }

  /* ================= ОКНО ================= */
  var E = null;
  // локальный счётчик ввода: замер фиксируется только по успешному сохранению (после проверки записи), не по нажатию
  function mtSaved() { try { if (window.__neoMetrics) window.__neoMetrics.saved(); } catch (e) { } }
  function closeSheet() { var s = document.getElementById('exsh'); if (s) s.remove(); if (!document.getElementById('vsh') && !document.getElementById('slsh') && !document.getElementById('ash')) document.body.classList.remove('vopen'); }
  function sheet(html) {
    var s = document.getElementById('exsh');
    if (!s) { s = document.createElement('div'); s.id = 'exsh'; s.className = 'vsheet'; s.addEventListener('click', function (e) { if (e.target === s) closeSheet(); }); document.body.appendChild(s); document.body.classList.add('vopen'); }
    s.innerHTML = '<div class="vbox ex-box">' + html + '</div>';
    s.querySelector('.vbox').scrollTop = 0;
    return s;
  }
  var head = function (t, step) { return '<div class="ex-h"><b>' + t + '</b><span class="ex-step">' + step + '</span><button type="button" class="ex-x" data-close aria-label="Закрыть">✕</button></div>'; };
  var chip = function (attr, val, label, on) { return '<button type="button" ' + attr + '="' + esc(val) + '"' + (on ? ' aria-pressed="true"' : '') + '>' + label + '</button>'; };

  function open(o) {
    o = o || {};
    var hm = nowHM(), tdy = shiftDate(today(), hm);
    E = { date: tdy, slot: slotFor(hm), kid: o.kid || '', auto: false, text: '', f: {}, conds: [], events: [], justs: {}, extra: '', day: lsGet('day') !== '0', vs: {}, dyn: '' };
    if (!E.kid) { var last = lsGet('kid'); if (last && getKid(last) && kidsList().length > 1) E.kid = ''; else if (kidsList().length === 1) E.kid = kidsList()[0].id; }
    stepInput();
  }

  function stepInput() {
    var tdy = today(), yst = N().prev ? N().prev(tdy) : tdy, F0 = N().F0 || [], kids = kidsList();
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var html = head('⚡ Экспресс-дневник', '1 / 3') +
      '<p class="meta ex-l">Когда</p><div class="chips">' + chip('data-date', tdy, 'Сегодня · ' + ddmm(tdy), E.date === tdy) + chip('data-date', yst, 'Вчера · ' + ddmm(yst), E.date === yst) +
      '<label class="ex-dpick' + (E.date !== tdy && E.date !== yst ? ' on' : '') + '">📅 <input type="date" id="exDate" value="' + esc(E.date) + '"></label></div>' +
      '<div class="chips ex-mode">' + chip('data-day', '1', '📅 Весь день — все интервалы', E.day) + chip('data-day', '0', 'Один интервал', !E.day) + '</div>' +
      (E.day ? '' : '<div class="chips ex-slots">' + F0.map(function (s) { return chip('data-slot', s, s, s === E.slot); }).join('') + '</div>') +
      '<p class="meta ex-l">Кто' + (E.auto ? ' <span class="ex-auto">найден по диктовке</span>' : '') + '</p><div class="chips ex-kids">' + kids.map(function (k) { var d = dol0(k, E.date); return chip('data-kid', k.id, esc(k.label || 'Ребёнок') + (d != null ? ' · ' + d + ' сут (Дамумед) / ' + (d + 1) + '-е факт.' : ''), k.id === E.kid); }).join('') + chip('data-kid', '-', 'Без карточки', E.kid === '-') + '</div>' +
      '<p class="meta ex-l">Говорите, как удобно</p>' +
      '<div class="ex-ta"><textarea id="exText" rows="7" class="ctext" placeholder="Кювез 5, пятые сутки, масса 1080, CPAP, PEEP 6, FiO₂ 25, сатурация 92, ЧСС 156. Живот мягкий, кормление по 4 мл каждые 3 часа, переносит. ЭхоКГ: ОАП 2,1 мм, сброс слева направо, ЛП/Ао 1,6.">' + esc(E.text) + '</textarea>' +
      (SR ? '<button type="button" class="ex-mic" id="exMic" aria-label="Диктовать">🎙</button>' : '') + '</div>' +
      '<p class="meta ex-tip">' + (SR ? 'Нажмите 🎙 и говорите. Можно и через микрофон на клавиатуре.' : 'Нажмите микрофон на клавиатуре и говорите.') + ' Фамилию или кювез можно назвать вслух.</p>' +
      '<p class="pill warn" id="exErr" hidden></p>' +
      '<div class="actions ex-act"><button type="button" class="btn pro-btn" id="exNext">Разобрать →</button></div>';
    var sh = sheet(html), box = sh.querySelector('.vbox'), ta = box.querySelector('#exText');
    ta.addEventListener('input', function () { E.text = ta.value; autoKid(); });
    box.querySelector('#exDate').addEventListener('change', function (e) { if (e.target.value) { E.date = e.target.value; stepInput(); } });
    var rec = null;
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) { if (rec) try { rec.stop(); } catch (x) { } closeSheet(); return; }
      if (b.dataset.date) { E.date = b.dataset.date; stepInput(); return; }
      if (b.dataset.day) { E.day = b.dataset.day === '1'; lsSet('day', E.day ? '1' : '0'); stepInput(); return; }
      if (b.dataset.slot) { E.slot = b.dataset.slot; box.querySelectorAll('[data-slot]').forEach(function (x) { if (x === b) x.setAttribute('aria-pressed', 'true'); else x.removeAttribute('aria-pressed'); }); return; }
      if (b.dataset.kid) { E.kid = b.dataset.kid; E.auto = false; box.querySelectorAll('[data-kid]').forEach(function (x) { if (x === b) x.setAttribute('aria-pressed', 'true'); else x.removeAttribute('aria-pressed'); }); return; }
      if (b.id === 'exMic') {
        if (rec) { try { rec.stop(); } catch (x) { } return; }
        try {
          rec = new SR(); rec.lang = 'ru-RU'; rec.continuous = true; rec.interimResults = false;
          var base = ta.value;
          rec.onresult = function (ev) { var s = ''; for (var i = 0; i < ev.results.length; i++) s += ev.results[i][0].transcript + ' '; ta.value = (base ? base.replace(/\s*$/, ' ') : '') + s.trim(); E.text = ta.value; autoKid(); };
          rec.onend = function () { rec = null; b.classList.remove('on'); };
          rec.onerror = function () { rec = null; b.classList.remove('on'); };
          rec.start(); b.classList.add('on');
        } catch (x) { rec = null; }
        return;
      }
      if (b.id === 'exNext') {
        if (rec) try { rec.stop(); } catch (x) { }
        if (!E.text.trim()) { var er = box.querySelector('#exErr'); er.textContent = 'Скажите или напишите хотя бы пару параметров.'; er.hidden = false; return; }
        autoKid();
        if (!E.kid) { var er2 = box.querySelector('#exErr'); er2.textContent = 'Кто это? Выберите ребёнка или «Без карточки».'; er2.hidden = false; return; }
        runParse(); stepReview();
      }
    });
    function autoKid() {
      if (E.kid && !E.auto) return;
      var m = window.__neoLog && window.__neoLog.find ? window.__neoLog.find(E.text) : null;
      if (m && m.kid && m.kid.id !== E.kid) { E.kid = m.kid.id; E.auto = true; box.querySelectorAll('[data-kid]').forEach(function (x) { if (x.dataset.kid === E.kid) x.setAttribute('aria-pressed', 'true'); else x.removeAttribute('aria-pressed'); }); var l = box.querySelectorAll('.ex-l')[1]; if (l && !l.querySelector('.ex-auto')) l.insertAdjacentHTML('beforeend', ' <span class="ex-auto">найден по диктовке</span>'); }
    }
  }

  function runParse() {
    var k = E.kid && E.kid !== '-' ? getKid(E.kid) : null;
    var f = parse(E.text, k);
    E.f = f;
    var keep = {}; (E.conds || []).forEach(function (e) { keep[e.id] = e; });
    E.conds = C() ? C().detect(E.text).map(function (id) { return keep[id] || C().make(id, E.text); }) : [];
    (E.conds0 || []).forEach(function (e) { if (!E.conds.some(function (x) { return x.id === e.id; })) E.conds.push(e); });
    E.events = eventPhrases(E.text); E.justs = {};
    var tp = timedFrom(E.text), was = {}; (E.timed || []).forEach(function (x) { was[x.id] = x.on; });
    E.timed = tp.items.map(function (x) { x.on = !!was[x.id]; return x; }); E.twarn = tp.warn;   // галочка сохраняется, пока фраза та же; по умолчанию — не отмечено
  }

  /* ---------- шаг 2: как понял + вопросы ---------- */
  var FIELDS = [
    ['Состояние и витальные', [['state', 'Состояние', 'ch', ['крайне тяжёлое', 'тяжёлое', 'средней тяжести', 'удовлетворительное']], ['hr', 'ЧСС', 'n'], ['rr', 'ЧД', 'n'], ['spo2', 'SpO₂, %', 'n'], ['t', 'Т, °C', 't'], ['bp', 'АД', 't'], ['neuro', 'Неврология', 't']]],
    ['Дыхание', [['mode', 'Поддержка', 'ch', ['самостоятельное дыхание', 'CPAP', 'неинвазивная ИВЛ (NIPPV)', 'ИВЛ', 'ВЧ ИВЛ', 'высокопоточные канюли']], ['fio2', 'FiO₂, %', 'n'], ['peep', 'PEEP', 't'], ['pip', 'PIP', 't'], ['map', 'MAP', 't']]],
    ['Питание и ЖКТ', [['feed', 'План кормления, мл', 't'], ['feedQ', 'Каждые, ч', 'n'], ['feedInc', '+ мл каждое кормление', 'n'], ['feedMax', 'До, мл', 'n'], ['feedRt', 'Как', 'ch', [['зонд', 'через зонд'], ['сам', 'сосёт']]], ['iv', 'В/в, мл/сут', 'n'], ['tol', 'Усваивает', 'ch', [['yes', 'да'], ['no', 'нет, застой']]], ['abd', 'Живот', 'ch', ['мягкий', 'мягкий, не вздут', 'вздут', 'напряжён']]]],
    ['Выделение и масса', [['diur', 'Диурез', 'ch', ['адекватный', 'снижен', 'не было']], ['stool', 'Стул', 'ch', ['был', 'не было', 'меконий']], ['w', 'Масса, г', 'n'], ['dol', 'Сутки жизни', 'n']]]
  ];
  var MK = { 'самостоятельное дыхание': 'none', 'CPAP': 'niv', 'неинвазивная ИВЛ (NIPPV)': 'niv', 'ИВЛ': 'inv', 'ВЧ ИВЛ': 'inv', 'высокопоточные канюли': 'o2' };
  function fieldHTML(fd) {
    var key = fd[0], v = E.f[key], miss = v == null || v === '';
    if (key === 'dol' && miss && E.kid !== '-') { var kk = getKid(E.kid); var dd = kk ? dol0(kk, E.date) : null; if (dd != null) { v = dd; miss = false; } }
    if (key === 'w' && miss) miss = false; // масса не обязательна
    if (['pip', 'peep', 'map'].indexOf(key) >= 0 && (E.f.modeK === 'none' || E.f.modeK === 'o2' || !E.f.modeK)) return '';
    if (key === 'rr' && E.f.modeK === 'inv') return '';
    var h = '<div class="ex-fld' + (miss ? ' miss' : '') + '"><span class="ex-fl">' + fd[1] + '</span>';
    if (fd[2] === 'ch') h += '<div class="chips ex-fc">' + fd[3].map(function (o) { var val = Array.isArray(o) ? o[0] : o, lab = Array.isArray(o) ? o[1] : o; return chip('data-set="' + key + '" data-v', val, esc(lab), String(v) === val); }).join('') + '</div>';
    else h += '<input class="ex-in" data-in="' + key + '" inputmode="' + (fd[2] === 'n' ? 'decimal' : 'text') + '" value="' + esc(v == null ? '' : v) + '" placeholder="' + (miss ? NA : '') + '">';
    return h + '</div>';
  }
  function stepReview() {
    var k = E.kid && E.kid !== '-' ? getKid(E.kid) : null;
    var missN = 0; ['state', 'mode', 'abd', 'diur', 'stool', 'feed'].forEach(function (x) { if (E.f[x] == null || E.f[x] === '') missN++; });
    var hints = []; var HN = window.__neoHints;
    if (HN && k) E.events.forEach(function (t) { try { hints = hints.concat(HN.analyze(k, { type: 'rx', text: t, date: E.date, hm: nowHM() }) || []); } catch (x) { } });
    var seen = {}; hints = hints.filter(function (h) { if (seen[h.rule]) return false; seen[h.rule] = 1; return true; });
    E.hints = hints;
    var html = head('Как я понял', '2 / 3') +
      '<div class="ex-kid">' + (k ? '<b>' + esc(k.label) + '</b> · ' + (k.ga ? k.ga + ' нед · ' : '') + (k.bw ? 'при рождении ' + esc(k.bw) + ' г · ' : '') : '<b>Без карточки</b> · ') + dmy(E.date) + ' · ' + (E.day ? 'весь день' : esc(E.slot)) + '</div>' +
      examSec() +
      (missN ? '<p class="meta ex-miss">Не прозвучало: ' + missN + '. Отметьте кнопками — или оставьте, в дневнике будет «' + NA + '».</p>' : '') +
      FIELDS.map(function (g) { return '<section class="card ex-sec"><h3>' + g[0] + '</h3>' + g[1].map(fieldHTML).join('') + (g[0] === 'Питание и ЖКТ' ? '<div id="exFeed">' + feedBox(E) + '</div>' : '') + '</section>'; }).join('') +
      (E.day ? daySec() : '') +
      (E.conds || []).map(cardHTML).join('') + addPicker() +
      (E.events.length ? '<section class="card ex-sec"><h3>События и назначения</h3><ul class="ex-ev">' + E.events.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' + (hints.length && HN ? '<div id="exHints">' + HN.list(hints, { hideOk: false }) + '</div>' : '') + '</section>' : '') +
      (!E.day && ((E.timed || []).length || (E.twarn || []).length) ? '<section class="card ex-sec" id="exTimed"><h3>Факты со временем — подтвердите</h3>' + ((E.timed || []).length ? '<p class="meta">Отметьте то, что произошло именно в названное время: оно запишется с этим временем, а не со временем осмотра. Неотмеченное не записывается (останется только в тексте дневника).</p>' + E.timed.map(function (x) { return '<label class="ex-tf" style="display:block;margin:6px 0"><input type="checkbox" data-tf="' + esc(x.id) + '"' + (x.on ? ' checked' : '') + '> ' + esc(tfLabel(x)) + '</label>'; }).join('') : '') + (E.twarn || []).map(function (w) { return '<p class="meta ex-miss">' + esc(w) + '</p>'; }).join('') + '</section>' : '') +
      '<section class="card ex-sec"><h3>Добавить своими словами</h3><textarea id="exExtra" rows="2" class="ctext" placeholder="Например: неврологический статус, план обследования">' + esc(E.extra) + '</textarea></section>' +
      '<div class="actions ex-act"><button type="button" class="btn pro-btn" id="exBuild">Собрать дневник →</button><button type="button" class="btn ghost" id="exBack">← Диктовка</button></div>';
    var sh = sheet(html), box = sh.querySelector('.vbox');
    if (HN && hints.length) { var hb = box.querySelector('#exHints'); if (hb) HN.bind(hb, function () { return E.hints; }, E, function () { hb.innerHTML = HN.list(E.hints, { hideOk: false }); markJust(hb); }); markJust(hb); }
    box.addEventListener('change', function (e) { var t = e.target; if (t && t.dataset && t.dataset.tf) (E.timed || []).forEach(function (x) { if (x.id === t.dataset.tf) x.on = !!t.checked; }); });
    box.addEventListener('input', function (e) {
      var t = e.target;
      if (t.dataset.in) { var key = t.dataset.in, v = t.value.trim(); E.f[key] = v === '' ? null : (['hr', 'rr', 'spo2', 'fio2', 'w', 'dol', 'feedQ', 'feedInc', 'feedMax', 'iv'].indexOf(key) >= 0 ? num(v) : v); fdraw(); t.closest('.ex-fld').classList.toggle('miss', v === ''); redrawAll(box); }
      if (t.id === 'exExtra') E.extra = t.value;
      if (t.id === 'exExam') E.exam = t.value;
      if (t.dataset.vs) { var vp = t.dataset.vs.split('|'); E.vs[vp[0]] = E.vs[vp[0]] || {}; E.vs[vp[0]][vp[1]] = t.type === 'checkbox' ? (t.checked ? '1' : '') : t.value.trim(); }
      if (t.dataset.cq) { var pr = t.dataset.cq.split('|'), ce = cget(pr[0]); ce.st[pr[1]] = t.value.trim() === '' ? null : t.value.trim(); redrawCard(box, ce, t.dataset.cq); }
      if (t.dataset.cwhy) { cget(t.dataset.cwhy).why = t.value; }
    });
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) { closeSheet(); return; }
      if (b.dataset.set) {
        var key = b.dataset.set, val = b.dataset.v, cur = String(E.f[key]);
        E.f[key] = cur === val ? null : val; if (key === 'mode') E.f.modeK = E.f.mode ? MK[E.f.mode] : null;
        if (key === 'mode') { stepReview(); return; }
        b.parentNode.querySelectorAll('button').forEach(function (x) { if (x === b && E.f[key] != null) x.setAttribute('aria-pressed', 'true'); else x.removeAttribute('aria-pressed'); });
        b.closest('.ex-fld').classList.toggle('miss', E.f[key] == null);
        redrawAll(box); return;
      }
      if (b.dataset.cq) {
        var pr = b.dataset.cq.split('|'), ce = cget(pr[0]), def = C().by[ce.id], qd = qdef(def, pr[1]);
        if (qd.t === 'one') ce.st[pr[1]] = ce.st[pr[1]] === b.dataset.v ? '' : b.dataset.v;
        else if (qd.t === 'flag') ce.st[pr[1]] = !ce.st[pr[1]];
        else { ce.st[pr[1]] = ce.st[pr[1]] || {}; ce.st[pr[1]][b.dataset.v] = !ce.st[pr[1]][b.dataset.v]; }
        redrawCard(box, ce); return;
      }
      if (b.dataset.ctact) { var ce2 = cget(b.dataset.ctact); ce2.tact = ce2.tact === b.dataset.v ? '' : b.dataset.v; redrawCard(box, ce2); return; }
      if (b.dataset.coff) { var ce3 = cget(b.dataset.coff); ce3.on = !ce3.on; redrawCard(box, ce3); return; }
      if (b.dataset.cdel) { E.conds = E.conds.filter(function (x) { return x.id !== b.dataset.cdel; }); E.conds0 = (E.conds0 || []).filter(function (x) { return x.id !== b.dataset.cdel; }); var el = box.querySelector('#exC-' + b.dataset.cdel); if (el) el.remove(); return; }
      if (b.id === 'flAdd' || b.dataset.fldel) {
        var fe = box.querySelector('#flErr'), r0;
        if (b.dataset.fldel) r0 = fluidVoid(E.kid, b.dataset.fldel, box.querySelector('#flWhy').value);
        else { var kd0 = box.querySelector('#flKind').value, v0 = box.querySelector('#flMl').value; r0 = fluidAdd(E.kid, { kind: kd0, date: E.date, hm: box.querySelector('#flHm').value, ml: v0, g: v0, st: box.querySelector('#flSt').value, purpose: box.querySelector('#flPu').value }); }
        if (!r0.ok) { fe.textContent = r0.why; fe.hidden = false; return; }
        box.querySelector('#exFluid').outerHTML = fluidSec();
        if (r0.cm === 'failed') { var fe2 = box.querySelector('#flErr'); fe2.textContent = '✓ Гидробаланс сохранён · ⚠ в клиническую память НЕ записано — повтор при следующем запуске'; fe2.hidden = false; }
        return;
      }
      if (b.dataset.dyn) { E.dyn = E.dyn === b.dataset.dyn ? '' : b.dataset.dyn; box.querySelectorAll('[data-dyn]').forEach(function (x) { if (x.dataset.dyn === E.dyn) x.setAttribute('aria-pressed', 'true'); else x.removeAttribute('aria-pressed'); }); return; }
      if (b.id === 'exAddBtn') { var pk = box.querySelector('#exPick'); pk.hidden = !pk.hidden; return; }
      if (b.dataset.cadd) { var ne = C().make(b.dataset.cadd, E.text); E.conds.push(ne); E.conds0 = (E.conds0 || []).concat([ne]); stepReview(); var nc = document.querySelector('#exC-' + ne.id); if (nc) nc.scrollIntoView({ block: 'start' }); return; }
      if (b.id === 'exBack') { stepInput(); return; }
      if (b.id === 'exBuild') {
        var bad = (E.conds || []).filter(function (e) { if (!e.on || !e.tact) return false; var j = C().by[e.id].judge(e.tact, cctx(E, e)); return j.hard.length && !(e.why || '').trim(); })[0];
        // правила-кандидаты (не утверждены экспертом) не блокируют запись: один раз показываем поле причины, повторное нажатие — собрать без неё
        if (bad && E.whyAsked !== bad.id) { E.whyAsked = bad.id; var w = box.querySelector('[data-cwhy="' + bad.id + '"]'); if (w) { w.focus(); w.classList.add('dt-bad'); w.scrollIntoView({ block: 'center' }); } var bn = box.querySelector('#exBuild'); if (bn) bn.textContent = 'Собрать без причины'; return; }
        stepResult();
      }
    });
  }
  function examSec() {
    var sl = E.day ? (N().F0 || [])[0] : E.slot;
    return '<section class="card ex-sec"><label class="meta">Время вашего осмотра (интервал ' + esc(sl) + ', не позже текущего) <input type="time" id="exExam" class="ex-in" value="' + esc(E.exam || '') + '"></label>' +
      '<p class="meta">Без времени осмотра запись — черновик: в дневник и в обычную копию не попадёт.</p></section>';
  }
  function markJust(hb) { if (!hb) return; hb.querySelectorAll('.ph').forEach(function (el) { if (E.justs[el.dataset.rule]) el.classList.add('ph-done'); }); }

  function fluidSec() {
    var k = E.kid && E.kid !== '-' ? getKid(E.kid) : null; if (!k) return '';
    var ev = fluidEvents(k, E.date, true), w = weightPick(k, E.date), wl = ((k.fluid || []).filter(function (x) { return x.kind === 'wt'; }));
    var row = function (x) { var v = x.void ? ' style="text-decoration:line-through;opacity:.6"' : ''; return '<p class="ex-fe"' + v + '>' + x.hm + ' · ' + FKIND[x.kind] + ' · ' + (x.kind === 'wt' ? x.g + ' г, ' + (x.purpose === 'morning' ? 'утренняя' : 'не утренняя') : FST[x.st] + (x.ml != null ? ' · ' + ml(x.ml) + ' мл' : '')) + (x.void ? ' — отменено: ' + esc(x.void.reason) : ' <button type="button" class="ex-x" data-fldel="' + esc(x.id) + '" aria-label="Отменить запись">✕</button>') + '</p>'; };
    return '<div id="exFluid">' + '<p class="meta ex-l">Факт введения за смену — только подтверждённое. Нет записи = «___» (не ноль и не план). Ошибку не удаляем, а отменяем с причиной и вносим верную запись.</p>' +
      (hydroStale(k, E.date) ? '<p class="pill warn">⚠ Гидробаланс в записанном дневнике устарел: факт введения изменён после записи. Обновите запись (подтверждение черновика пересчитает).</p>' : '') +
      ev.concat(wl.filter(function (x) { return shiftDate(x.date, x.hm) === E.date; })).map(row).join('') +
      '<div class="ex-vg"><select class="ex-in" id="flKind"><option value="feed">Кормление</option><option value="iv">В/в инфузия</option><option value="wt">Масса (г)</option></select>' +
      '<input class="ex-in" type="time" id="flHm"><input class="ex-in" id="flMl" inputmode="decimal" placeholder="мл / г">' +
      '<select class="ex-in" id="flSt"><option value="given">введено</option><option value="partial">частично/прервано</option><option value="skipped">пропущено</option><option value="cancelled">отменено</option></select>' +
      '<select class="ex-in" id="flPu"><option value="">масса: назначение…</option><option value="morning">утренняя</option><option value="other">не утренняя</option></select></div>' +
      '<input class="ex-in" id="flWhy" placeholder="причина — только при отмене записи ✕">' +
      '<button type="button" class="btn ghost" id="flAdd">Добавить факт</button><p class="pill warn" id="flErr" hidden></p></div>';
  }
  function daySec() {
    var F0 = N().F0 || [];
    return '<section class="card ex-sec"><h3>Остальные интервалы дня</h3>' + fluidSec() +
      '<p class="meta ex-l">Динамика за сутки — пойдёт в краткие записи</p><div class="chips">' + [['stab', 'без отрицательной динамики'], ['pos', 'положительная'], ['neg', 'отрицательная']].map(function (x) { return chip('data-dyn', x[0], x[1], E.dyn === x[0]); }).join('') + '</div>' +
      '<p class="meta ex-l">Интервал попадёт в дневник только если указано время вашего осмотра; без него — черновик. «Как утром» отметьте только если осмотрели и изменений нет, иначе состояние останется «___».</p>' +
      F0.slice(1).map(function (sl) { var v = E.vs[sl] || {}; var inp = function (k, ph, w) { return '<input class="ex-in ex-vin" data-vs="' + sl + '|' + k + '" inputmode="' + (k === 'bp' || k === 'note' ? 'text' : 'decimal') + '" placeholder="' + ph + '" value="' + esc(v[k] || '') + '"' + (w ? ' style="flex:' + w + '"' : '') + '>'; };
        return '<div class="ex-vrow"><b>' + sl + '</b><div class="ex-vg">' + inp('hr', 'ЧСС') + inp('rr', 'ЧД') + inp('spo2', 'Sat') + inp('t', 'Т') + inp('bp', 'АД', 1.6) + '</div>' + inp('note', 'Что было в этом интервале (необязательно)') +
          '<div class="ex-vg"><label class="meta">Осмотрел в <input type="time" class="ex-in ex-vin" data-vs="' + sl + '|exam" value="' + esc(v.exam || '') + '"></label><label class="meta"><input type="checkbox" data-vs="' + sl + '|same"' + (v.same === '1' ? ' checked' : '') + '> состояние, дыхание, питание как утром</label></div></div>'; }).join('') + '</section>';
  }

  /* ---------- карточки заболеваний ---------- */
  function cget(id) { return E.conds.filter(function (x) { return x.id === id; })[0]; }
  function qdef(def, k) { if (def.ci && def.ci.k === k) return { k: k, t: 'multi' }; return def.q.filter(function (q) { return q.k === k; })[0]; }
  function cardHTML(e) { return '<section class="card ex-sec ex-cond' + (e.on ? '' : ' off') + '" id="exC-' + e.id + '">' + cardInner(e) + '</section>'; }
  function redrawCard(box, e, focus) {
    var el = box.querySelector('#exC-' + e.id); if (!el) return;
    var pos = null; if (focus) { var f0 = el.querySelector('[data-cq="' + focus + '"]'); if (f0) pos = f0.selectionStart; }
    el.className = 'card ex-sec ex-cond' + (e.on ? '' : ' off'); el.innerHTML = cardInner(e);
    if (focus) { var f1 = el.querySelector('[data-cq="' + focus + '"]'); if (f1) { f1.focus(); try { f1.setSelectionRange(pos, pos); } catch (x) { } } }
  }
  function redrawAll(box) { (E.conds || []).forEach(function (e) { redrawCard(box, e); }); }
  function addPicker() {
    if (!C()) return '';
    var have = {}; (E.conds || []).forEach(function (e) { have[e.id] = 1; });
    var full = C().list.filter(function (d) { return !d.kzOnly && !have[d.id]; }), kz = C().list.filter(function (d) { return d.kzOnly && !have[d.id]; });
    return '<div class="ex-addc"><button type="button" class="btn ghost" id="exAddBtn">＋ Карточка заболевания</button><div id="exPick" hidden>' +
      '<p class="meta ex-l">С рекомендациями «как в мире»</p><div class="chips">' + full.map(function (d) { return chip('data-cadd', d.id, d.icon + ' ' + esc(d.name)); }).join('') + '</div>' +
      '<p class="meta ex-l">Протоколы РК</p><div class="chips">' + kz.map(function (d) { return chip('data-cadd', d.id, '📘 ' + esc(d.name)); }).join('') + '</div></div></div>';
  }
  function qHTML(e, q, c) {
    var key = e.id + '|' + q.k, v = e.st[q.k];
    if (q.t === 'num' || q.t === 'txt') return '<label class="ex-cl' + (q.half ? ' half' : '') + '">' + q.l + '<input class="ex-in" data-cq="' + key + '" inputmode="' + (q.t === 'num' ? 'decimal' : 'text') + '" value="' + esc(v == null ? '' : String(v).replace('.', ',')) + '"></label>';
    var h = '<div class="ex-cq"><p class="meta ex-l">' + (q.t === 'flag' ? '' : q.l) + '</p><div class="chips' + (q.bad ? ' ex-gate' : '') + '">';
    if (q.t === 'flag') h += chip('data-cq="' + key + '" data-v', '1', q.l, !!v);
    else h += q.o.map(function (o) { return chip('data-cq="' + key + '" data-v', o[0], esc(o[1]), q.t === 'one' ? v === o[0] : !!(v && v[o[0]])); }).join('');
    return h + '</div></div>';
  }
  function cardInner(e) {
    var d = C().by[e.id], b = base(E), c = d.ctx(e.st, b), stt = d.status(c), w = d.world(c), ds = d.doses(c), dis = d.disagree(c) || [];
    var h = '<div class="ex-ph"><h3>' + d.icon + ' ' + esc(d.name) + '</h3><span class="ex-tag ' + stt[0] + '">' + esc(stt[1]) + '</span><button type="button" class="ex-x ex-cdel" data-cdel="' + e.id + '" aria-label="Убрать карточку">✕</button></div>' +
      '<p class="meta">' + [b.ga ? b.ga + ' нед' : 'срок не указан', b.dol0 != null ? b.dol0 + '-е сутки по Дамумед (с 0) = ' + b.dol + '-е фактические' : 'сутки не указаны', b.w ? 'масса ' + b.w + ' г' : 'масса не указана'].join(' · ') + '</p>';
    var nums = d.q.filter(function (q) { return q.t === 'num' || q.t === 'txt'; }), rest = d.q.filter(function (q) { return !(q.t === 'num' || q.t === 'txt'); });
    if (nums.length) h += '<div class="ex-grid">' + nums.map(function (q) { return qHTML(e, q, c); }).join('') + '</div>';
    h += rest.map(function (q) { return qHTML(e, q, c); }).join('');
    var ev = d.eval(c) || [];
    if (ev.length) h += '<div class="ex-eval">' + ev.map(function (x, i) { return '<p' + (i === ev.length - 1 && /^Градации|^Подробная/.test(x) ? ' class="ex-src"' : '') + '>' + esc(x) + '</p>'; }).join('') + '</div>';
    h += '<h4 class="ex-wh">🌍 Как в мире</h4><ul class="ex-world">' + w.map(function (r) {
      var src = r.s.u ? '<a class="ex-src" href="' + esc(r.s.u) + '"' + (r.s.u.charAt(0) === '#' ? '' : ' target="_blank" rel="noopener"') + '>' + esc(r.s.d) + (r.s.u.charAt(0) === '#' ? ' — открыть протокол' : ' ↗') + '</a>' : '<span class="ex-src">' + esc(r.s.d) + '</span>';
      return '<li><div class="ex-wr"><span class="ex-flag">' + r.s.f + '</span><b>' + esc(r.s.c) + '</b><span class="ex-tag ' + (r.tone || '') + '">' + esc(r.v) + '</span></div>' +
        (r.q && r.q.length ? '<ul class="ex-qt">' + r.q.map(function (x) { return '<li>«' + esc(x) + '»</li>'; }).join('') + '</ul>' : '') + (r.t ? '<p>' + esc(r.t) + '</p>' : '') + src + '</li>';
    }).join('') + '</ul>' + (dis.length ? '<div class="ex-dis"><b>Где источники расходятся</b>' + dis.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '</div>' : '');
    if (d.ci && !c.gate) h += qHTML(e, { k: d.ci.k, l: d.ci.l, t: 'multi', o: d.ci.o }, c).replace('class="chips', 'class="chips ex-ci');
    if (ds !== null || !d.kzOnly) h += ds ? '<h4 class="ex-wh">💊 Дозы на массу ' + b.w + ' г</h4><ul class="ex-dose">' + ds.map(function (x) {
      return '<li class="' + (x.bad ? 'no' : '') + '"><b>' + esc(x.n) + '</b>' + (x.bad ? ' <span class="ex-tag bad">противопоказан</span>' : '') + (x.note ? ' <span class="ex-tag warn">' + esc(x.note) + '</span>' : '') + '<p>' + x.t + '</p><span class="ex-src">' + esc(x.s) + '</span></li>';
    }).join('') + '</ul><p class="ex-src">Расчёт по формуле на текущую массу. Форму выпуска, разведение и скорость введения сверьте с инструкцией.</p>' : (d.doses && !d.kzOnly ? '<p class="meta">Дозы скрыты: укажите ТЕКУЩУЮ массу (число, г). Масса при рождении' + (b.wBirth ? ' (' + b.wBirth + ' г)' : '') + ' для расчёта доз не используется.</p>' : '');
    h += '<h4 class="ex-wh">Ваше решение</h4><div class="chips ex-tact">' + d.tact.map(function (t) { return chip('data-ctact="' + e.id + '" data-v', t[0], esc(t[1]), e.tact === t[0]); }).join('') + '</div>';
    if (e.tact) {
      var j = d.judge(e.tact, c);
      if (j.sup.length) h += '<p class="ex-sup">✓ Опора: ' + esc(j.sup.join('; ')) + '</p>';
      if (j.ag.length) h += '<div class="ex-ag"><b>⚠ ' + (j.hard.length ? 'Отличие от протокола РК — укажите причину' : 'Расхождение с частью источников') + '</b>' + j.ag.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '<textarea data-cwhy="' + e.id + '" rows="2" class="ctext" placeholder="' + (j.hard.length ? 'Желательно' : 'По желанию') + ': почему так — например, решение консилиума, нарастание FiO₂, данные посева">' + esc(e.why) + '</textarea></div>';
    }
    var tx = ctext(E, e);
    if (tx) h += '<p class="meta">В дневник:</p><blockquote class="ex-q">' + esc(tx) + '</blockquote>';
    h += '<div class="actions"><button type="button" class="btn ghost" data-coff="' + e.id + '">' + (e.on ? 'Не включать в дневник' : 'Включить в дневник') + '</button></div>';
    return h;
  }

  /* ---------- шаг 3: готовый дневник ---------- */
  function stepResult() {
    var k = E.kid && E.kid !== '-' ? getKid(E.kid) : null;
    var parts = E.day ? buildDay(E) : null, g1 = parts ? null : gate(E.date, E.slot, E.exam), sDr = !!(g1 && !g1.ok);
    var txt = parts ? parts.map(function (x) { return x.text; }).join('\n\n') : build(E), nNA = (txt.match(new RegExp(NA, 'g')) || []).length;
    var F0 = N().F0 || [], first = E.slot === F0[0];
    var mainSlot = parts ? F0[0] : E.slot, mainDr = parts ? parts[0].draft : sDr, evTxt = evPlanText(E), evAllowed = mainDr && !!evTxt && slotDue(E.date, mainSlot);
    var cur = '';
    if (k && k.days && k.days[E.date]) { var e = k.days[E.date]; cur = parts ? ((e.note || Object.keys(e.slotNote || {}).some(function (x) { return (e.slotNote[x] || '').trim(); })) ? 'есть' : '') : first ? (e.note || '') : ((e.slotNote || {})[E.slot] || ''); }
    var chk = [];
    if (nNA) chk.push(['warn', '«' + NA + '» — ' + nNA + ' раз. Эксперт увидит пробел; лучше дополнить.']);
    var nB = (txt.match(/___/g) || []).length; if (nB) chk.push(['warn', 'Пустых полей «___» — ' + nB + ' (витальные, гидробаланс). Заполните в тексте или в Дамумеде.']);
    if (parts && !E.dyn) chk.push(['warn', 'Динамика за сутки не отмечена — в кратких записях её нет.']);
    (E.conds || []).forEach(function (e) {
      if (!e.on) return; var d = C().by[e.id];
      if (!e.tact) { if (!d.kzOnly) chk.push(['warn', d.name + ': тактика не выбрана — в записи будет только описание.']); return; }
      var j = d.judge(e.tact, cctx(E, e));
      chk.push(j.ag.length ? ((e.why || '').trim() ? ['ok', d.name + ': отличие от рекомендаций обосновано в записи.'] : [j.hard.length ? 'bad' : 'warn', d.name + ': расхождение (' + j.ag.join('; ') + '), причина не указана.']) : ['ok', d.name + ': обоснование со ссылкой на источники в записи.']);
    });
    var un = (E.hints || []).filter(function (h) { return (h.st === 'diff' || h.st === 'conflict') && !E.justs[h.rule]; });
    if (un.length) chk.push(['bad', 'По протоколам РК без обоснования: ' + un.map(function (h) { return h.title; }).join('; ') + '. Вернитесь на шаг 2 и нажмите «Обосновать».']);
    if (!chk.length) chk.push(['ok', 'Замечаний нет.']);
    var html = head('Дневник готов', '3 / 3') +
      '<p class="meta">' + (k ? esc(k.label) + ' · ' : '') + dmy(E.date) + (parts ? ' · весь день, ' + parts.length + ' интервалов' : ' · интервал ' + esc(E.slot)) + '</p>' +
      (parts ? (parts.some(function (x) { return x.draft; }) ? '<p class="pill warn">Интервалы с пометкой «черновик» в дневник сейчас не попадут. Подтвердите каждый после осмотра — кнопка «📝 Черновики».</p>' : '') + parts.map(function (x, i) { return '<p class="ex-slh' + (x.draft ? ' ex-dr' : '') + '">' + esc(x.slot) + (x.draft ? ' · черновик' + (x.due ? (i === 0 ? ' — укажите время осмотра' : '') : ', с ' + esc(x.slot.split('–')[0])) : i === 0 ? ' · полная запись' : '') + '</p><textarea data-out="' + esc(x.slot) + '" rows="' + (i === 0 ? 14 : 6) + '" class="ctext ex-out">' + esc(x.text) + '</textarea>'; }).join('') : ((sDr ? '<p class="pill warn">' + (g1.why === 'future' ? 'Интервал ещё не наступил' : 'Время осмотра не указано или вне интервала') + ' — это черновик: в дневник и в обычную копию не попадёт. Подтвердите после осмотра — кнопка «📝 Черновики».</p>' : '') +
        '<textarea id="exOut" rows="14" class="ctext ex-out">' + esc(sDr ? txt : (function () { var i = txt.indexOf('\n'); return txt.slice(0, i + 1) + withExam(txt.slice(i + 1), E.exam); })()) + '</textarea>')) +
      '<div class="card ex-check"><b>🛡 Проверка «Антидефекта»</b>' + chk.map(function (x) { return '<p class="ex-c ' + x[0] + '">' + esc(x[1]) + '</p>'; }).join('') + '</div>' +
      (k && cur ? '<p class="meta ex-l">' + (parts ? 'В этот день уже есть записи' : 'В этом интервале уже есть запись') + '</p><div class="chips">' + chip('data-mode', 'add', 'Добавить ниже', E.mode !== 'rep') + chip('data-mode', 'rep', 'Заменить', E.mode === 'rep') + '</div>' : '') +
      '<div class="actions ex-act">' + (k ? '<button type="button" class="btn pro-btn" id="exSave">' + (sDr ? 'Сохранить черновик' : 'Записать в дневник') + '</button>' : '') + (sDr ? '' : '<button type="button" class="btn ' + (k ? 'ghost' : 'pro-btn') + '" id="exCopy">Копировать</button>') + ((parts && parts.some(function (x) { return x.draft; })) || sDr ? '<button type="button" class="btn ghost" id="exCopyDr">Копировать черновики (с пометкой)</button>' : '') +
        (k && evAllowed ? '<button type="button" class="btn ghost" id="exSaveEv">Записать только события и план (без осмотра)</button>' : '') + '<button type="button" class="btn ghost" id="exBack2">← Исправить</button></div>';
    var sh = sheet(html), box = sh.querySelector('.vbox');
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-close')) { closeSheet(); return; }
      if (b.dataset.mode) { E.mode = b.dataset.mode; box.querySelectorAll('[data-mode]').forEach(function (x) { if (x === b) x.setAttribute('aria-pressed', 'true'); else x.removeAttribute('aria-pressed'); }); return; }
      if (b.id === 'exBack2') { stepReview(); return; }
      if (b.id === 'exSaveEv') {
        if (!evAllowed) return;
        var kv = getKid(E.kid), dv = (kv.days = kv.days || {}), ev0 = dv[E.date], hadV = !!ev0, ee0 = ev0 || (dv[E.date] = {}), fV = mainSlot === F0[0];
        var snapV = JSON.stringify(ee0), prevV = fV ? (ee0.note || '') : ((ee0.slotNote || {})[mainSlot] || '');
        var valV = prevV ? prevV.replace(/\s+$/, '') + '\n\n' + evTxt : evTxt;
        if (fV) ee0.note = valV; else { ee0.slotNote = ee0.slotNote || {}; ee0.slotNote[mainSlot] = valV; }
        if (!saveOK(kv)) { if (hadV) dv[E.date] = JSON.parse(snapV); else delete dv[E.date]; b.textContent = '⚠ Не сохранено — память заполнена'; return; }
        mtSaved(); closeSheet(); try { if (N().rerender) N().rerender(); } catch (x) { }
        toast('✓ ' + esc(kv.label) + ': события и план — без осмотра, ' + esc(mainSlot)); return;
      }
      if (parts) {
        var outs = Array.prototype.map.call(box.querySelectorAll('[data-out]'), function (t) { return { slot: t.dataset.out, text: t.value }; });
        // ворота проверяются снова в момент нажатия: черновик остаётся черновиком, время осмотра — в каждом записанном тексте
        var pOf = function (x) { return parts.filter(function (z) { return z.slot === x.slot; })[0]; };
        var exOf = function (x) { return x.slot === (N().F0 || [])[0] ? E.exam : ((E.vs || {})[x.slot] || {}).exam; };
        var isDr = function (x) { var q = pOf(x); return !q || q.draft || !gate(E.date, x.slot, exOf(x)).ok; };
        if (b.id === 'exCopy') { var okOuts = outs.filter(function (x) { return !isDr(x); }); copy(okOuts.map(function (x) { return dmy(E.date) + ' ' + x.slot + '\n' + withExam(x.text.trim(), exOf(x)); }).join('\n\n')); b.textContent = '✓ Скопировано: ' + okOuts.length + ' интерв. (без черновиков)'; return; }
        if (b.id === 'exCopyDr') { var drOuts = outs.filter(isDr); copy(drOuts.map(function (x) { return '[ЧЕРНОВИК — осмотр не подтверждён, в МИС не вносить] ' + dmy(E.date) + ' ' + x.slot + '\n' + x.text; }).join('\n\n')); b.textContent = '✓ Скопированы черновики: ' + drOuts.length; return; }
        if (b.id === 'exSave') {
          var kd = getKid(E.kid); kd.days = kd.days || {}; var ed = kd.days[E.date] || (kd.days[E.date] = {}), F0d = N().F0 || [];
          var snap = JSON.stringify({ note: ed.note, slotNote: ed.slotNote, drafts: ed.drafts, hsrc: ed.hsrc, exams: ed.exams }), nd = 0, nw = 0;
          outs.forEach(function (x) {
            var body = x.text.trim(); if (!body) return;
            var pt = pOf(x);
            if (isDr(x)) { ed.drafts = ed.drafts || {}; ed.drafts[x.slot] = { text: body, same: pt && body === pt.text.trim() ? pt.same : null, hy: (pt && pt.hy) || undefined, at: Date.now(), src: 'express' }; nd++; return; }
            if (pt && pt.hy) stampHydro(kd, ed, E.date);
            nw++; body = withExam(body, exOf(x)); markExam(ed, x.slot, exOf(x));
            var isFirst = x.slot === F0d[0], prev = isFirst ? (ed.note || '') : ((ed.slotNote || {})[x.slot] || '');
            var val = prev && E.mode !== 'rep' ? prev.replace(/\s+$/, '') + '\n\n' + body : body;
            if (isFirst) ed.note = val; else { ed.slotNote = ed.slotNote || {}; ed.slotNote[x.slot] = val; }
          });
          if (!saveOK(kd)) {
            var o5 = JSON.parse(snap); if (o5.note != null) ed.note = o5.note; else delete ed.note; if (o5.slotNote) ed.slotNote = o5.slotNote; else delete ed.slotNote; if (o5.drafts) ed.drafts = o5.drafts; else delete ed.drafts; if (o5.hsrc) ed.hsrc = o5.hsrc; else delete ed.hsrc; if (o5.exams) ed.exams = o5.exams; else delete ed.exams;
            if (!Object.keys(ed).length) delete kd.days[E.date];
            b.textContent = '⚠ Не сохранено — память заполнена. Текст на экране сохранён; освободите память и нажмите снова'; return;
          } lsSet('kid', kd.id); mtSaved(); closeSheet(); try { if (N().rerender) N().rerender(); } catch (x) { }
          toast('✓ ' + esc(kd.label) + ': в дневник — ' + nw + ' интерв.' + (nd ? ', черновиков ' + nd + ' — подтвердите после осмотра' : ''), 'Отменить', function () {
            var k4 = getKid(kd.id), o4 = JSON.parse(snap), e4 = k4.days[E.date] || (k4.days[E.date] = {});
            if (o4.note) e4.note = o4.note; else delete e4.note; if (o4.slotNote) e4.slotNote = o4.slotNote; else delete e4.slotNote; if (o4.drafts) e4.drafts = o4.drafts; else delete e4.drafts; if (o4.hsrc) e4.hsrc = o4.hsrc; else delete e4.hsrc; if (o4.exams) e4.exams = o4.exams; else delete e4.exams;
            N().save(k4); try { N().rerender(); } catch (x) { }
          });
        }
        return;
      }
      var out = box.querySelector('#exOut').value, g2 = gate(E.date, E.slot, E.exam);
      if (b.id === 'exCopyDr') { copy('[ЧЕРНОВИК — осмотр не подтверждён, в МИС не вносить] ' + out); b.textContent = '✓ Скопирован черновик'; return; }
      if (b.id === 'exCopy') { if (!g2.ok) return; var i0 = out.indexOf('\n'); copy(i0 < 0 ? withExam(out, E.exam) : out.slice(0, i0 + 1) + withExam(out.slice(i0 + 1), E.exam)); b.textContent = '✓ Скопировано'; return; }
      if (b.id === 'exSave' && !g2.ok) {
        // нет осмотра или интервал в будущем — только черновик, как в режиме «весь день»
        var kq = getKid(E.kid); kq.days = kq.days || {}; var hadQ = !!kq.days[E.date], eq = kq.days[E.date] || (kq.days[E.date] = {}), snapQ = JSON.stringify(eq);
        var bq = out.replace(/^.*\n/, '').replace(/^\n/, '').trim(); if (!bq) return;
        eq.drafts = eq.drafts || {}; eq.drafts[E.slot] = { text: bq, same: null, at: Date.now(), src: 'express', f: cmVals(E.f), fsrc: (E.text || '').trim() ? 'dictation' : 'manual', tf: E.day ? undefined : (E.timed || []).filter(function (x) { return x.on; }).map(function (x) { return { k: x.k, hm: x.hm, ml: x.ml, text: x.text, on: true }; }) };
        if (!saveOK(kq)) { if (hadQ) kq.days[E.date] = JSON.parse(snapQ); else delete kq.days[E.date]; b.textContent = '⚠ Не сохранено — память заполнена. Текст на экране сохранён; освободите память и нажмите снова'; return; }
        lsSet('kid', kq.id); mtSaved(); closeSheet(); try { if (N().rerender) N().rerender(); } catch (x) { }
        toast('✓ ' + esc(kq.label) + ': черновик ' + esc(E.slot) + ' — подтвердите после осмотра'); return;
      }
      if (b.id === 'exSave') {
        var body = withExam(out.replace(/^.*\n/, '').replace(/^\n/, ''), E.exam); // строку «дата интервал» не пишем: интервал и так подписан в дневнике
        var kk = getKid(E.kid); kk.days = kk.days || {}; var ee = kk.days[E.date] || (kk.days[E.date] = {}), exPrev = ee.exams ? JSON.stringify(ee.exams) : null; markExam(ee, E.slot, E.exam);
        var prev = first ? (ee.note || '') : ((ee.slotNote || {})[E.slot] || '');
        var val = prev && E.mode !== 'rep' ? prev.replace(/\s+$/, '') + '\n\n' + body : body;
        if (first) ee.note = val; else { ee.slotNote = ee.slotNote || {}; ee.slotNote[E.slot] = val; }
        if (!saveOK(kk)) {
          if (first) { if (prev) ee.note = prev; else delete ee.note; } else { ee.slotNote = ee.slotNote || {}; if (prev) ee.slotNote[E.slot] = prev; else delete ee.slotNote[E.slot]; if (!Object.keys(ee.slotNote).length) delete ee.slotNote; }
          if (exPrev) ee.exams = JSON.parse(exPrev); else delete ee.exams; if (!Object.keys(ee).length) delete kk.days[E.date];
          b.textContent = '⚠ Не сохранено — память заполнена. Текст на экране сохранён; освободите память и нажмите снова'; return;
        } lsSet('kid', kk.id); mtSaved();
        // клиническая память (эксперимент, под флагом): значения этого сеанса → подтверждённые события, только для текущего интервала.
        // Ревью #20 (P0): дневник и журнал — две записи; их исход показывается раздельно, отказ журнала не скрывается.
        // Операция имеет устойчивый id; id событий детерминированы, поэтому повтор (кнопкой или после перезагрузки) не дублирует.
        var M = window.__neoMemory, useCm = !!(M && M.store && M.store.recordExpress && M.store.flagOn && M.store.flagOn());
        var label = esc(kk.label) + ': дневник ' + ddmm(E.date) + ' ' + esc(E.slot), cm = { ids: [], fail: false, op: null, note: '' };
        var TF = tfSel(E.day ? [] : E.timed), fres = TF.facts.length ? tfFacts(kk.id, E.date, TF.facts) : null;   // факт кормления → гидробаланс (со своим временем)
        if (useCm) {
          var t0 = Date.now();
          cm.op = { op: 'xo-' + kk.id + '-' + t0, pid: kk.id, date: E.date, slot: E.slot, exam: E.exam, f: JSON.parse(JSON.stringify(E.f)), now: t0, source: (E.text || '').trim() ? 'dictation' : 'manual' };
          if (TF.planFrom) cm.op.planFrom = TF.planFrom; if (TF.procs.length) cm.op.timed = TF.procs;   // только отмеченное врачом, со своим временем
          try { M.store.addPending(cm.op); } catch (x) { }                // переживает перезагрузку: модуль памяти повторит при запуске
        }
        var record = function () {
          var cr; try { cr = M.store.recordExpress(cm.op); } catch (x) { cr = { ok: false, error: 'exception' }; }
          if (cr && cr.ok) { cm.ids = cr.ids || []; cm.fail = false; cm.note = (cr.plan_time === 'bad' ? ' · ⚠ время плана вне интервала — записано временем осмотра' : '') + (cr.timed_skipped ? ' · ⚠ процедур не записано (время вне интервала или в будущем): ' + cr.timed_skipped : ''); try { M.store.dropPending(cm.op.op); } catch (x) { } } else cm.fail = true;
          return !cm.fail;
        };
        if (useCm) record();
        closeSheet(); try { if (N().rerender) N().rerender(); } catch (x) { }
        var k0 = kk.id, d0 = E.date, s0 = E.slot;
        var undo = function () {
          var k3 = getKid(k0); k3.days = k3.days || {};
          var before = JSON.stringify(k3.days[d0] === undefined ? null : k3.days[d0]), raw = null;
          if (cm.ids.length) {                                           // 1) журнал: отмена новыми версиями, одной транзакцией
            try { raw = M.store.raw(); } catch (x) { raw = null; }
            var cx; try { cx = M.store.cancelIds(cm.ids, { now: cm.op.now + 1, op: cm.op.op }); } catch (x) { cx = { ok: false }; }
            if (!cx || !cx.ok) { toast('⚠ Отмена не выполнена: клиническая память не изменилась, дневник не изменён.', 'Повторить отмену', undo, true); return; }
          }
          var e3 = k3.days[d0] || (k3.days[d0] = {});                    // 2) дневник
          if (first) { if (prev) e3.note = prev; else delete e3.note; } else { e3.slotNote = e3.slotNote || {}; if (prev) e3.slotNote[s0] = prev; else delete e3.slotNote[s0]; }
          if (exPrev) e3.exams = JSON.parse(exPrev); else delete e3.exams;
          if (!saveOK(k3)) {                                             // дневник не сохранился → вернуть всё как было
            var bo = JSON.parse(before); if (bo === null) delete k3.days[d0]; else k3.days[d0] = bo;
            if (raw != null) { try { M.store.restoreRaw(raw); } catch (x) { } }
            toast('⚠ Отмена не выполнена: дневник не сохранился. Клиническая память возвращена к прежнему состоянию.', 'Повторить отмену', undo, true); return;
          }
          if (fres) fres.ids.forEach(function (fid) { try { fluidVoid(k0, fid, 'отмена записи дневника'); } catch (x) { } });   // факт кормления из диктовки — тоже отменяется
          if (cm.op) { try { M.store.dropPending(cm.op.op); } catch (x) { } }   // отменённая запись не должна «дозаписаться» после перезагрузки
          try { N().rerender(); } catch (x) { }
          toast('Отменено: ' + label + (cm.ids.length ? ' и события клинической памяти' : ''));
        };
        var tfNote = fres ? (fres.ids.length ? ' · ✓ факт кормления в гидробаланс: ' + fres.ids.length : '') + (fres.fail.length ? ' · ⚠ ' + esc(fres.fail.join('; ')) : '') : '';
        var done = function () { toast('✓ ' + label + (useCm ? ' · ✓ клиническая память' : '') + cm.note + tfNote, 'Отменить', undo); };
        var failed = function () {
          toast('✓ Дневник сохранён: ' + label + ' · ⚠ в клиническую память НЕ записано', 'Повторить запись в память', function () { if (record()) done(); else failed(); }, true);
        };
        if (cm.fail) failed(); else done();
      }
    });
  }
  function copy(t) {
    try { navigator.clipboard.writeText(t); return; } catch (e) { }
    var a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e) { } a.remove();
  }
  function toast(msg, undoLabel, undo, sticky) {
    var old = document.querySelector('.vundo.ex'); if (old) old.remove();
    var t = document.createElement('div'); t.className = 'vundo ex' + (sticky ? ' warn' : '');
    t.innerHTML = '<span>' + msg + '</span>' + (undo ? '<button type="button">' + undoLabel + '</button>' : '');
    if (undo) t.querySelector('button').onclick = function () { t.remove(); undo(); };
    document.body.appendChild(t); if (!sticky) setTimeout(function () { t.remove(); }, 7000);   // предупреждение об отказе не исчезает само
  }

  /* ================= ЧЕРНОВИКИ ИНТЕРВАЛОВ ================= */
  function draftList(kidId) {
    var out = [];
    kidsList().forEach(function (k) {
      if (kidId && k.id !== kidId) return;
      Object.keys(k.days || {}).sort().forEach(function (d) {
        var dr = (k.days[d] || {}).drafts || {};
        Object.keys(dr).sort(function (a, b) { return slotStart(a) - slotStart(b); }).forEach(function (sl) { out.push({ k: k, date: d, slot: sl, d: dr[sl], due: slotDue(d, sl) }); });
      });
    });
    return out;
  }
  // exam — время осмотра врача (внутри интервала, не в будущем); при ошибке сохранения состояние дневника и черновика возвращается
  // только значения, которые переносятся в клиническую память (без текста диктовки и данных пациента)
  var CMK = ['hr', 'rr', 'spo2', 't', 'mode', 'fio2', 'peep', 'pip', 'feed', 'feedQ', 'feedRt', 'feedTp'];
  function cmVals(f) { var o = {}; CMK.forEach(function (k) { if (f && f[k] != null && f[k] !== '') o[k] = f[k]; }); return o; }
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  /* Подтверждённый черновик → клиническая память (эксперимент, под флагом neo.exp.memory).
     Время события = время осмотра врача; черновики режима «весь день» значений не хранят и событий не создают.
     Если врач правил текст при подтверждении, значения из сеанса могут не совпадать с записью — тогда события не создаются. */
  function draftToMemory(k, date, slot, dr, exam, asIs) {
    var M = window.__neoMemory, st = M && M.store, TF = tfSel(dr.tf);
    // факты со временем, отмеченные врачом при сохранении черновика, переносятся только если текст не правили (как и значения)
    var tfr = asIs && TF.facts.length ? tfFacts(k.id, date, TF.facts) : null;
    if (!st || !st.recordExpress || !st.flagOn || !st.flagOn() || !dr.f) return { state: 'off', ids: [], tf: tfr };
    if (!asIs) return { state: 'edited', ids: [] };
    var t0 = Date.now(), r = { state: 'failed', ids: [], tf: tfr, op: { op: 'xd-' + k.id + '-' + t0, pid: k.id, date: date, slot: slot, exam: exam, f: dr.f, now: t0, source: dr.fsrc === 'dictation' ? 'dictation' : 'manual' } };
    if (TF.planFrom) r.op.planFrom = TF.planFrom; if (TF.procs.length) r.op.timed = TF.procs;
    try { st.addPending(r.op); } catch (x) { }
    r.record = function () {
      var cr; try { cr = st.recordExpress(r.op); } catch (x) { cr = { ok: false, error: 'exception' }; }
      if (cr && cr.ok) { r.ids = cr.ids || []; r.state = r.ids.length ? 'done' : 'empty'; try { st.dropPending(r.op.op); } catch (x) { } } else r.state = 'failed';
      return r.state !== 'failed';
    };
    r.record(); return r;
  }
  function confirmDraft(kid, date, slot, text, exam) {
    confirmDraft.cm = null;
    var k = getKid(kid), e = k && k.days && k.days[date], dr = e && e.drafts && e.drafts[slot]; if (!dr) return false;
    if (!slotDue(date, slot)) return false; // будущий интервал подтвердить нельзя
    if (!examOk(date, slot, exam)) return false; // без времени осмотра внутри интервала — нельзя
    var F0 = N().F0 || [], first = slot === F0[0], prev = first ? (e.note || '') : ((e.slotNote || {})[slot] || '');
    var snap = { note: e.note, sn: e.slotNote ? JSON.parse(JSON.stringify(e.slotNote)) : undefined, dr: JSON.parse(JSON.stringify(e.drafts)), hs: e.hsrc, ex: e.exams ? JSON.parse(JSON.stringify(e.exams)) : undefined };
    var hy = dr.hy; text = refreshHydro(text, hy, k, date); // гидробаланс пересчитывается по актуальным событиям непосредственно перед записью
    var body = withExam(text.trim(), exam), val = prev ? prev.replace(/\s+$/, '') + '\n\n' + body : body;
    if (first) e.note = val; else { e.slotNote = e.slotNote || {}; e.slotNote[slot] = val; }
    var asIs = dr.f && norm(text) === norm(refreshHydro(dr.text, hy, k, date)); // текст подтверждён без правок — значения сеанса совпадают с записью
    delete e.drafts[slot]; if (!Object.keys(e.drafts).length) delete e.drafts; if (hy) stampHydro(k, e, date); markExam(e, slot, exam);
    if (saveOK(k)) { confirmDraft.cm = draftToMemory(k, date, slot, dr, exam, asIs); return true; }
    if (snap.note != null) e.note = snap.note; else delete e.note; if (snap.sn) e.slotNote = snap.sn; else delete e.slotNote; e.drafts = snap.dr; if (snap.hs) e.hsrc = snap.hs; else delete e.hsrc; if (snap.ex) e.exams = snap.ex; else delete e.exams;
    return false;
  }
  function openDrafts(kidId) {
    var L = draftList(kidId), ed = null, edText = null, exam0 = '';
    function render() {
      L = draftList(kidId);
      var html = head('Черновики интервалов', '') + (L.length ? '<p class="meta">Подтверждайте после осмотра. «Без изменений» — состояние, поддержка и кормление как утром; витальные и гидробаланс — «___», если не дописали.</p>' : '<p class="meta">Черновиков нет.</p>') +
        L.map(function (x, i) {
          var nB = (x.d.text.match(/___/g) || []).length;
          return '<div class="card ex-drow" data-i="' + i + '"><b>' + esc(x.k.label) + '</b> · ' + ddmm(x.date) + ' · ' + esc(x.slot) +
            (x.due ? '' : '<p class="meta">Интервал ещё не наступил — подтвердить можно с ' + esc(x.slot.split('–')[0]) + '.</p>') +
            (ed === i ? '<label class="meta">Время вашего осмотра (внутри интервала ' + esc(x.slot) + ', не позже текущего) <input type="time" data-dexam class="ex-in" value="' + esc(exam0 || '') + '"></label><textarea data-dtext rows="7" class="ctext">' + esc(edText != null ? edText : refreshHydro(x.d.text, x.d.hy, x.k, x.date)) + '</textarea><div class="actions"><button type="button" class="btn pro-btn" data-dsave="' + i + '"' + (x.due ? '' : ' disabled') + '>Подтверждаю осмотр и записываю</button><button type="button" class="btn ghost" data-dcancel>Отмена</button></div>'
              : '<p class="ex-dtx">' + esc(x.d.text).replace(/\n/g, '<br>') + '</p><p class="meta">Пустых полей: ' + nB + '</p><div class="actions">' +
                (x.d.same ? '<button type="button" class="btn pro-btn" data-dsame="' + i + '"' + (x.due ? '' : ' disabled') + '>Осмотрел — без изменений</button>' : '') +
                '<button type="button" class="btn ghost" data-dedit="' + i + '"' + (x.due ? '' : ' disabled') + '>Изменить</button><button type="button" class="btn ghost" data-ddel="' + i + '">Удалить</button></div>') + '</div>';
        }).join('') + '<p class="pill warn" id="exDErr" hidden></p>';
      var sh = sheet(html), box = sh.querySelector('.vbox');
      box.onclick = function (ev) {
        var b = ev.target.closest('button'); if (!b) return; var x;
        if (b.hasAttribute('data-close')) { closeSheet(); try { N().rerender(); } catch (e) { } return; }
        var fail = function () { var er = box.querySelector('#exDErr'); er.textContent = '⚠ Не сохранено — память телефона заполнена. Скопируйте текст.'; er.hidden = false; };
        if (b.dataset.dsame != null) { ed = +b.dataset.dsame; edText = refreshHydro(L[ed].d.same, L[ed].d.hy, L[ed].k, L[ed].date); exam0 = ''; render(); var er0 = box.querySelector('#exDErr'); return; } // «как утром» — отдельное подтверждение: форма со временем осмотра, текст можно править
        if (b.dataset.dedit != null) { ed = +b.dataset.dedit; edText = null; exam0 = ''; render(); return; }
        if (b.hasAttribute('data-dcancel')) { ed = null; edText = null; render(); return; }
        if (b.dataset.dsave != null) {
          x = L[+b.dataset.dsave]; var t = box.querySelector('[data-dtext]').value, ex = box.querySelector('[data-dexam]').value; if (!t.trim()) return;
          edText = t; exam0 = ex;
          var er = box.querySelector('#exDErr');
          if (!examOk(x.date, x.slot, ex)) { er.textContent = 'Укажите время вашего осмотра: внутри интервала ' + x.slot + ' и не позже текущего. Будущую часть интервала записать нельзя.'; er.hidden = false; return; }
          if (!confirmDraft(x.k.id, x.date, x.slot, t, ex)) return fail();
          ed = null; edText = null; exam0 = ''; render();
          var lbl = '✓ ' + esc(x.k.label) + ', ' + esc(x.slot) + ' — в дневнике (осмотр ' + esc(ex) + ')', cmr = confirmDraft.cm;
          var tfn = cmr && cmr.tf ? (cmr.tf.ids.length ? ' · ✓ факт кормления в гидробаланс: ' + cmr.tf.ids.length : '') + (cmr.tf.fail.length ? ' · ⚠ ' + esc(cmr.tf.fail.join('; ')) : '') : '';
          lbl += tfn;
          var cmDone = function () { toast(lbl + (cmr.state === 'done' ? ' · ✓ клиническая память' : '')); };
          var cmFail = function () { toast(lbl + ' · ⚠ в клиническую память НЕ записано', 'Повторить запись в память', function () { if (cmr.record()) cmDone(); else cmFail(); }, true); };
          if (!cmr || cmr.state === 'off') toast(lbl);
          else if (cmr.state === 'edited') toast(lbl + ' · клиническая память: текст изменён вручную — значения не перенесены');
          else if (cmr.state === 'failed') cmFail(); else cmDone();
          return;
        }
        if (b.dataset.ddel != null) {
          x = L[+b.dataset.ddel]; var e = x.k.days[x.date], saved = JSON.parse(JSON.stringify(e.drafts));
          delete e.drafts[x.slot]; if (!Object.keys(e.drafts).length) delete e.drafts;
          if (!saveOK(x.k)) { e.drafts = saved; return fail(); } render(); return;
        }
      };
    }
    render();
  }
  function draftBtn() {
    var m = /^#kid-(.+)$/.exec(location.hash), id = m ? decodeURIComponent(m[1]) : null;
    var onHome = location.hash === '#kids' || location.hash === '';
    var old = document.getElementById('exDraftBtn');
    var n = (onHome || id) ? draftList(id).filter(function (x) { return x.due; }).length : 0;
    if (!n) { if (old) old.remove(); return; }
    var lbl = '📝 Черновики к подтверждению: ' + n;
    if (old) { if (old.textContent !== lbl) old.textContent = lbl; return; }
    var anchor = onHome ? document.getElementById('exHome') : document.getElementById('exKidBtn'); if (!anchor) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'exDraftBtn'; b.className = 'btn ghost ex-draftbtn'; b.textContent = lbl;
    b.onclick = function () { openDrafts(id); };
    anchor.parentNode.insertBefore(b, anchor.nextSibling);
  }

  /* ================= ГЛАВНЫЙ ЭКРАН ================= */
  function home() {
    if (location.hash !== '#kids' && location.hash !== '') return;
    var strip = document.querySelector('.pro-strip'); if (!strip || document.getElementById('exHome')) return;
    var n = kidsList().length, tdy = today(), done = 0;
    kidsList().forEach(function (k) { var e = k.days && k.days[tdy]; if (e && (e.note || (e.slotNote && Object.keys(e.slotNote).length))) done++; });
    var hb = document.createElement('div'); hb.id = 'exHome'; hb.className = 'ex-home';
    hb.innerHTML =
      '<button type="button" class="ex-tile t2" id="exTExp"><span class="ex-ti">⚡</span><b>Экспресс-дневник</b><small>любой ребёнок, любой день — сразу диктовка</small></button>' +
      '<button type="button" class="ex-tile t1" id="exTKids"><span class="ex-ti">👶</span><b>Мои дети</b><small>' + n + ' в отделении · дневник сегодня: ' + done + ' из ' + n + '</small></button>' +
      '<button type="button" class="ex-tile t3" id="exTNew"><span class="ex-ti">＋</span><b>Поступил ребёнок</b><small>роды, анамнез, первичный осмотр</small></button>';
    strip.parentNode.insertBefore(hb, strip.nextSibling);
    // остальные кнопки — в «Инструменты смены», ничего не удаляем
    var tools = document.createElement('details'); tools.id = 'exTools'; tools.className = 'card csec';
    tools.innerHTML = '<summary><b>🧰 Инструменты смены</b> <span class="meta">обход, диктовка по детям, события, лента</span></summary>';
    if (lsGet('tools') === '1') tools.open = true;
    tools.addEventListener('toggle', function () { lsSet('tools', tools.open ? '1' : '0'); });
    hb.parentNode.insertBefore(tools, hb.nextSibling);
    hb.querySelector('#exTExp').onclick = function () { open(); };
    hb.querySelector('#exTKids').onclick = function () { var l = document.querySelector('.list .kidrow'); if (l) l.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    hb.querySelector('#exTNew').onclick = function () {
      var d = Array.prototype.filter.call(document.querySelectorAll('details.csec'), function (x) { return /Поступил ребёнок/.test((x.querySelector('summary') || {}).textContent || ''); })[0];
      if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); var i = d.querySelector('input'); if (i) setTimeout(function () { i.focus(); }, 400); }
    };
  }
  function tuck() {
    var tools = document.getElementById('exTools'); if (!tools) return;
    ['rdLink', 'slLink'].forEach(function (id) { var el = document.getElementById(id); if (el && el.parentNode !== tools) tools.appendChild(el); });
  }
  function kidBtn() {
    var m = /^#kid-(.+)$/.exec(location.hash); if (!m || document.getElementById('exKidBtn')) return;
    var h1 = document.querySelector('main h1, #app h1, h1'); if (!h1) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'exKidBtn'; b.className = 'btn pro-btn ex-kidbtn'; b.textContent = '⚡ Экспресс-дневник';
    b.onclick = function () { open({ kid: decodeURIComponent(m[1]) }); };
    h1.parentNode.insertBefore(b, h1.nextSibling);
  }
  function tick() { home(); tuck(); kidBtn(); draftBtn(); }

  var st = document.createElement('style');
  st.textContent =
    '.ex-home{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}' +
    '.ex-tile{display:flex;flex-direction:column;align-items:flex-start;gap:3px;text-align:left;border:0;border-radius:18px;padding:16px 14px;cursor:pointer;font:inherit;color:var(--ink);background:var(--card);box-shadow:0 1px 0 var(--line),0 6px 18px rgba(15,35,60,.08);min-height:104px}' +
    '.ex-tile b{font-size:17px;line-height:1.2}.ex-tile small{font-size:12.5px;color:var(--muted);line-height:1.3}.ex-ti{font-size:24px;line-height:1;margin-bottom:4px}' +
    '.ex-tile.t2{grid-column:1/-1;min-height:116px;background:linear-gradient(135deg,#0e5e66,#13808a);color:#fff}.ex-tile.t2 small{color:rgba(255,255,255,.85)}.ex-tile.t2 b{font-size:20px}' +
    '.ex-tile:active{transform:scale(.98)}#exTools summary{flex-wrap:wrap}#exTools summary b{flex:1}#exTools summary .meta{display:block;width:100%;order:3;font-size:12.5px;font-weight:400;margin-top:2px}#exTools .rd-links{margin:10px 0 2px}' +
    '.ex-kidbtn{width:100%;margin:6px 0 10px}' +
    '.ex-box{padding-bottom:calc(18px + env(safe-area-inset-bottom))}.ex-h{display:flex;align-items:center;gap:8px;font-size:18px;margin-bottom:4px}.ex-h b{flex:1}.ex-step{font-size:12.5px;color:var(--muted)}.ex-x{border:0;background:none;font-size:20px;color:var(--muted);padding:6px 10px;cursor:pointer}' +
    '.ex-l{margin:12px 2px 6px}.ex-auto{color:var(--accent);font-weight:600}.ex-slots{margin-top:6px}.ex-slots button{font-size:13px}' +
    '.ex-dpick{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--line);border-radius:99px;padding:2px 8px;font-size:13px}.ex-dpick.on{border-color:var(--accent);background:var(--accent-soft)}.ex-dpick input{border:0;background:none;font:inherit;color:var(--ink);width:118px}' +
    '.ex-ta{position:relative}.ex-ta textarea{width:100%;box-sizing:border-box;font-size:16px;line-height:1.45;padding-right:58px}.ex-mic{position:absolute;right:8px;bottom:10px;width:46px;height:46px;border-radius:50%;border:0;background:var(--accent);color:#fff;font-size:21px;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.18)}.ex-mic.on{background:#c0392b;animation:exP 1.2s infinite}@keyframes exP{50%{box-shadow:0 0 0 10px rgba(192,57,43,.15)}}' +
    '.ex-tip{margin:6px 2px;font-size:12.5px}.ex-act{position:sticky;bottom:0;background:var(--card);padding:10px 0 2px;gap:8px;flex-wrap:wrap;z-index:2}.ex-act .btn{flex:1 1 40%;text-align:center}' +
    '.ex-kid{margin:2px 2px 8px;font-size:14px}.ex-miss{margin:0 2px 8px;color:var(--warn)}' +
    '.ex-sec{margin:10px 0;padding:12px}.ex-sec h3{margin:0 0 8px;font-size:15px}.ex-fld{display:grid;grid-template-columns:96px 1fr;gap:8px;align-items:center;padding:6px 0;border-top:1px solid var(--line)}.ex-fld:first-of-type{border-top:0}' +
    '.ex-fl{font-size:13px;color:var(--muted)}.ex-fld.miss .ex-fl{color:var(--warn);font-weight:600}.ex-fc{gap:6px}.ex-fc button{font-size:13px;padding:6px 10px}' +
    '.ex-in{font:inherit;font-size:16px;padding:8px 10px;border:1px solid var(--line);border-radius:var(--r-in,10px);background:var(--card-2);color:var(--ink);width:100%;box-sizing:border-box}.ex-fld.miss .ex-in{border-color:var(--warn);background:var(--warn-bg)}' +
    '.ex-ev{margin:0 0 6px;padding-left:18px}.ex-ev li{margin:3px 0}.ph.ph-done{opacity:.75}' +
    '.ex-cond{border:1.5px solid #c9d6e2}.ex-cond.off{opacity:.55}.ex-cond .ex-cdel{margin-left:auto;font-size:16px;padding:4px 8px}.ex-ph .ex-tag{margin-left:6px}.ex-qt{margin:6px 0 2px;padding-left:16px;font-size:13px;line-height:1.45;color:var(--ink)}.ex-qt li{margin:3px 0;font-style:italic}.ex-addc{margin:10px 0}.ex-addc>.btn{width:100%}#exPick .chips button{font-size:13px}.ex-cq{margin-top:2px}.ex-ph{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.ex-ph h3{margin:0}' +
    '.ex-tag{display:inline-block;font-size:12px;font-weight:600;border-radius:99px;padding:2px 9px;background:var(--line);color:var(--ink);white-space:nowrap}.ex-tag.ok{background:#e3f4e8;color:#1e7a3c}.ex-tag.warn{background:var(--warn-bg);color:var(--warn)}.ex-tag.bad{background:var(--bad-bg,#fde8e8);color:var(--bad,#b3261e)}' +
    '.ex-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0}.ex-grid label{font-size:13px;color:var(--muted);display:flex;flex-direction:column;gap:4px}' +
    '.ex-gate{margin-top:10px}.ex-gate button[aria-pressed=true]{background:var(--bad-bg,#fde8e8);color:var(--bad,#b3261e);border-color:var(--bad,#b3261e)}' +
    '.ex-eval{background:var(--card-2);border-radius:12px;padding:8px 10px;margin:10px 0}.ex-eval p{margin:3px 0;font-size:14px}' +
    '.ex-src{display:block;font-size:11.5px;color:var(--muted);margin-top:3px;text-decoration:none}a.ex-src{color:var(--accent)}' +
    '.ex-wh{margin:14px 0 6px;font-size:15px}.ex-world{list-style:none;margin:0;padding:0}.ex-world li{padding:9px 0;border-top:1px solid var(--line)}.ex-world p{margin:4px 0 0;font-size:13.5px;line-height:1.45}.ex-wr{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.ex-flag{font-size:18px}' +
    '.ex-dis{margin:8px 0;padding:8px 10px;border-left:3px solid var(--warn);background:var(--warn-bg);border-radius:6px}.ex-dis p{margin:3px 0;font-size:13px}' +
    '.ex-ci button{font-size:12.5px;padding:5px 9px}.ex-ci button[aria-pressed=true]{background:var(--bad-bg,#fde8e8);color:var(--bad,#b3261e);border-color:var(--bad,#b3261e)}' +
    '.ex-dose{list-style:none;margin:0;padding:0}.ex-dose li{padding:8px 0;border-top:1px solid var(--line)}.ex-dose li.no p{text-decoration:line-through;opacity:.6}.ex-dose p{margin:3px 0 0;font-size:14px}.ex-dose b{font-family:var(--num)}' +
    '.ex-tact button{font-size:13.5px}.ex-sup{font-size:13px;color:#1e7a3c;margin:8px 0 4px}.ex-ag{margin:8px 0;padding:8px 10px;border-left:3px solid var(--warn);background:var(--warn-bg);border-radius:6px}.ex-ag p{margin:3px 0;font-size:13px}.ex-ag textarea{width:100%;box-sizing:border-box;margin-top:6px}' +
    '.ex-q{margin:4px 0 8px;padding:8px 10px;border-left:3px solid var(--accent);background:var(--accent-soft);border-radius:6px;font-size:13.5px;line-height:1.45}' +
    '.ex-dr{color:var(--warn)}.ex-drow{margin:8px 0;padding:10px}.ex-dtx{white-space:normal;line-height:1.45;font-size:14.5px}.ex-draftbtn{display:block;width:100%;margin:8px 0}' +
    '.ex-fe{margin:3px 0;font-size:14px}.ex-fe .ex-x{padding:0 6px}.ex-out{width:100%;box-sizing:border-box;font-size:15px;line-height:1.5}.ex-slh{margin:12px 2px 4px;font-weight:700;font-size:14px;color:var(--accent)}.ex-mode{margin-top:8px}.ex-fcalc{margin-top:8px;padding:8px 10px;border-radius:10px;background:var(--accent-soft)}.ex-fcalc p{margin:3px 0;font-size:14px}.ex-vrow{padding:8px 0;border-top:1px solid var(--line)}.ex-vrow b{font-size:13px}.ex-vg{display:flex;gap:6px;margin:5px 0}.ex-vg .ex-in{flex:1;min-width:0;padding:7px 6px;font-size:15px;text-align:center}.ex-vrow>.ex-in{font-size:14px;padding:7px 9px}.ex-check{margin:10px 0;padding:10px 12px}.ex-c{margin:5px 0 0;font-size:13.5px;padding-left:20px;position:relative}.ex-c:before{position:absolute;left:0}.ex-c.ok:before{content:"✓";color:#1e7a3c}.ex-c.warn:before{content:"!";color:var(--warn);font-weight:700}.ex-c.bad:before{content:"⚠";color:var(--bad,#b3261e)}';
  document.head.appendChild(st);

  new MutationObserver(function () { clearTimeout(tick._t); tick._t = setTimeout(tick, 90); }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('hashchange', function () { setTimeout(tick, 160); });
  setTimeout(tick, 700);
  window.__neoExpress = { dolS: dolS, fluidAdd: fluidAdd, fluidVoid: fluidVoid, hydroStale: hydroStale, fluidFact: fluidFact, hydro: hydro, drafts: draftList, openDrafts: openDrafts, confirmDraft: confirmDraft, shiftDate: shiftDate, open: open, parse: parse, build: build, cctx: cctx, ctext: ctext, state: function () { return E; }, events: eventPhrases, examOk: examOk, gate: gate, withExam: withExam, slotBounds: slotBounds, buildDay: function () { return buildDay(E); } };
})();
