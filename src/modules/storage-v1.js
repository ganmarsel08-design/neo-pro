/* storage-v1: проверяемая резервная копия, ступенчатое восстановление с журналом и откатом, миграция схемы.
   Принципы: (1) ничего не меняем, пока файл не прошёл проверку; (2) перед изменением — снимок текущей базы с проверкой чтением;
   (3) прерывание на любом шаге → после перезапуска база возвращается к снимку (байт в байт) либо уже полностью новая;
   (4) одинаковый event_id не дублируется, тот же id с другим содержимым не перезаписывается молча (конфликт);
   (5) совпадение койки не основание для слияния — только устойчивый id пациента. Старую базу не удаляем. */
(function () {
  var APP = "neo-pro", VER = 2, P = "neo.";
  var DATA = ["kids", "kidsDel", "team", "teamT"];            // ключи базы (без префикса)
  var TX = DATA.concat(["conflicts", "cm.v1"]);               // ключи, которые восстановление меняет одной транзакцией (конфликты и журнал клинической памяти — часть базы)
  var J = P + "restore.journal", SNAP = P + "restore.snap", STAGE = P + "restore.stage", LAST = P + "bak.last", CONF = P + "conflicts";

  var ls = function () { return window.localStorage; };
  function get(k) { try { return ls().getItem(k); } catch (e) { return null; } }
  function set(k, v) { ls().setItem(k, v); if (ls().getItem(k) !== v) throw new Error("verify:" + k); }   // запись с проверкой чтением
  function del(k) { try { ls().removeItem(k); } catch (e) { } }
  function step(name) { var f = window.__neoStoreFault; if (f && f === name) { var e = new Error("crash:" + name); e.crash = true; throw e; } }
  function parse(s, d) { try { return s == null ? d : JSON.parse(s); } catch (e) { return d; } }

  function sha(str) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(str)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    });
  }
  function snapshotRaw() { var o = {}; TX.forEach(function (k) { var v = get(P + k); if (v !== null) o[k] = v; }); return o; }    // сырые строки, как лежат
  function dbString() { return JSON.stringify(snapshotRaw()); }
  function dbSha() { return sha(dbString()); }

  /* ---------- резервная копия ---------- */
  function buildBackup() {
    var b = { kids: parse(get(P + "kids"), []), del: parse(get(P + "kidsDel"), {}), team: parse(get(P + "team"), null), teamT: parse(get(P + "teamT"), 0) };
    var cm = parse(get(P + "cm.v1"), null); if (cm) b.cm = cm;     // журнал клинической памяти (неизменяемые события, документы) — в той же копии
    var payload = JSON.stringify(b);
    return sha(payload).then(function (sum) { return JSON.stringify({ app: APP, v: VER, saved: new Date().toISOString(), sum: sum, payload: payload }); });
  }
  /* ---------- шифрование файла копии (Issue #3, P0: незашифрованный экспорт медданных не допускается) ----------
     AES-GCM 256, ключ из пароля через PBKDF2-SHA256. Внутри — обычная копия v2 с контрольной суммой, поэтому после
     расшифровки она проходит ту же проверку verify(). Пароль нигде не сохраняется. Неверный пароль и повреждённый
     файл неразличимы (GCM-тег) — в обоих случаях база не меняется. */
  var ENC = "neo-pro-enc", ITER = 310000, MINPASS = 8;
  function b64(u8) { var s = ""; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
  function ub64(s) { var t = atob(s), u = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; }
  function derive(pass, salt, iter) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]).then(function (k) {
      return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt, iterations: iter, hash: "SHA-256" }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  function encrypt(text, pass) {
    if (typeof pass !== "string" || pass.length < MINPASS) return Promise.reject(new Error("weak_password"));
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    return derive(pass, salt, ITER).then(function (key) { return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, new TextEncoder().encode(text)); })
      .then(function (ct) { return JSON.stringify({ app: APP, enc: ENC, v: 1, kdf: { name: "PBKDF2-SHA256", iter: ITER, salt: b64(salt) }, alg: "AES-GCM-256", iv: b64(iv), ct: b64(new Uint8Array(ct)) }); });
  }
  function isEnc(text) { var f = parse(text, null); return !!(f && typeof f === "object" && f.enc === ENC); }
  function decrypt(text, pass) {
    var f = parse(text, null);
    if (!f || f.enc !== ENC || f.v !== 1 || !f.kdf || typeof f.ct !== "string" || typeof f.iv !== "string") return Promise.resolve({ ok: false, reason: "not_encrypted_backup" });
    if (typeof pass !== "string" || !pass) return Promise.resolve({ ok: false, reason: "password_required" });
    var iter = +f.kdf.iter; if (!(iter >= 100000 && iter <= 10000000)) return Promise.resolve({ ok: false, reason: "bad_kdf" });
    try { var salt = ub64(f.kdf.salt), iv = ub64(f.iv), ct = ub64(f.ct); } catch (e) { return Promise.resolve({ ok: false, reason: "wrong_password_or_corrupt" }); }
    return derive(pass, salt, iter).then(function (key) { return crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, ct); })
      .then(function (pt) { return { ok: true, text: new TextDecoder().decode(pt) }; }, function () { return { ok: false, reason: "wrong_password_or_corrupt" }; });
  }

  /* Проверка до любых изменений. Возвращает {ok, reason, data, legacy}. */
  function verify(text) {
    var f; try { f = JSON.parse(text); } catch (e) { return Promise.resolve({ ok: false, reason: "truncated_or_not_json" }); }
    if (!f || typeof f !== "object") return Promise.resolve({ ok: false, reason: "not_object" });
    if (f.app && f.app !== APP) return Promise.resolve({ ok: false, reason: "wrong_app" });
    if (f.v === 1 && Array.isArray(f.kids)) {      // старый формат без суммы: принимаем структурно, помечаем legacy
      if (!f.kids.every(function (k) { return k && typeof k.id === "string" && k.id; })) return Promise.resolve({ ok: false, reason: "bad_kid" });
      return Promise.resolve({ ok: true, legacy: true, data: { kids: f.kids, del: f.del || {}, team: f.team || null, teamT: f.teamT || 0 } });
    }
    if (f.v !== VER) return Promise.resolve({ ok: false, reason: "unknown_schema_version" });
    if (typeof f.payload !== "string" || typeof f.sum !== "string") return Promise.resolve({ ok: false, reason: "missing_fields" });
    return sha(f.payload).then(function (s) {
      if (s !== f.sum) return { ok: false, reason: "checksum_mismatch" };
      var d = parse(f.payload, null);
      if (!d || !Array.isArray(d.kids) || !d.kids.every(function (k) { return k && typeof k.id === "string" && k.id; })) return { ok: false, reason: "bad_payload" };
      if (d.cm !== undefined) {                                        // журнал клинической памяти: каждое событие — по контракту v1
        var M = window.__neoMemory;
        if (!d.cm || typeof d.cm !== "object" || !Array.isArray(d.cm.events) || !Array.isArray(d.cm.docs || [])) return { ok: false, reason: "bad_cm_journal" };
        if (!M || typeof M.mergeJournals !== "function") return { ok: false, reason: "cm_module_missing" };
        for (var i = 0; i < d.cm.events.length; i++) { var r = M.validateEvent(d.cm.events[i]); if (!r || !r.ok) return { ok: false, reason: "bad_cm_event" }; }
        if (!(d.cm.docs || []).every(function (x) { return x && typeof x.doc_id === "string" && x.doc_id && typeof x.patient_id === "string" && typeof x.text === "string"; })) return { ok: false, reason: "bad_cm_doc" };
      }
      return { ok: true, data: d };
    });
  }

  /* ---------- слияние ---------- */
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function mergeList(local, incoming, kind, kid, rep) {
    var out = (local || []).slice(), idx = new Map(); out.forEach(function (x) { if (x && x.id) idx.set(String(x.id), x); });   // Map: id «__proto__»/«constructor» — обычный ключ
    (incoming || []).forEach(function (x) {
      if (!x || !x.id) { out.push(x); return; }
      var ex = idx.get(String(x.id));
      if (!ex) { out.push(x); idx.set(String(x.id), x); rep.events++; return; }
      if (same(ex, x)) { rep.skipped++; return; }
      rep.conflicts.push({ kind: kind, kid: kid, id: x.id, local: ex, incoming: x });   // местное не перезаписываем
    });
    return out;
  }
  function merge(localKids, incoming) {
    var rep = { added: 0, events: 0, skipped: 0, conflicts: [], bedClash: [] }, out = (localKids || []).slice(), byId = new Map();
    out.forEach(function (k) { byId.set(String(k.id), k); });
    (incoming || []).forEach(function (k) {
      var ex = byId.get(String(k.id));
      if (!ex) {
        var clash = out.filter(function (o) { return o.label && k.label && o.label === k.label; })[0];
        if (clash) rep.bedClash.push({ incoming: k.id, local: clash.id, label: k.label });   // койка занята другим пациентом — не сливаем
        out.push(k); byId.set(String(k.id), k); rep.added++; return;
      }
      var m = Object.assign({}, ex);
      ["log", "fluid"].forEach(function (f) { if ((k[f] || []).length) m[f] = mergeList(ex[f], k[f], f, k.id, rep); });
      out[out.indexOf(ex)] = m; byId.set(String(k.id), m);
    });
    return { kids: out, rep: rep };
  }

  /* ---------- восстановление ---------- */
  function own(o, k, v) { Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); }   // ключ «__proto__» — собственное поле, не прототип
  function applyDb(raw) { TX.forEach(function (k) { var cur = get(P + k); if (raw[k] === undefined) { if (cur !== null) del(P + k); } else if (cur !== raw[k]) set(P + k, raw[k]); }); }   // пишем только изменившиеся ключи: откат при quota не требует записи
  function restore(data) {
    var before, plan;
    return dbSha().then(function (h) {
      before = h;
      var raw = snapshotRaw(), m = merge(parse(raw.kids, []), data.kids), del0 = parse(raw.kidsDel, {}), next = Object.assign({}, raw);
      next.kids = JSON.stringify(m.kids);
      var d2 = {}; Object.keys(del0 || {}).forEach(function (k) { own(d2, k, del0[k]); });
      Object.keys(data.del || {}).forEach(function (k) { own(d2, k, Math.max(Object.prototype.hasOwnProperty.call(d2, k) ? d2[k] : 0, data.del[k])); });
      next.kidsDel = JSON.stringify(d2);
      if (data.team && !(parse(raw.team, null) || {}).me) { next.team = JSON.stringify(data.team); next.teamT = JSON.stringify(data.teamT || 0); }
      if (data.cm) {                                                   // журнал: коммутативное слияние, расхождения версий сохраняются в journal.conflicts
        var cmLocal = parse(raw["cm.v1"], null), cmNext = window.__neoMemory.mergeJournals(cmLocal, data.cm), cs0 = JSON.stringify(cmNext);
        m.rep.cmEvents = cmNext.events.length - ((cmLocal && cmLocal.events) || []).length;
        m.rep.cmConflicts = cmNext.conflicts.length - ((cmLocal && cmLocal.conflicts) || []).length;
        if (cs0 !== raw["cm.v1"]) next["cm.v1"] = cs0;
      }
      if (m.rep.conflicts.length) {                                    // конфликты пишутся в той же транзакции: нет записи — нет ok
        var cl = parse(raw.conflicts, []), seen = new Set(cl.map(function (c) { return JSON.stringify(c); }));
        m.rep.conflicts.forEach(function (c) { var j = JSON.stringify(c); if (!seen.has(j)) { seen.add(j); cl.push(c); } });   // повторный импорт не дублирует
        var cs = JSON.stringify(cl); if (cs !== raw.conflicts) next.conflicts = cs;
      }
      plan = { raw: raw, next: next, rep: m.rep };
      set(SNAP, JSON.stringify(raw));                                  // 1. снимок текущей базы
      step("after-snapshot");
      set(J, JSON.stringify({ state: "staged", t: Date.now(), before: h }));   // 2. журнал
      step("after-journal");
      set(STAGE, JSON.stringify(next));                                // 3. результат на «чистовике»
      step("after-stage");
      set(J, JSON.stringify({ state: "commit", t: Date.now(), before: h }));   // 4. фиксируем начало записи
      step("after-commit-marker");
      set(P + "kids", next.kids);                                      // 5. запись в базу
      step("mid-commit");
      applyDb(next);
      step("after-commit");
      return dbSha();
    }).then(function (after) {
      var got = snapshotRaw();                                         // 6. проверка записанного — по каждому ключу (порядок ключей не важен)
      if (TX.some(function (k) { return got[k] !== plan.next[k]; })) throw new Error("verify:commit");
      set(J, JSON.stringify({ state: "done", before: before, after: after }));
      step("after-verify");
      try { set(LAST, JSON.stringify(plan.raw)); } catch (e) { }       // копия «до восстановления» (если есть место)
      del(STAGE); del(SNAP); del(J);
      return { ok: true, rep: plan.rep, before: before, after: after };
    }).catch(function (e) {
      if (e && e.crash) throw e;                                       // «обрыв процесса»: откат сделает recover() после перезапуска
      try { rollback(); } catch (x) { }
      return { ok: false, reason: String(e && e.message || e) };
    });
  }
  function rollback() {
    var s = parse(get(SNAP), null); if (!s) { del(J); del(STAGE); return false; }
    applyDb(s); del(STAGE); del(SNAP); del(J); return true;
  }
  /* Вызывается при запуске: незавершённое восстановление откатывается к снимку; завершённое — только чистится. */
  function recover() {
    var j = parse(get(J), null); if (!j) { del(STAGE); del(SNAP); return { state: "clean" }; }
    if (j.state === "done") { del(STAGE); del(SNAP); del(J); return { state: "finished" }; }
    var ok = rollback(); return { state: ok ? "rolled_back" : "cleared" };
  }

  /* ---------- миграция схемы 1 → 2 (устойчивый pid) ---------- */
  function migrate() {
    var cur = get(P + "schema"); if (cur === String(VER)) return { ok: true, already: true };
    var raw = get(P + "kids"), kids = parse(raw, []);
    var COPY = P + "mig.v1copy", changed = false;
    try {
      // страховочная копия исходных данных: пишется один раз и больше НИКОГДА не перезаписывается (повтор после сбоя не затрёт оригинал)
      if (raw !== null && get(COPY) === null) set(COPY, raw);
      step("mig-after-copy");
      var out = kids.map(function (k) { return k.pid ? k : Object.assign({}, k, { pid: k.id }); });
      changed = !same(out, kids);
      if (changed) set(P + "kids", JSON.stringify(out));
      step("mig-after-kids");
      set(P + "schema", String(VER));                                  // успех — только после проверенной записи
      return { ok: true, migrated: kids.length };
    } catch (e) {
      if (e && e.crash) throw e;
      // сбой после записи neo.kids: возвращаем базу к исходной строке, чтобы ok:false действительно означало «база не тронута»
      if (changed && get(P + "kids") !== raw) {
        try { set(P + "kids", raw); } catch (x) { return { ok: false, reason: String(e && e.message || e), dirty: true }; }
      }
      return { ok: false, reason: String(e && e.message || e) };
    }
  }

  window.__neoStore = { buildBackup: buildBackup, encrypt: encrypt, decrypt: decrypt, isEnc: isEnc, MINPASS: MINPASS, verify: verify, restore: restore, recover: recover, migrate: migrate, merge: merge, dbSha: dbSha, VER: VER };
  try { window.__neoStoreBoot = recover(); } catch (e) { window.__neoStoreBoot = { state: "error" }; }
  try { window.__neoStoreMig = migrate(); } catch (e) { window.__neoStoreMig = { ok: false }; }
})();
