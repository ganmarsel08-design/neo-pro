// Слияние облачной копии (функции из src/app.js как есть). Выход 1 — правка одного из устройств потеряна.
const fs = require('fs'), path = require('path');
const s = fs.readFileSync(path.join(__dirname, '..', 'src/app.js'), 'utf8');
const a = s.indexOf('  var Jx = (e) => {'), b = s.indexOf('  var Yi = (e, t) =>');
if (a < 0 || b < 0) { console.log('Не нашёл функции слияния в src/app.js'); process.exit(2); }
global.window = {};
eval(s.slice(a, b) + '; global.Gd = Gd;');
const base = { id: 'k1', label: 'Синтетик', days: { '2026-11-26': { note: 'утро' } }, log: [], upd: 1000 };
const A = JSON.parse(JSON.stringify(base)); A.days['2026-11-26'].slotNote = { '12:00–15:00': 'дневник A' }; A.upd = 2000;
const B = JSON.parse(JSON.stringify(base)); B.log.push({ id: 'e1', hm: '13:40', text: 'событие B' }); B.upd = 2100;
const k = Gd({ kids: [A], del: {} }, { kids: [B], del: {} }).kids[0];
const keptA = !!((k.days['2026-11-26'].slotNote || {})['12:00–15:00']), keptB = k.log.length === 1;
console.log('правка A сохранена:', keptA, '| правка B сохранена:', keptB);
if (!(keptA && keptB)) process.exit(1);

// --- сходимость и удаление (sync-events) ---
{
  const A2 = { id: 'k2', label: 'К', log: [{ id: 'e1', ts: 10, text: 'x' }, { id: 'e2', ts: 20, text: 'y' }], upd: 1000 };
  const D = JSON.parse(JSON.stringify(A2)); D.log = D.log.filter(e => e.id !== 'e1'); D.ldel = { e1: 3000 }; D.upd = 3000;   // удалено на устройстве D
  const O = JSON.parse(JSON.stringify(A2)); O.upd = 1500;                                                                    // старая копия на другом устройстве
  const m1 = Gd({ kids: [D], del: {} }, { kids: [O], del: {} }).kids[0], m2 = Gd({ kids: [O], del: {} }, { kids: [D], del: {} }).kids[0];
  if (m1.log.some(e => e.id === 'e1')) { console.log('удалённое событие воскресло'); process.exit(1); }
  if (JSON.stringify(m1) !== JSON.stringify(m2)) { console.log('слияние не коммутативно'); process.exit(1); }
  // конфликт: тот же id, разное содержимое — проигравшее не теряется, результат одинаков на обоих устройствах
  const X = { id: 'k3', label: 'К', log: [{ id: 'e1', ts: 10, text: 'версия X' }], upd: 5 }, Y = { id: 'k3', label: 'К', log: [{ id: 'e1', ts: 12, text: 'версия Y' }], upd: 6 };
  const c1 = Gd({ kids: [X], del: {} }, { kids: [Y], del: {} }).kids[0], c2 = Gd({ kids: [Y], del: {} }, { kids: [X], del: {} }).kids[0];
  if (JSON.stringify(c1) !== JSON.stringify(c2)) { console.log('конфликт: устройства расходятся'); process.exit(1); }
  if (c1.log.length !== 1 || !(c1.conf || []).some(x => x.lost && x.lost.text)) { console.log('проигравшая версия не сохранена в conf'); process.exit(1); }
  // идемпотентность
  const c3 = Gd({ kids: [c1], del: {} }, { kids: [X], del: {} }).kids[0];
  if (JSON.stringify(c3) !== JSON.stringify(c1)) { console.log('повторное слияние меняет результат'); process.exit(1); }
  console.log('сходимость, удаление, конфликт, идемпотентность: ок');
}

