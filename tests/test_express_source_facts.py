"""Браузерные регрессии экспресс-дневника: факт не подменяется планом. Только синтетика."""
import re

import pytest

from harness import kid, open_app

pytestmark = pytest.mark.asyncio
PATIENT = 'pt-syn-a'
KIDS = [kid(PATIENT, 'Синтетик А'), kid('pt-syn-b', 'Синтетик Б')]
DATE = '2026-11-29'
SLOT = '21:00–24:00'
PLAN = 'План с 21:05: кормление грудным молоком по 15 мл каждые 3 часа через зонд.'
GIVEN = 'Фактически в 21:00 введено грудное молоко 12 мл через зонд.'
TUBE = 'В 23:55 переустановлен желудочный зонд, положение проверено аспиратом.'
BASE = 'Состояние тяжёлое. ЧСС 152, сатурация 95. В 22:10 CPAP, PEEP 6, FiO2 25.'


async def run_interval(browser, base, *phrases):
    page, errors, _ = await open_app(
        browser, base, KIDS, now=(2026, 11, 30, 0, 40), hash='#kid-' + PATIENT,
    )
    try:
        await page.evaluate("""() => {
            localStorage.setItem('neo.exp.memory', '1');
            localStorage.setItem('neo.ex.day', '0');
            Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
                writeText(text) { window.__sourceFactsCopied = text; return Promise.resolve(); }
            }});
        }""")
        await page.click('#exKidBtn')
        assert await page.input_value('#exDate') == DATE
        await page.click(f'[data-slot="{SLOT}"]')
        await page.fill('#exText', ' '.join((BASE, *phrases)))
        await page.click('#exNext')
        await page.fill('#exExam', '21:20')
        await page.click('#exBuild')
        preview = await page.input_value('#exOut')
        await page.click('#exCopy')
        copied = await page.evaluate('() => window.__sourceFactsCopied')
        await page.click('#exSave')
        await page.wait_for_selector('.vundo.ex')
        read = """([pid, day, slot]) => ({
            saved: window.__neo.kids().find(k => k.id === pid).days[day].slotNote[slot],
            feeding: JSON.parse(localStorage.getItem('neo.cm.v1') || '{"events":[]}').events
                         .filter(e => e.type === 'feeding_plan' || e.type === 'feeding_given'),
        })"""
        result = await page.evaluate(read, [PATIENT, DATE, SLOT])
        assert copied == preview
        assert result['saved'].strip() == copied.split('\n', 1)[1].strip()
        assert not errors, errors
        return copied, result['feeding']
    finally:
        await page.context.close()


def check_plan(text):
    assert re.search(r'план[^.\n]*\b15(?:[,.]0)?\s*мл', text, re.I), text
    assert not re.search(r'получает[^.\n]*\b15(?:[,.]0)?\s*мл', text, re.I), text


@pytest.mark.parametrize('ordering', [(PLAN, GIVEN), (GIVEN, PLAN)], ids=['plan-first', 'given-first'])
async def test_express_saved_and_copied_separates_plan_from_fact(browser, base, ordering):
    text, journal = await run_interval(browser, base, *ordering, TUBE)
    check_plan(text)
    assert GIVEN.casefold() in text.casefold(), text
    assert [e['type'] for e in journal] == ['feeding_plan']
    assert journal[0]['data']['volume'] == {'value': 15, 'unit': 'мл'}


async def test_express_saved_and_copied_retains_tube_procedure(browser, base):
    text, _ = await run_interval(browser, base, PLAN, GIVEN, TUBE)
    assert text.casefold().count(TUBE.casefold()) == 1, text


async def test_express_plan_only_is_not_rendered_as_given(browser, base):
    text, journal = await run_interval(browser, base, PLAN)
    check_plan(text)
    assert not re.search(r'(?:фактически|введено|получает)[^.\n]*\b15(?:[,.]0)?\s*мл', text, re.I), text
    assert [e['type'] for e in journal] == ['feeding_plan']


async def test_express_given_only_does_not_create_a_plan(browser, base):
    text, journal = await run_interval(browser, base, GIVEN)
    assert GIVEN.casefold() in text.casefold(), text
    assert journal == [], journal
