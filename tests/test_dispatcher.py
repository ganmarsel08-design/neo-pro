"""Диспетчер смены: 21 ребёнок, похожие фамилии, переход через полночь, черновики, передача дежурства. Синтетические данные."""
import json
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
D = '2026-11-26'


def ward():
    ks = [
        kid('a1', 'Кювез 1 Иванов', days={D: {'note': 'Осмотр в 09:00. Состояние стабильное.', 'slotNote': {'12:00–15:00': 'Осмотр в 13:00. Без динамики.'}}}),
        kid('a2', 'Кювез 2 Иванова', days={D: {'drafts': {'12:00–15:00': {'text': 'Состояние ___', 'same': None, 'at': 1}}}}),
        kid('a3', 'Кювез 3 Иванов (двойня 1)', bd='2026-11-21'),
        kid('a4', 'Кювез 4 выписан', out=True),
    ]
    ks += [kid('b%02d' % i, 'Койка %d Петров%s' % (i, 'а' if i % 2 else '')) for i in range(5, 23)]
    return ks


async def scan(page, **o):
    return await page.evaluate("o=>window.__neoDispatch.scan(window.__neo.kids(), Object.assign({mem:false}, o))", o)


async def test_scan_21_kids_tasks_per_patient(browser, base):
    page, errs, _ = await open_app(browser, base, ward())
    S = await scan(page)
    assert S['shift'] == D and S['current'] and S['totals']['kids'] == 21, S['totals']
    by = {r['id']: r for r in S['rows']}
    assert 'a4' not in by, 'выписанный не в диспетчере'
    assert by['a1']['tasks'] == [], by['a1']['tasks']
    t2 = [(t['kind'], t['slot']) for t in by['a2']['tasks']]
    assert t2 == [('missing', '08:30–12:00'), ('confirm', '12:00–15:00')], t2
    # черновик Ивановой не «переезжает» к Иванову-двойне
    assert [(t['kind'], t['slot']) for t in by['a3']['tasks']] == [('missing', '08:30–12:00'), ('missing', '12:00–15:00')]
    cur = [s for s in by['a3']['slots'] if s['st'] == 'current']
    assert [s['slot'] for s in cur] == ['15:00–18:00'], 'текущий интервал — не пропуск'
    assert all(s['st'] == 'future' for s in by['a3']['slots'][3:])
    # прошли 08:30–12:00 и 12:00–15:00: a2 — 1 пропуск + 1 черновик, a3 — 2, ещё 18 детей — по 2
    assert S['totals'] == {'kids': 21, 'confirm': 1, 'missing': 1 + 2 + 18 * 2, 'feed': 0, 'recheck': 0, 'clean': 1}, S['totals']
    assert by['a3']['dol'] == {'dam': 5, 'act': 6}, by['a3']['dol']
    assert not errs, errs


async def test_night_belongs_to_previous_shift(browser, base):
    page, errs, _ = await open_app(browser, base, ward(), now=(2026, 11, 27, 2, 10))
    S = await scan(page)
    assert S['shift'] == D, 'в 02:10 идёт смена 26.11'
    r = [x for x in S['rows'] if x['id'] == 'a1'][0]
    st = {s['slot']: s['st'] for s in r['slots']}
    assert st['21:00–24:00'] == 'past' and st['00:00–03:00'] == 'current' and st['03:00–06:00'] == 'future', st
    assert [t['slot'] for t in r['tasks']] == ['15:00–18:00', '18:00–21:00', '21:00–24:00']
    prev = await scan(page, shift='2026-11-25')
    assert prev['current'] is False and all(s['st'] == 'past' for s in prev['rows'][0]['slots'])
    assert not errs, errs


