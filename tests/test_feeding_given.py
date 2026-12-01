"""Отметки кормлений гидробаланса → факт кормления в клинической памяти; диспетчер — кормление по назначению. Синтетические данные."""
import json
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
D = '2026-11-26'
KIDS = [kid('g1', 'Кювез 9 Орлов'), kid('g2', 'Кювез 10 Орлова')]


async def flag(page, on=True):
    await page.evaluate("f=>{ if(f) localStorage.setItem('neo.exp.memory','1'); else localStorage.removeItem('neo.exp.memory'); }", on)


async def events(page):
    return await page.evaluate("()=>(JSON.parse(localStorage.getItem('neo.cm.v1')||'{\"events\":[]}').events)")


async def add(page, pid, hm, st='given', ml='4'):
    return await page.evaluate("a=>window.__neoExpress.fluidAdd(a[0], {kind:'feed', date:'2026-11-26', hm:a[1], st:a[2], ml:a[3]})", [pid, hm, st, ml])


async def test_feed_marks_become_feeding_given(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await flag(page)
    r = await add(page, 'g1', '12:00'); assert r['ok'] and r['cm'] == 'ok', r
    r = await add(page, 'g1', '15:00', 'partial', '2,5'); assert r['cm'] == 'ok', r
    r = await add(page, 'g1', '15:10', 'skipped', ''); assert r['ok'] and r['cm'] == 'ok', r
    ev = await events(page)
    assert [(e['type'], e['event_time'], e['data']) for e in ev] == [
        ('feeding_given', '2026-11-26T12:00:00+05:00', {'volume': {'value': 4, 'unit': 'мл'}}),
        ('feeding_given', '2026-11-26T15:00:00+05:00', {'volume': {'value': 2.5, 'unit': 'мл'}, 'partial': True})], ev
    assert all(e['patient_id'] == 'g1' for e in ev), 'похожая фамилия — не у неё'
    fid = (await page.evaluate("window.__neo.kids()[0].fluid[0].id"))
    v = await page.evaluate("id=>window.__neoExpress.fluidVoid('g1', id, 'не тому ребёнку')", fid)
    assert v['ok'] and v['cm'] == 'ok', v
    live = await page.evaluate("()=>__neoMemory.effective(JSON.parse(localStorage.getItem('neo.cm.v1')), 'g1').events.map(e=>e.event_time)")
    assert live == ['2026-11-26T15:00:00+05:00'], live
    assert not errs, errs


async def test_flag_off_writes_nothing_and_startup_catches_up(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    r = await add(page, 'g1', '12:00'); assert r['ok'] and r['cm'] == 'off', r
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.v1')") is None
    await flag(page); await page.reload(); await page.wait_for_timeout(1500)
    ev = await events(page)
    assert len(ev) == 1 and ev[0]['event_id'].startswith('fl:g1:'), 'при запуске отметки догоняют журнал'
    await page.reload(); await page.wait_for_timeout(1500)
    assert len(await events(page)) == 1, 'повтор при запуске без дублей'
    assert not errs, errs


async def test_journal_failure_does_not_lose_fluid(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await flag(page)
    await page.evaluate("()=>{ __neoMemory.store.syncFluid=function(){ return {ok:false, error:'storage'}; }; }")
    r = await add(page, 'g1', '12:00'); assert r['ok'] and r['cm'] == 'failed', r
    assert len(await page.evaluate("window.__neo.kids()[0].fluid")) == 1, 'гидробаланс сохранён несмотря на отказ журнала'
    assert await events(page) == []
    await page.reload(); await page.wait_for_timeout(1500)
    assert len(await events(page)) == 1, 'при следующем запуске записано'
    assert not errs, errs


async def plan(page, pid='g1', every=3):
    await page.evaluate("""a=>{ const r=__neoMemory.store.recordExpress({op:'p-'+a[0], pid:a[0], date:'2026-11-26', slot:'08:30–12:00', exam:'09:00', f:{feed:'4', feedQ:a[1], feedRt:'зонд'}, now: Date.parse('2026-11-26T11:00:00+05:00'), source:'manual'});
      if(!r.ok || r.ids.length!==1) throw new Error(JSON.stringify(r)); }""", [pid, every])


async def test_dispatcher_feed_task_from_plan_and_last_mark(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)           # сейчас 16:00
    await flag(page); await plan(page)
    S = await page.evaluate("()=>window.__neoDispatch.scan(window.__neo.kids())")
    g1 = [r for r in S['rows'] if r['id'] == 'g1'][0]
    assert not [t for t in g1['tasks'] if t['kind'] == 'feed'], 'без единой отметки срок не вычисляется'
    await add(page, 'g1', '12:20')                                   # ожидалось ≈15:20, +30 мин запаса → к 16:00 просрочено
    S = await page.evaluate("()=>window.__neoDispatch.scan(window.__neo.kids())")
    g1 = [r for r in S['rows'] if r['id'] == 'g1'][0]
    ft = [t['text'] for t in g1['tasks'] if t['kind'] == 'feed']
    assert ft == ['кормление по назначению (каждые 3 ч): после отметки в 12:20 следующее не отмечено (ожидалось ≈15:20)'], g1['tasks']
    assert S['totals']['feed'] == 1
    assert g1['mem']['given']['text'] == '4 мл' and g1['mem']['given']['at'] == '2026-11-26T12:20:00+05:00'
    await add(page, 'g1', '15:30', 'skipped', '')                    # «пропущено» — тоже отметка: задачи нет
    S = await page.evaluate("()=>window.__neoDispatch.scan(window.__neo.kids())")
    assert S['totals']['feed'] == 0, S['totals']
    txt = await page.evaluate("()=>window.__neoDispatch.handover(window.__neoDispatch.scan(window.__neo.kids()))")
    assert 'Последнее отмеченное кормление (26.11 12:20): 4 мл' in txt
    g2 = [r for r in S['rows'] if r['id'] == 'g2'][0]
    assert g2['mem']['given'] is None and not [t for t in g2['tasks'] if t['kind'] == 'feed']
    assert not errs, errs


async def test_dispatcher_feed_task_needs_flag(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await flag(page); await plan(page); await add(page, 'g1', '12:00')
    await flag(page, False)
    S = await page.evaluate("()=>window.__neoDispatch.scan(window.__neo.kids())")
    assert S['totals']['feed'] == 0 and all(r['mem'] is None for r in S['rows'])
    assert not errs, errs
