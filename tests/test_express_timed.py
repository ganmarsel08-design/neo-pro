"""Issue #29: факты со временем из диктовки (план с …, факт кормления в …, процедура в …) — только после подтверждения
врачом, со своим временем, один раз. Синтетические данные."""
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
NOW = (2026, 11, 27, 0, 20)                      # после полуночи: интервал 21:00–24:00 смены 26.11
KIDS = [kid('t1', 'Кювез 5 Сидоров', bd='2026-11-21', ga='25', bw='780'), kid('t2', 'Кювез 6 Сидорова', bd='2026-11-21', ga='25', bw='780')]
FULL = ('Сидоров, состояние тяжёлое. ЧСС 152, сатурация 95. CPAP, PEEP 6, FiO2 25. '
        'План с 21:05: кормление грудным молоком по 15 мл каждые 3 часа через зонд. '
        'Фактически в 21:00 введено грудное молоко 12 мл через зонд. '
        'В 23:55 переустановлен желудочный зонд, положение проверено аспиратом.')
PLAN_ONLY = 'Сидоров, состояние тяжёлое. ЧСС 152. План с 21:05: кормление грудным молоком по 15 мл каждые 3 часа через зонд.'


async def events(page):
    return await page.evaluate("()=>(JSON.parse(localStorage.getItem('neo.cm.v1')||'{\"events\":[]}').events)")


async def go(page, text, tick=(), exam='21:20'):
    await page.evaluate("()=>{ localStorage.setItem('neo.exp.memory','1'); localStorage.setItem('neo.ex.day','0'); }")
    await page.click('#exTExp'); await page.fill('#exText', text); await page.click('[data-kid="t1"]')
    await page.click('.chips [data-date="2026-11-26"]'); await page.click('[data-slot="21:00–24:00"]')
    await page.click('#exNext'); await page.wait_for_timeout(400)
    for k in tick:
        await page.locator('#exTimed label:has-text("%s") input' % k).check()
    await page.fill('#exExam', exam); await page.click('#exBuild'); await page.wait_for_selector('#exSave')
    await page.click('#exSave'); await page.wait_for_selector('.vundo.ex'); await page.wait_for_timeout(300)


def brief(ev):
    return sorted((e['type'], e['event_time'][11:16], e['patient_id']) for e in ev if e.get('status') != 'cancelled')


async def test_nothing_ticked_nothing_structured_and_exam_time_kept(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, now=NOW, tools=False)
    await go(page, FULL, tick=())
    ev = await events(page)
    assert not [e for e in ev if e['type'] in ('feeding_given', 'intervention')], 'без подтверждения факт и процедура не пишутся'
    assert ('feeding_plan', '21:20', 't1') in brief(ev), brief(ev)                    # план без галочки — со временем осмотра
    assert not await page.evaluate("()=>(window.__neo.kids().find(k=>k.id==='t1').fluid||[]).length")
    assert not errs, errs


async def test_ticked_facts_keep_their_own_times_once(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, now=NOW, tools=False)
    assert True
    await go(page, FULL, tick=('План с 21:05', 'введено 12 мл', 'переустановлен'))
    ev = await events(page); b = brief(ev)
    assert ('feeding_plan', '21:05', 't1') in b and ('feeding_given', '21:00', 't1') in b and ('intervention', '23:55', 't1') in b, b
    assert not [x for x in b if x[2] == 't2'], 'похожий пациент — не у него'
    giv = [e for e in ev if e['type'] == 'feeding_given']; assert len(giv) == 1 and giv[0]['data']['volume']['value'] == 12, giv
    proc = [e for e in ev if e['type'] == 'intervention'][0]
    assert proc['data']['text'] == 'Переустановлен желудочный зонд, положение проверено аспиратом', proc
    n = len(ev)
    await page.reload(); await page.wait_for_timeout(1500)
    assert len(await events(page)) == n, 'повтор после перезагрузки без дублей'
    assert await page.evaluate("()=>window.__neo.kids().find(k=>k.id==='t1').fluid.length") == 1
    assert not errs, errs


async def test_plan_only_has_no_given_fact(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, now=NOW, tools=False)
    await go(page, PLAN_ONLY, tick=('План с 21:05',))
    b = brief(await events(page))
    assert ('feeding_plan', '21:05', 't1') in b and not [x for x in b if x[0] in ('feeding_given', 'intervention')], b
    assert not errs, errs


async def test_undo_removes_fact_and_events(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, now=NOW, tools=False)
    await go(page, FULL, tick=('введено 12 мл', 'переустановлен'))
    await page.click('.vundo.ex button'); await page.wait_for_timeout(500)
    live = await page.evaluate("()=>__neoMemory.effective(JSON.parse(localStorage.getItem('neo.cm.v1')), 't1').events.map(e=>e.type)")
    assert 'feeding_given' not in live and 'intervention' not in live, live
    assert not errs, errs


async def test_draft_keeps_selection_until_confirmed(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, now=NOW, tools=False)
    await page.evaluate("()=>{ localStorage.setItem('neo.exp.memory','1'); localStorage.setItem('neo.ex.day','0'); }")
    await page.click('#exTExp'); await page.fill('#exText', FULL); await page.click('[data-kid="t1"]')
    await page.click('.chips [data-date="2026-11-26"]'); await page.click('[data-slot="21:00–24:00"]')
    await page.click('#exNext'); await page.wait_for_timeout(400)
    for k in ('введено 12 мл', 'переустановлен'):
        await page.locator('#exTimed label:has-text("%s") input' % k).check()
    await page.click('#exBuild'); await page.wait_for_selector('#exSave')              # без времени осмотра — черновик
    await page.click('#exSave'); await page.wait_for_timeout(300)
    assert not [e for e in await events(page) if e['type'] in ('feeding_given', 'intervention')], 'черновик — ничего не записано'
    assert not await page.evaluate("()=>(window.__neo.kids().find(k=>k.id==='t1').fluid||[]).length")
    txt = await page.evaluate("()=>window.__neo.kids().find(k=>k.id==='t1').days['2026-11-26'].drafts['21:00–24:00'].text")
    ok = await page.evaluate("t=>window.__neoExpress.confirmDraft('t1','2026-11-26','21:00–24:00',t,'21:20')", txt)
    assert ok
    await page.wait_for_timeout(300)
    b = brief(await events(page))
    assert ('feeding_given', '21:00', 't1') in b and ('intervention', '23:55', 't1') in b, b
    assert not errs, errs
