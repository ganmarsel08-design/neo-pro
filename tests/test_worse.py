"""Быстрая фиксация ухудшения: хронология мероприятий по времени врача, текст в нужном интервале дневника. Синтетические данные."""
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
KIDS = [kid('w1', 'Кювез 7 Сидоров'), kid('w2', 'Кювез 8 Сидорова')]


async def open_worse(page, kid_id='w1', hm='15:20'):
    await page.wait_for_selector('#slWorse'); await page.click('#slWorse'); await page.wait_for_selector('#slText')
    assert await page.locator('.sl-types [data-type="wors"][aria-pressed="true"]').count() == 1
    await page.click('.sl-kids [data-kid="%s"]' % kid_id); await page.wait_for_timeout(100)
    await page.fill('#slTime', hm)


async def kid_of(page, i):
    return await page.evaluate("i=>window.__neo.kids().find(k=>k.id===i)", i)


async def test_worse_with_chronology_goes_to_interval(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await open_worse(page)
    await page.click('.sl-q [data-q="0"]'); await page.click('.sl-q [data-q="1"]')
    assert await page.locator('#slText').input_value() == 'Апноэ, брадикардия'
    await page.fill('#slText', 'Апноэ, брадикардия до 80 в мин, десатурация до 72%')
    await page.click('[data-m="0"]')                                   # нет шагов — создаётся шаг с текущим временем
    await page.fill('[data-sh="0"]', '15:22')
    await page.click('[data-sadd]'); await page.fill('[data-sh="1"]', '15:25'); await page.click('[data-m="6"]')
    await page.click('#slSave'); await page.wait_for_timeout(300)
    k = await kid_of(page, 'w1')
    note = k['days']['2026-11-26']['slotNote']['15:00–18:00']
    assert note == 'В 15:20 ухудшение: апноэ, брадикардия до 80 в мин, десатурация до 72%; в 15:22 тактильная стимуляция; в 15:25 купировано.', note
    assert len(k['log']) == 1 and k['log'][0]['type'] == 'wors' and k['log'][0]['hm'] == '15:20'
    assert 'log' not in (await kid_of(page, 'w2')) or not (await kid_of(page, 'w2'))['log'], 'похожая фамилия — запись не у неё'
    assert not errs, errs


async def test_steps_out_of_order_or_empty_are_rejected(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await open_worse(page)
    await page.fill('#slText', 'Судороги')
    await page.click('[data-sadd]'); await page.fill('[data-sh="0"]', '15:10'); await page.fill('[data-st="0"]', 'Доложено ответственному врачу')
    await page.click('#slSave'); await page.wait_for_timeout(200)
    assert 'раньше предыдущего' in await page.locator('#slErr').inner_text()
    await page.fill('[data-sh="0"]', '15:30'); await page.fill('[data-st="0"]', '  ')
    await page.click('#slSave'); await page.wait_for_timeout(200)
    assert 'напишите, что сделано' in await page.locator('#slErr').inner_text()
    k = await kid_of(page, 'w1')
    assert not k.get('log') and not k.get('days'), 'при ошибке ничего не записано'
    await page.click('[data-sdel="0"]'); await page.click('#slSave'); await page.wait_for_timeout(300)
    k = await kid_of(page, 'w1')
    assert k['days']['2026-11-26']['slotNote']['15:00–18:00'] == 'В 15:20 ухудшение: судороги.'
    assert not errs, errs


async def test_night_chronology_across_midnight(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, now=(2026, 11, 27, 0, 20))
    await page.wait_for_selector('#slWorse'); await page.click('#slWorse'); await page.wait_for_selector('#slText')
    await page.click('.sl-kids [data-kid="w1"]'); await page.wait_for_timeout(100)
    await page.click('.sl-dates [data-date="2026-11-26"]'); await page.wait_for_timeout(100)
    await page.fill('#slTime', '23:50'); await page.fill('#slText', 'Апноэ')
    await page.click('[data-sadd]'); await page.fill('[data-sh="0"]', '00:05'); await page.fill('[data-st="0"]', 'Санация ВДП, купировано')
    await page.click('#slSave'); await page.wait_for_timeout(300)
    k = await kid_of(page, 'w1')
    assert k['days']['2026-11-26']['slotNote']['21:00–24:00'] == 'В 23:50 ухудшение: апноэ; в 00:05 санация ВДП, купировано.', k['days']
    assert not errs, errs


async def test_undo_removes_worse_exactly(browser, base):
    page, errs, _ = await open_app(browser, base, [kid('w1', 'Кювез 7 Сидоров', days={'2026-11-26': {'slotNote': {'15:00–18:00': 'Осмотр в 15:05.'}}})])
    await open_worse(page)
    await page.fill('#slText', 'Десатурация до 80%'); await page.click('[data-m="3"]'); await page.fill('[data-sh="0"]', '15:21')
    await page.click('#slSave'); await page.wait_for_selector('.vundo button')
    k = await kid_of(page, 'w1')
    assert k['days']['2026-11-26']['slotNote']['15:00–18:00'] == 'Осмотр в 15:05. В 15:20 ухудшение: десатурация до 80%; в 15:21 увеличение FiO2.'
    await page.click('.vundo button'); await page.wait_for_timeout(300)
    k = await kid_of(page, 'w1')
    assert k['days']['2026-11-26']['slotNote']['15:00–18:00'] == 'Осмотр в 15:05.' and not k.get('log')
    assert not errs, errs


async def test_last_type_not_remembered_as_worse(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await open_worse(page); await page.fill('#slText', 'Апноэ'); await page.click('#slSave'); await page.wait_for_timeout(300)
    await page.click('#slOpen'); await page.wait_for_selector('#slText')
    assert await page.locator('.sl-types [data-type="wors"][aria-pressed="true"]').count() == 0, 'обычное «＋ Событие» не открывается как ухудшение'
    assert not errs, errs


# --- диспетчер: после ухудшения нет более поздних записей ---

async def rc(page, pid='w1'):
    S = await page.evaluate("()=>window.__neoDispatch.scan(window.__neo.kids())")
    r = [x for x in S['rows'] if x['id'] == pid][0]
    return [t['text'] for t in r['tasks'] if t['kind'] == 'recheck'], S


async def test_recheck_task_until_later_record(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)              # сейчас 16:00
    t, S = await rc(page); assert t == [] and S['totals']['recheck'] == 0, 'без ухудшения задачи нет'
    await open_worse(page); await page.fill('#slText', 'Апноэ'); await page.click('#slSave'); await page.wait_for_timeout(300)
    t, S = await rc(page)
    assert t == ['после ухудшения в 15:20 более поздних записей по ребёнку нет'], t
    assert S['totals']['recheck'] == 1 and (await rc(page, 'w2'))[0] == [], 'похожая фамилия — не у неё'
    txt = await page.evaluate("()=>window.__neoDispatch.handover(window.__neoDispatch.scan(window.__neo.kids()))")
    assert 'после ухудшения в 15:20 более поздних записей по ребёнку нет' in txt
    await page.click('#slOpen'); await page.wait_for_selector('#slText')
    await page.click('.sl-kids [data-kid="w1"]'); await page.fill('#slTime', '15:40'); await page.fill('#slText', 'Состояние стабильнее')
    await page.click('#slSave'); await page.wait_for_timeout(300)
    t, S = await rc(page); assert t == [] and S['totals']['recheck'] == 0, t
    assert not errs, errs


async def test_recheck_night_shift(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, now=(2026, 11, 27, 0, 40))
    await page.wait_for_selector('#slWorse'); await page.click('#slWorse'); await page.wait_for_selector('#slText')
    await page.click('.sl-kids [data-kid="w1"]'); await page.click('.sl-dates [data-date="2026-11-26"]')
    await page.fill('#slTime', '23:50'); await page.fill('#slText', 'Апноэ'); await page.click('#slSave'); await page.wait_for_timeout(300)
    t, _ = await rc(page); assert t == ['после ухудшения в 23:50 более поздних записей по ребёнку нет'], t
    assert not errs, errs


async def test_recheck_ignores_future_records(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)              # сейчас 16:00
    await open_worse(page); await page.fill('#slText', 'Апноэ'); await page.click('#slSave'); await page.wait_for_timeout(300)
    # запись «из будущего» (17:00) в журнале и осмотр в памяти на 17:30 не закрывают задачу
    await page.evaluate("""()=>{ localStorage.setItem('neo.exp.memory','1');
      const k=window.__neo.kids().find(x=>x.id==='w1'); k.log.push({id:'fut1', type:'note', date:'2026-11-26', hm:'17:00', text:'из будущего', ts:1}); window.__neo.save(k);
      const r=__neoMemory.store.recordExpress({op:'fx', pid:'w1', date:'2026-11-26', slot:'15:00–18:00', exam:'15:00', f:{hr:150}, now: Date.parse('2026-11-26T15:30:00+05:00'), source:'manual'});
      if(!r.ok) throw new Error(JSON.stringify(r)); }""")
    t, _ = await rc(page)
    assert t == ['после ухудшения в 15:20 более поздних записей по ребёнку нет'], t
    # будущее ухудшение не маскирует уже произошедшее
    await page.evaluate("""()=>{ const k=window.__neo.kids().find(x=>x.id==='w1'); k.log=k.log.filter(x=>x.id!=='fut1'); k.log.push({id:'fut2', type:'wors', date:'2026-11-26', hm:'17:10', text:'Апноэ', ts:2}); window.__neo.save(k); }""")
    t, _ = await rc(page)
    assert t == ['после ухудшения в 15:20 более поздних записей по ребёнку нет'], t
    assert not errs, errs
