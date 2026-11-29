"""Интеграционная приёмка двух цепочек PR (гидробаланс #11 + storage/sync #13–14): синтетический пациент A.
План 10 мл → факт 6 мл (partial) + отмена остатка; позднее recorded_at; копия → восстановление → второе устройство →
синхронизация → повтор → перезапуск → quota. Черновик/экспорт: проекция гидробаланса (вертикальный срез P1 ещё не реализован — NOT RUN)."""
import json, subprocess, hashlib, pytest
from pathlib import Path
import datetime
from harness import open_app, kid, QUOTA_JS, TZ

pytestmark = pytest.mark.asyncio
ROOT = Path(__file__).resolve().parent.parent
A = kid('A-1', 'Кувез 1', bd='2026-11-26', ga='28', bw='1100')
FP = {'tot': 10, 'mlkg': 9.1, 'n': 1, 'w': 1100, 'wSrc': 'масса при рождении'}
NOW_LATE = (2026, 11, 28, 0, 20)         # запись сделана в 00:20, событие — 23:55 предыдущих суток
H = "(fp)=>window.__neoExpress.hydro({iv:0}, fp, window.__neo.kids().find(k=>k.id==='A-1'), '2026-11-27')"
ADD = "(o)=>window.__neoExpress.fluidAdd('A-1', Object.assign({date:'2026-11-27'}, o))"


def merge(a, b):
    r = subprocess.run(['node', 'tests/sync_merge_cli.js'], cwd=ROOT, input=json.dumps({'a': a, 'b': b}), capture_output=True, text=True)
    assert r.returncode == 0, r.stderr; return json.loads(r.stdout)


async def kids(page): return await page.evaluate("()=>JSON.parse(localStorage.getItem('neo.kids')||'[]')")
T0 = int(datetime.datetime(2026, 11, 28, 0, 20, tzinfo=TZ).timestamp() * 1000)    # recorded_at: 28.11.2026 00:20 Asia/Almaty


def strict_fact(f, ml=6):
    """Каждое поле проверяется отдельно: перепутанная дата/время/объём/статус/время записи — провал."""
    assert f['id'] == 'ev-fact'
    assert f['date'] == '2026-11-27', f['date']
    assert f['hm'] == '23:55', f['hm']
    assert f['ml'] == ml and not isinstance(f['ml'], str), f['ml']
    assert f['st'] == 'partial', f['st']
    assert T0 <= f['ts'] <= T0 + 120_000, ('recorded_at вне 28.11 00:20 +2 мин', f['ts'] - T0)


def fl(k, i): return [x for x in (k.get('fluid') or []) if x['id'] == i]


