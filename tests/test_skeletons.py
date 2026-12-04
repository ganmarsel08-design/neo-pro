"""Каркасы этапов 6 и 7: режим карточки и реестр знаний. Клинического содержания нет: ничего не утверждено и не активно."""
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
KIDS = [kid('r1', 'Кювез 3 Рябов')]


async def test_registry_all_candidates_nothing_blocks(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    s = await page.evaluate("()=>window.__neoRegistry.summary()")
    assert s == {'version': 'rules-0.3', 'total': 18, 'candidate': 18, 'approved': 0}, s
    r = await page.evaluate("()=>{ const R=window.__neoRegistry; return {rds:R.status('RDS-002'), x:R.status('нет-такого'), ap:R.approval('RDS-002'), bl:R.blocking('RDS-002'), st:R.stamp(), v:R.version()}; }")
    assert r['rds'] == 'candidate' and r['x'] == 'unknown' and r['ap'] is None and r['bl'] is False, r
    assert r['st'] == {'rv': 'rules-0.3'} and r['v']['status'].startswith('кандидат'), r
    assert not errs, errs


async def test_modes_default_expert_express_note_and_no_cards(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS)
    assert await page.evaluate("()=>window.__neoModes.get()") == 'expert'
    await page.wait_for_selector('#mdBar')
    assert await page.locator('#mdNote').count() == 0
    await page.click('[data-md="express"]'); await page.wait_for_selector('#mdNote')
    t = await page.locator('#mdNote').inner_text()
    assert 'не утверждено врачом' in t and 'готовых карточек нет' in t, t
    assert await page.evaluate("()=>window.__neoModes.cards().length") == 0
    await page.reload(); await page.wait_for_selector('#mdNote')                       # режим помнится на телефоне
    await page.click('[data-md="expert"]'); await page.wait_for_timeout(150)
    assert await page.locator('#mdNote').count() == 0
    assert await page.evaluate("()=>{ localStorage.setItem('neo.mode','мусор'); return window.__neoModes.get(); }") == 'expert'
    assert not errs, errs
