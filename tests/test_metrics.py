"""Локальный счётчик ввода: время/нажатия/символы до сохранения; без фамилий и текста. Синтетические данные."""
import json
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
KIDS = [kid('m1', 'Кювез 5 Метелев'), kid('m2', 'Кювез 6 Метелева')]


async def runs(page):
    return await page.evaluate("()=>window.__neoMetrics.runs()")


async def test_shiftlog_saved_run_counted_without_patient_data(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    assert await runs(page) == []
    await page.wait_for_selector('#slWorse'); await page.click('#slWorse'); await page.wait_for_selector('#slText')
    await page.click('.sl-kids [data-kid="m1"]'); await page.fill('#slTime', '15:20')
    await page.type('#slText', 'Апноэ')
    await page.click('#slSave'); await page.wait_for_timeout(300)
    r = await runs(page)
    assert len(r) == 1 and r[0]['k'] == 'shiftlog', r
    assert r[0]['taps'] >= 2 and r[0]['chars'] == 5 and r[0]['ms'] >= 0, r
    raw = await page.evaluate("()=>localStorage.getItem('neo.metrics.v1')")
    assert 'Метелев' not in raw and 'Апноэ' not in raw and 'm1' not in raw, 'в счётчике нет ни фамилии, ни текста, ни id ребёнка'
    assert not errs, errs


async def test_closed_without_save_not_counted(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await page.wait_for_selector('#slWorse'); await page.click('#slWorse'); await page.wait_for_selector('#slText')
    await page.type('#slText', 'abc')
    await page.evaluate("()=>document.getElementById('slsh').remove()")
    await page.wait_for_timeout(100)
    assert await runs(page) == []
    assert not errs, errs


async def test_abandoned_over_30_min_not_counted_and_summary(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await page.evaluate("""()=>{ const M=window.__neoMetrics; localStorage.setItem('neo.metrics.v1', JSON.stringify({v:1, runs:[
      {k:'express', ms:60000, taps:10, chars:20, at:1}, {k:'express', ms:30000, taps:6, chars:0, at:2}, {k:'express', ms:90000, taps:20, chars:40, at:3}]})); }""")
    s = await page.evaluate("()=>window.__neoMetrics.summary('express')")
    assert s['n'] == 3 and s['ms'] == {'med': 60000, 'min': 30000, 'max': 90000} and s['taps']['med'] == 10, s
    await page.click('#dpLink'); await page.wait_for_selector('#dpMet')
    t = await page.locator('#dpMet').inner_text()
    assert 'Экспресс-дневник: записей 3' in t and 'медиана 60 с (30 с–90 с)' in t, t
    await page.click('#dpMetClear'); await page.wait_for_timeout(100)
    assert await page.locator('#dpMet').count() == 0 and await runs(page) == []
    assert not errs, errs


async def test_express_saved_run_counted(browser, base):
    page, errs, _ = await open_app(browser, base, [kid('k1', 'Кювез 5 Сидоров', bd='2026-11-21', ga='25', bw='780')], tools=False)
    await page.evaluate("()=>localStorage.setItem('neo.ex.day','0')")
    await page.click('#exTExp'); await page.fill('#exText', 'Сидоров, сатурация 92, ЧСС 156')
    await page.click('[data-kid="k1"]'); await page.click('#exNext'); await page.wait_for_timeout(400)
    await page.fill('#exExam', '15:40'); await page.click('#exBuild'); await page.wait_for_selector('#exSave')
    await page.click('#exSave'); await page.wait_for_selector('.vundo.ex'); await page.wait_for_timeout(100)
    r = await runs(page)
    assert len(r) == 1 and r[0]['k'] == 'express' and r[0]['taps'] >= 4, r
    assert not errs, errs


# --- замер только по успешному сохранению (ревью #26) ---

async def open_log(page, kid_id='m1'):
    await page.wait_for_selector('#slWorse'); await page.click('#slOpen'); await page.wait_for_selector('#slText')
    await page.click('.sl-kids [data-kid="%s"]' % kid_id); await page.fill('#slTime', '15:20')


async def test_invalid_save_then_close_not_counted(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await open_log(page)
    await page.click('#slSave'); await page.wait_for_timeout(150)                    # пустой текст — ошибка
    assert 'Напишите' in await page.locator('#slErr').inner_text()
    await page.evaluate("()=>document.getElementById('slsh').remove()"); await page.wait_for_timeout(100)
    assert await runs(page) == []
    assert not errs, errs


async def test_storage_failure_not_counted_retry_counted(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await open_log(page); await page.fill('#slText', 'Назначил тест')
    await page.evaluate("()=>{ window.__saveOrig = window.__neo.save; window.__neo.save = function(){ window.__neoSaveFails = (window.__neoSaveFails || 0) + 1; return false; }; }")
    await page.click('#slSave'); await page.wait_for_timeout(200)
    assert await runs(page) == [], 'отказ памяти — не замер'
    await page.evaluate("()=>{ window.__neo.save = window.__saveOrig; }")
    await page.click('#slSave'); await page.wait_for_timeout(300)
    assert len(await runs(page)) == 1
    assert not errs, errs


async def test_save_and_more_counts_each_record_separately(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await open_log(page)
    await page.fill('#slText', 'Первая'); await page.click('#slSaveMore'); await page.wait_for_timeout(250)
    r1 = await runs(page); assert len(r1) == 1, r1
    await page.fill('#slText', 'Вторая'); await page.click('#slSaveMore'); await page.wait_for_timeout(250)
    r2 = await runs(page); assert len(r2) == 2 and r2[1]['taps'] <= 3 and r2[1]['chars'] == 6, r2   # второй замер считается заново: только «Вторая» (fill = одно событие ввода)
    await page.evaluate("()=>document.getElementById('slsh').remove()"); await page.wait_for_timeout(100)
    assert len(await runs(page)) == 2
    assert not errs, errs


async def test_paste_is_not_typing(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    await open_log(page)
    await page.evaluate("""()=>{ const t=document.getElementById('slText');
      t.dispatchEvent(new InputEvent('input', {inputType:'insertFromPaste', data:'вставлено', bubbles:true}));
      t.dispatchEvent(new InputEvent('input', {inputType:'insertFromDrop', data:'перетащено', bubbles:true}));
      t.dispatchEvent(new InputEvent('input', {inputType:'insertText', data:'аб', bubbles:true})); }""")
    await page.evaluate("()=>{ document.getElementById('slText').value = 'Текст'; }")   # без события ввода
    await page.click('#slSave'); await page.wait_for_timeout(300)
    r = await runs(page); assert len(r) == 1 and r[0]['chars'] == 2, r
    assert not errs, errs