async def test_handover_text_factual(browser, base):
    page, errs, _ = await open_app(browser, base, ward())
    txt = await page.evaluate("()=>{const D=window.__neoDispatch; return D.handover(D.scan(window.__neo.kids(), {mem:false}))}")
    assert txt.startswith('Передача дежурства 26.11 16:00 · смена 26.11 08:30 · детей: 21'), txt[:80]
    assert 'Кювез 3 Иванов (двойня 1), 5-е сут по Дамумед (6-е факт.)' in txt
    assert 'Кювез 2 Иванова' in txt and 'черновик 12:00–15:00 — подтвердить после осмотра' in txt
    assert 'Кювез 1 Иванов, ' in txt and 'Дневник за прошедшие интервалы оформлен' in txt
    assert 'выписан' not in txt
    assert 'Поддержка' not in txt and 'Показатели' not in txt, 'без клинической памяти — никаких «последних известных»'
    assert txt.rstrip().endswith('актуальное состояние — по осмотру.')
    assert not errs, errs


async def test_memory_last_known_with_event_time(browser, base):
    page, errs, _ = await open_app(browser, base, ward())
    await page.evaluate("""()=>{ localStorage.setItem('neo.exp.memory','1');
      const r=__neoMemory.store.recordExpress({op:'t1', pid:'a3', date:'2026-11-26', slot:'15:00–18:00', f:{hr:156, spo2:92, mode:'CPAP', peep:6, fio2:25, feed:'4', feedQ:3, feedRt:'зонд'}, now: Date.parse('2026-11-26T15:50:00+05:00'), source:'dictation'});
      if(!r.ok || r.ids.length!==3) throw new Error(JSON.stringify(r)); }""")
    S = await page.evaluate("()=>window.__neoDispatch.scan(window.__neo.kids())")
    m = [r for r in S['rows'] if r['id'] == 'a3'][0]['mem']
    assert m['support']['text'].startswith('CPAP') and m['support']['at'] == '2026-11-26T15:50:00+05:00', m
    assert m['feeding']['text'] == '4 мл каждые 3 ч, зонд', m
    assert 'ЧСС 156' in m['vitals']['text'] and m['vitals']['mixed'] is False, m
    other = [r for r in S['rows'] if r['id'] == 'a2'][0]['mem']
    assert other == {'support': None, 'feeding': None, 'vitals': None, 'given': None, 'every_h': None, 'plan_at': None}, 'события одного ребёнка не видны у другого'
    txt = await page.evaluate("()=>window.__neoDispatch.handover(window.__neoDispatch.scan(window.__neo.kids()))")
    assert 'Поддержка (последнее известное, 26.11 15:50): CPAP' in txt and 'Кормление назначено (26.11 15:50): 4 мл каждые 3 ч, зонд' in txt
    assert not errs, errs


async def test_dispatcher_page(browser, base):
    page, errs, _ = await open_app(browser, base, ward())
    await page.wait_for_selector('#dpLink')
    await page.click('#dpLink'); await page.wait_for_selector('.dp-kid')
    assert await page.locator('.dp-kid').count() == 21
    assert await page.locator('.dp-kid[data-id="a1"] .dp-c').count() == 8
    tot = await page.locator('#dpTot').inner_text()
    assert 'Детей: 21' in tot and 'черновиков к подтверждению: 1' in tot, tot
    await page.click('#dpOnly'); await page.wait_for_timeout(100)
    assert await page.locator('.dp-kid[data-id="a1"]').count() == 0 and await page.locator('.dp-kid').count() == 20
    await page.click('[data-drafts="a2"]'); await page.wait_for_selector('[data-dedit]')
    assert await page.locator('.ex-drow').count() == 1, 'открываются черновики именно этого ребёнка'
    assert not errs, errs


async def test_copy_handover(browser, base):
    page, errs, _ = await open_app(browser, base, ward(), hash='#disp')
    await page.wait_for_selector('#dpCopy')
    await page.evaluate("()=>{ navigator.clipboard.writeText=async t=>{ window.__copied=t; }; }")
    await page.click('#dpCopy'); await page.wait_for_timeout(200)
    t = await page.evaluate("()=>window.__copied")
    assert t and t.startswith('Передача дежурства') and t.count('Кювез') == 3, t
    assert 'скопирована: 21' in await page.locator('.vundo.dp').inner_text()
    assert not errs, errs