async def test_two_chains_acceptance(browser, base):
    # --- устройство 1: план 10 мл (в проекции), факт 6 мл с event_id, отмена остатка, позднее recorded_at ---
    p1, errs, _ = await open_app(browser, base, [A], now=NOW_LATE)
    r = await p1.evaluate(ADD, {'id': 'ev-fact', 'kind': 'feed', 'hm': '23:55', 'ml': '6', 'st': 'partial'}); assert r['ok'], r
    r = await p1.evaluate(ADD, {'id': 'ev-rest', 'kind': 'feed', 'hm': '23:55', 'st': 'cancelled', 'from': 'ev-fact'}); assert r['ok'], r
    k1 = (await kids(p1))[0]; f1 = fl(k1, 'ev-fact')[0]
    strict_fact(f1); assert k1['id'] == 'A-1'
    t = await p1.evaluate(H, FP)
    assert 'энтерально по плану 10 мл (9 мл/кг по массе 1100 г' in t and 'зарегистрировано 6,0 мл по 1 подтверждённым кормлениям из 1 плановых' in t and 'пропущено/отменено 1' in t, t    # план 10 не в балансе; факт 6 — один раз; остаток отменён
    snap = {'id': f1['id'], 'date': f1['date'], 'hm': f1['hm'], 'ts': f1['ts'], 'pid': k1.get('pid', k1['id'])}

    # --- копия → восстановление на устройстве 1 (идемпотентно) и на чистом устройстве 2 ---
    text = await p1.evaluate("()=>window.__neoStore.buildBackup()")
    v = await p1.evaluate("async(t)=>{const v=await window.__neoStore.verify(t); return window.__neoStore.restore(v.data)}", text)
    assert v['ok'] and v['rep']['events'] == 0 and v['rep']['added'] == 0, v
    p2, errs2, _ = await open_app(browser, base, [kid('Z-0', 'Кувез 9')], now=NOW_LATE)       # на втором телефоне — другой ребёнок
    v2 = await p2.evaluate("async(t)=>{const v=await window.__neoStore.verify(t); return window.__neoStore.restore(v.data)}", text)
    assert v2['ok'] and v2['rep']['added'] == 1, v2
    kd2 = {k['id']: k for k in await kids(p2)}
    g = fl(kd2['A-1'], 'ev-fact')[0]
    strict_fact(g)                                                                           # после восстановления: все поля как были

    # --- устройство 2 вносит своё: новое событие и конфликтную версию того же event_id ---
    for pg, o in [(p2, {'id': 'ev-two', 'kind': 'feed', 'hm': '00:10', 'ml': '2', 'st': 'given'}),
                  (p1, {'id': 'ev-c', 'kind': 'feed', 'hm': '00:05', 'ml': '4', 'st': 'given'}),
                  (p2, {'id': 'ev-c', 'kind': 'feed', 'hm': '00:05', 'ml': '5', 'st': 'given'})]:
        r = await pg.evaluate(ADD, o); assert r['ok'], r
    a1 = [k for k in await kids(p1)]; b1 = [k for k in await kids(p2) if k['id'] == 'A-1']
    m1, m2 = merge(a1, b1), merge(b1, a1)
    assert json.dumps(m1, sort_keys=True) == json.dumps(m2, sort_keys=True), 'устройства сходятся к одному результату'
    m3 = merge(m1, b1)
    assert json.dumps(m3, sort_keys=True) == json.dumps(m1, sort_keys=True), 'повторная синхронизация ничего не меняет'
    mk = [k for k in m1 if k['id'] == 'A-1'][0]
    assert len(fl(mk, 'ev-fact')) == 1 and len(fl(mk, 'ev-two')) == 1 and len(fl(mk, 'ev-c')) == 1, 'факты не задвоены'
    strict_fact(fl(mk, 'ev-fact')[0])
    # политика конфликта одного event_id (4 мл vs 5 мл): побеждает больший ts, при равенстве — большая JSON-строка; проигравший в conf
    va, vb = fl([k for k in a1 if k['id'] == 'A-1'][0], 'ev-c')[0], fl(b1[0], 'ev-c')[0]
    win, lose = sorted([va, vb], key=lambda x: (x['ts'], json.dumps(x, sort_keys=True)))[::-1]
    ec = fl(mk, 'ev-c')[0]; assert ec['ml'] == win['ml'] and {win['ml'], lose['ml']} == {4, 5}
    assert [c['lost']['ml'] for c in mk['conf'] if c['path'] == 'fluid#ev-c'] == [lose['ml']], 'проигравшее значение сохранено ровно один раз'
    EXPECT = '%d,0' % (6 + 2 + win['ml'])

    # --- перезапуск устройства 1 с результатом слияния: данные на месте, проекция верна ---
    await p1.evaluate("(m)=>localStorage.setItem('neo.kids', JSON.stringify(m))", m1)
    await p1.reload(); await p1.wait_for_timeout(1200)
    k1b = [k for k in await kids(p1) if k['id'] == 'A-1'][0]
    strict_fact(fl(k1b, 'ev-fact')[0])
    t = await p1.evaluate(H, FP)
    assert 'энтерально по плану 10 мл (9 мл/кг по массе 1100 г' in t and ('зарегистрировано %s мл по 3 подтверждённым кормлениям из 1 плановых' % EXPECT) in t, t   # точная сумма; план и отмена не входят
    # --- quota при восстановлении: нет ложного успеха, база не тронута ---
    before = await p1.evaluate("()=>window.__neoStore.dbSha()")
    await p1.evaluate(QUOTA_JS)
    r = await p1.evaluate("async(t)=>{const v=await window.__neoStore.verify(t); const d=Object.assign({},v.data); d.kids=d.kids.concat([{id:'Q-1',label:'Кувез 7'}]); return window.__neoStore.restore(d)}", text)
    assert r['ok'] is False, r
    assert await p1.evaluate("()=>window.__neoStore.dbSha()") == before
    assert await p1.evaluate("()=>['restore.journal','restore.snap','restore.stage'].filter(k=>localStorage.getItem('neo.'+k)!==null)") == []


@pytest.mark.parametrize('field,bad', [('date', '2026-11-28'), ('hm', '23:56'), ('ml', 7), ('ml', '6'), ('st', 'given'), ('ts', 0), ('ts', T0 + 3_600_000), ('id', 'ev-x')])
def test_strict_fact_rejects_each_mutation(field, bad):
    """Негативные мутации: проверка приёмки не должна пропускать ни одно перепутанное поле (замечание по d023913)."""
    good = {'id': 'ev-fact', 'date': '2026-11-27', 'hm': '23:55', 'ml': 6, 'st': 'partial', 'ts': T0 + 1000}
    strict_fact(good)
    with pytest.raises(AssertionError):
        strict_fact(dict(good, **{field: bad}))
