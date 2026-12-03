"""Моделирование смены на 21 ребёнка: журнал, экспресс-значения, кормления, ухудшения, диспетчер, передача дежурства.
Главное — никакого переноса между детьми (похожие фамилии, двойни), одинаковый итог после перезапуска. Синтетические данные."""
import re
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
D = '2026-11-26'
SUR = ['Иванов', 'Иванова', 'Петров', 'Петрова', 'Сидоров', 'Сидорова', 'Орлов']
N = 21


def ward():
    return [kid('s%02d' % i, 'Койка %d %s' % (i + 1, SUR[i % len(SUR)]), bd='2026-11-%02d' % (18 + i % 7)) for i in range(N)]


SETUP = """async a=>{
  const [D, N] = a, M = window.__neoMemory, L = window.__neoLog, X = window.__neoExpress;
  localStorage.setItem('neo.exp.memory', '1');
  for (let i = 0; i < N; i++) {
    const id = 's' + String(i).padStart(2, '0'), pp = n => String(n).padStart(2, '0');
    L.add(id, {date: D, hm: '13:' + pp(i), type: 'rx', text: 'Мет' + pp(i)});
    const r = M.store.recordExpress({op: 'sim-' + id, pid: id, date: D, slot: '15:00–18:00', exam: '15:30', f: {hr: 100 + i, spo2: 90 + i % 8}, now: Date.parse(D + 'T15:50:00+05:00'), source: 'manual'});
    if (!r.ok) throw new Error(id + JSON.stringify(r));
    if (i % 2 === 0) { const f = X.fluidAdd(id, {kind: 'feed', date: D, hm: '12:' + pp(i), st: 'given', ml: String(2 + i % 5)}); if (!f.ok) throw new Error(JSON.stringify(f)); }
    if (i % 3 === 0) L.add(id, {date: D, hm: '15:' + pp(31 + i), type: 'wors', text: 'Апноэ Мет' + pp(i)});
    if (i % 6 === 0) L.add(id, {date: D, hm: '15:59', type: 'note', text: 'Позже Мет' + pp(i)});
  }
}"""


async def snapshot(page):
    return await page.evaluate("""()=>{
      const S = __neoDispatch.scan(__neo.kids()), j = JSON.parse(localStorage.getItem('neo.cm.v1')), M = __neoMemory;
      return { recheck: S.rows.filter(r => r.tasks.some(t => t.kind === 'recheck')).map(r => r.id).sort(), totals: S.totals,
        ev: j.events.length, hr: Object.fromEntries(S.rows.map(r => [r.id, (M.stateAt(j, r.id, Date.now()).vitals.hr || {}).value])),
        txt: __neoDispatch.handover(S) }; }""")


async def test_21_kids_shift_no_cross_patient_leak(browser, base):
    page, errs, _ = await open_app(browser, base, ward())
    await page.evaluate(SETUP, [D, N])
    s = await snapshot(page)
    ids = ['s%02d' % i for i in range(N)]
    # 1) значения памяти — каждому своё
    assert s['hr'] == {ids[i]: 100 + i for i in range(N)}, s['hr']
    # 2) в журнале событий каждое событие принадлежит существующему ребёнку, у каждого ровно свои
    own = await page.evaluate("""()=>{ const j = JSON.parse(localStorage.getItem('neo.cm.v1')), c = {}; j.events.forEach(e => { c[e.patient_id] = (c[e.patient_id] || 0) + 1; }); return c; }""")
    assert sorted(own) == ids, own
    # 3) метки в журнале смены — только у своего ребёнка
    leaks = await page.evaluate("""()=>{ const out = []; __neo.kids().forEach(k => { const mine = 'Мет' + k.id.slice(1), t = JSON.stringify([k.log, k.days]);
        __neo.kids().forEach(o => { if (o.id !== k.id && t.includes('Мет' + o.id.slice(1))) out.push(k.id + '<-' + o.id); }); if (!t.includes(mine)) out.push(k.id + ' потерял свою'); }); return out; }""")
    assert leaks == [], leaks
    # 4) задача «после ухудшения» — ровно у тех, у кого ухудшение без более поздней записи
    want = sorted(ids[i] for i in range(N) if i % 3 == 0 and i % 6 != 0)
    assert s['recheck'] == want and s['totals']['recheck'] == len(want), (s['recheck'], want)
    # 5) в передаче дежурства у каждого ребёнка свои показатели
    blocks, cur = {}, None
    for line in s['txt'].split('\n'):
        m = re.match(r'^Койка (\d+) ', line)
        if m: cur = int(m.group(1)) - 1; blocks[cur] = ''
        elif cur is not None: blocks[cur] += line + '\n'
    assert sorted(blocks) == list(range(N)), sorted(blocks)
    for i in range(N):
        assert ('ЧСС %d' % (100 + i)) in blocks[i], (i, blocks[i])
        for j in range(N):
            if j != i: assert ('ЧСС %d' % (100 + j)) not in blocks[i], (i, j)
        assert ('после ухудшения в 15:%02d' % (31 + i) in blocks[i]) == (i in [int(x[1:]) for x in want]), (i, blocks[i])
    assert not errs, errs


async def test_restart_gives_same_result(browser, base):
    page, errs, _ = await open_app(browser, base, ward())
    await page.evaluate(SETUP, [D, N])
    a = await snapshot(page)
    await page.reload(); await page.wait_for_timeout(1500)
    b = await snapshot(page)
    assert a['ev'] == b['ev'], ('события при запуске не дублируются', a['ev'], b['ev'])
    assert a['recheck'] == b['recheck'] and a['hr'] == b['hr'] and a['totals'] == b['totals']
    assert not errs, errs


async def test_midnight_events_stay_in_their_shift(browser, base):
    page, errs, _ = await open_app(browser, base, ward(), now=(2026, 11, 27, 0, 20))
    await page.evaluate("""a=>{ for (let i = 0; i < a[1]; i++) { const id = 's' + String(i).padStart(2, '0');
      __neoLog.add(id, {date: a[0], hm: '23:50', type: 'rx', text: 'Мет' + i});
      __neoLog.add(id, {date: '2026-11-27', hm: '00:05', type: 'note', text: 'Ночь ' + i}); } }""", [D, N])
    S = await page.evaluate("()=>__neoDispatch.scan(__neo.kids())")
    assert S['shift'] == D and S['totals']['kids'] == N
    for r in S['rows']:
        st = {x['slot']: x['rec'] for x in r['slots']}
        assert st['21:00–24:00'] == 'note' and st['00:00–03:00'] == 'note', (r['id'], st)
    assert not errs, errs
