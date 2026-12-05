"""Вход (код доступа / PIN) убран по решению владельца: приложение открывается сразу; старые данные целы; блокировка экрана из настроек — опциональна.
Сборка здесь НЕ подменяется (harness больше не отключает экран активации). Синтетические данные."""
import json
import pytest
from harness import kid, TZ
import datetime

pytestmark = pytest.mark.asyncio
KIDS = [kid('n1', 'Кювез 1 Новиков')]


async def fresh(browser, base, hash='', init=''):
    ctx = await browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, timezone_id='Asia/Almaty', locale='ru-RU')
    page = await ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    await page.add_init_script("try{ if(!localStorage.getItem('neo.kids')) localStorage.setItem('neo.kids', %s); %s }catch(e){}" % (json.dumps(json.dumps(KIDS)), init))
    await page.goto(base + '/' + hash); await page.wait_for_timeout(1500)
    return page, errs


async def test_opens_without_login_and_keeps_data(browser, base):
    page, errs = await fresh(browser, base)                              # чистый телефон: ни кода, ни PIN, ни сеанса
    assert await page.locator('#pcode').count() == 0 and await page.locator('#pgo').count() == 0, 'экрана входа нет'
    assert await page.locator('#ldots').count() == 0, 'экрана PIN нет'
    await page.goto(base + '/#kids'); await page.wait_for_timeout(800)
    assert await page.locator('#pcode').count() == 0 and await page.locator('#ldots').count() == 0
    assert 'Новиков' in await page.locator('body').inner_text(), 'карточка ребёнка открыта'
    assert await page.evaluate("()=>JSON.parse(localStorage.getItem('neo.kids')).length") == 1, 'данные целы'
    assert await page.evaluate("()=>!!localStorage.getItem('neo.proCode') && !!localStorage.getItem('neo.admin')"), 'доступ выдан автоматически'
    assert not errs, errs


async def test_old_activated_phone_unchanged(browser, base):
    page, errs = await fresh(browser, base)
    code = await page.evaluate("()=>[localStorage.getItem('neo.proCode'), localStorage.getItem('neo.admin')]")
    await page.reload(); await page.wait_for_timeout(1000)
    assert await page.evaluate("()=>[localStorage.getItem('neo.proCode'), localStorage.getItem('neo.admin')]") == code, 'флаги не меняются при повторном открытии'
    assert not errs, errs


async def test_optional_screen_lock_still_works(browser, base):
    page, errs = await fresh(browser, base, hash='#kids', init="localStorage.setItem('neo.lockpin','x');")
    assert await page.locator('#ldots').count() == 1, 'если владелец сам включил блокировку экрана — она работает'
    assert await page.locator('#pcode').count() == 0
    assert not errs, errs