// --- ревью #14: служебные id, ревизия против удаления, отдельные метки удаления log/fluid ---
{
  const fail = (m) => { console.log(m); process.exit(1); };
  const both = (x, y) => [Gd({ kids: [x], del: {} }, { kids: [y], del: {} }).kids[0], Gd({ kids: [y], del: {} }, { kids: [x], del: {} }).kids[0]];
  const protoOk = () => Object.getPrototypeOf({}) === Object.prototype && !('text' in {}) && typeof ({}).toString === 'function';
  for (const bad of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype']) {
    const X = JSON.parse(`{"id":"k","label":"К","log":[{"id":"${bad}","ts":10,"text":"событие"}],"days":{"${bad}":{"note":"x"}},"upd":5}`);
    const Y = JSON.parse(`{"id":"k","label":"К","log":[{"id":"${bad}","ts":10,"text":"событие"},{"id":"e2","ts":11,"text":"второе"}],"upd":6}`);
    const [m1, m2] = both(X, Y);
    if (JSON.stringify(m1) !== JSON.stringify(m2)) fail('служебный id ' + bad + ': устройства расходятся');
    if (m1.log.map(e => e.id).join() !== bad + ',e2') fail('служебный id ' + bad + ': событие потеряно ' + JSON.stringify(m1.log));
    if (!Object.prototype.hasOwnProperty.call(m1.days, bad)) fail('служебный ключ дня ' + bad + ' потерян');
    // пациент и удаление с тем же служебным id
    const P1 = JSON.parse(`{"id":"${bad}","label":"Кувез","log":[],"upd":1}`), P2 = JSON.parse(`{"id":"${bad}","label":"Кувез","log":[{"id":"e1","ts":3,"text":"x"}],"upd":2}`);
    const g = Gd({ kids: [P1], del: {} }, { kids: [P2], del: JSON.parse(`{"${bad}":1}`) });
    if (g.kids.length !== 1 || g.kids[0].id !== bad || g.kids[0].log.length !== 1) fail('пациент со служебным id ' + bad + ' потерян');
    if (!Object.prototype.hasOwnProperty.call(g.del, bad)) fail('метка удаления пациента ' + bad + ' потеряна');
    if (!protoOk()) fail('изменён прототип объектов при id ' + bad);
  }
  // исправление после удаления: событие 100, удаление 200, исправление 300 — исправление не теряется молча
  const base = { id: 'k4', label: 'К', log: [{ id: 'e1', ts: 100, text: 'исходно' }], upd: 1 };
  const D = { id: 'k4', label: 'К', log: [], ldel: { e1: 200 }, upd: 200 };
  const E = { id: 'k4', label: 'К', log: [{ id: 'e1', ts: 100, rev: 300, text: 'исправлено' }], upd: 300 };
  let [r1, r2] = both(D, E);
  if (JSON.stringify(r1) !== JSON.stringify(r2)) fail('удаление/исправление: устройства расходятся');
  if (r1.log.length !== 1 || r1.log[0].text !== 'исправлено') fail('исправление после удаления потеряно: ' + JSON.stringify(r1));
  if (!(r1.conf || []).some(c => c.reason === 'edited_after_delete' && c.path === 'log#e1')) fail('расхождение удаление/исправление не в conf');
  // удаление после исправления побеждает; исходная версия до удаления не воскресает
  [r1] = both({ id: 'k4', label: 'К', log: [], ldel: { e1: 400 }, upd: 400 }, E);
  if (r1.log.length !== 0) fail('удалённое после исправления событие воскресло');
  [r1] = both(D, base);
  if (r1.log.length !== 0) fail('удалённое событие воскресло (старая копия)');
  // неизвестная ревизия: удаляется, но версия сохраняется в conf
  [r1] = both(D, { id: 'k4', label: 'К', log: [{ id: 'e1', text: 'без ts' }], upd: 2 });
  if (r1.log.length !== 0 || !(r1.conf || []).some(c => c.reason === 'deleted_unknown_rev' && c.lost && c.lost.text === 'без ts')) fail('событие без ревизии потеряно молча');
  // log и fluid: удаление в одной коллекции не трогает другую (оба направления)
  const L = { id: 'k5', label: 'К', log: [], fluid: [{ id: 'e1', ts: 100, ml: 6 }], ldel: { e1: 200 }, upd: 200 };
  const F = { id: 'k5', label: 'К', log: [{ id: 'e1', ts: 100, text: 'запись' }], fluid: [{ id: 'e1', ts: 100, ml: 6 }], upd: 100 };
  [r1, r2] = both(L, F);
  if (JSON.stringify(r1) !== JSON.stringify(r2)) fail('log/fluid: устройства расходятся');
  if (r1.log.length !== 0 || r1.fluid.length !== 1 || r1.fluid[0].ml !== 6) fail('удаление записи журнала стёрло гидробаланс: ' + JSON.stringify(r1));
  const F2 = { id: 'k5', label: 'К', log: [{ id: 'e1', ts: 100, text: 'запись' }], fluid: [], fdel: { e1: 200 }, upd: 200 };
  [r1] = both(F2, F);
  if (r1.log.length !== 1 || r1.fluid.length !== 0) fail('удаление гидробаланса стёрло запись журнала: ' + JSON.stringify(r1));
  // повтор слияния ничего не меняет
  if (JSON.stringify(Gd({ kids: [r1], del: {} }, { kids: [r1], del: {} }).kids[0]) !== JSON.stringify(r1)) fail('повторное слияние меняет результат');
  console.log('служебные id, удаление против исправления, log/fluid раздельно: ок');
}
