"""Экспресс-дневник → подтверждённые события клинической памяти (эксперимент под флагом). Синтетические данные."""
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
KIDS = [kid('k1', 'Кювез 5 Сидоров', bd='2026-11-21', ga='25', bw='780')]
TXT = 'Сидоров, пятые сутки, CPAP PEEP 6 FiO2 25, сатурация 92, ЧСС 156. Живот мягкий, кормление по 4 мл каждые 3 часа через зонд.'


async def save_interval(page, flag=True, slot=None):
    await page.evaluate("f=>{ if(f) localStorage.setItem('neo.exp.memory','1'); else localStorage.removeItem('neo.exp.memory'); localStorage.setItem('neo.ex.day','0'); }", flag)
    await page.click('#exTExp'); await page.fill('#exText', TXT); await page.click('[data-kid="k1"]')
    if slot: await page.click('[data-slot="%s"]' % slot)
    await page.click('#exNext'); await page.wait_for_timeout(400)
    await page.click('#exBuild'); await page.wait_for_selector('#exSave')
    await page.click('#exSave'); await page.wait_for_selector('.vundo.ex')


async def events(page):
    return await page.evaluate("()=>(JSON.parse(localStorage.getItem('neo.cm.v1')||'{\"events\":[]}').events)")


async def test_current_interval_creates_confirmed_events(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page)
    ev = await events(page)
    types = sorted(e['type'] for e in ev)
    assert types == ['feeding_plan', 'support_change', 'vitals'], ev
    fp = [e for e in ev if e['type'] == 'feeding_plan'][0]['data']
    assert fp['volume'] == {'value': 4, 'unit': 'мл'} and fp['every_h'] == 3 and fp['route'] == 'зонд', fp
    v = [e for e in ev if e['type'] == 'vitals'][0]
    assert v['patient_id'] == 'k1' and v['status'] == 'confirmed' and v['author'] is None and v['source'] == 'dictation'
    assert v['data']['vitals']['spo2'] == {'value': 92, 'unit': '%'} and v['data']['vitals']['hr'] == {'value': 156, 'unit': '/мин'}
    assert v['event_time'].startswith('2026-11-26T16:0') and v['event_time'].endswith('+05:00') and v['recorded_at'] == v['event_time']
    assert not errs, errs


async def test_flag_off_writes_nothing(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, flag=False)
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.v1')") is None
    assert not errs, errs


async def test_past_interval_no_events(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, slot='08:30–12:00')
    assert await events(page) == [], 'время измерения прошлого интервала неизвестно — события не создаются'
    assert not errs, errs


async def test_undo_cancels_events_by_new_versions(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page)
    await page.click('.vundo.ex button'); await page.wait_for_timeout(200)
    ev = await events(page)
    assert len(ev) == 6 and sum(1 for e in ev if e['status'] == 'cancelled') == 3, ev
    live = await page.evaluate("()=>__neoMemory.effective(JSON.parse(localStorage.getItem('neo.cm.v1')), 'k1').events")
    assert live == []
    assert not errs, errs
