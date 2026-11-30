"""Экспресс-дневник за сутки: будущие интервалы — только черновики, план отдельно от факта, смена 08:30–08:30.
Синтетические данные."""
import datetime, json, pytest
from harness import open_app, kid, TZ

pytestmark = pytest.mark.asyncio
K = [kid('r1', 'Ахметов', bd='2026-11-26', ga='28', bw='1100', days={'2026-11-27': {'slotNote': {'15:00–18:00': 'В 15:20 назначено: кофеин.'}}})]
TXT = ("Ахметов, вторые сутки, масса 1080, CPAP PEEP 6 FiO2 30, сатурация 93, ЧСС 158, ЧД 52, температура 36,8, АД 52/30/38. Состояние тяжелое. "
       "Кормление СГМ по 4 мл через зонд каждые 3 часа с наращиванием по 1 мл до 10 мл, усваивает. Инфузия 90 мл в сутки. Живот мягкий, не вздут. "
       "Диурез адекватный, стул был. Неврологический статус: угнетён, мышечная гипотония.")
SLOTS = ['12:00–15:00', '15:00–18:00', '18:00–21:00', '21:00–24:00', '00:00–03:00', '03:00–06:00', '06:00–08:30']


async def day(page, vs=None, exam='09:00'):
    await page.click('#exTExp'); await page.wait_for_timeout(200)
    await page.fill('#exText', TXT); await page.click('[data-kid="r1"]'); await page.click('#exNext'); await page.wait_for_timeout(300)
    if exam: await page.fill('#exExam', exam)  # утренний осмотр — те же ворота, что у остальных интервалов (ревью #10)
    await page.click('[data-dyn="stab"]')
    for k, v in (vs or {}).items(): await page.fill(f'[data-vs="{k}"]', v)
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    await page.click('#exSave'); await page.wait_for_timeout(400)
    return json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days)"))


async def test_future_intervals_are_drafts_not_diary(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    d = (await day(page))['2026-11-27']
    assert 'тяжёлое' in d['note'] and 'План лечения' in d['note']
    assert 'Осмотр в 09:00' in d['note'] and d['exams'] == {'08:30–12:00': d['exams']['08:30–12:00']} and d['exams']['08:30–12:00']['hm'] == '09:00'
    assert d['slotNote'] == {'15:00–18:00': 'В 15:20 назначено: кофеин.'}, 'будущие интервалы не попадают в дневник'
    assert sorted(d['drafts']) == sorted(SLOTS)
    for sl, x in d['drafts'].items():
        t = x['text']
        for bad in ['усваивает', 'прежний', 'без отрицательной динамики', 'Получает энтеральное']:
            assert bad not in t, (sl, bad, t)
        assert 'Состояние ребёнка: ___' in t and 'Неврологический статус: ___' in t
    hydro = d['drafts']['06:00–08:30']['text']
    assert 'энтерально по плану' in hydro and '___ мл (событий нет)' in hydro
    assert not errs


async def test_future_draft_cannot_be_confirmed(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await day(page)
    ok = await page.evaluate("window.__neoExpress.confirmDraft('r1','2026-11-27','18:00–21:00','текст')")
    assert ok is False
    assert '18:00–21:00' not in (await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'].slotNote||{})"))


async def test_due_draft_needs_explicit_exam_time(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await day(page)
    assert await page.locator('#exDraftBtn').count() == 0, 'до начала интервала подтверждать нечего'
    await page.clock.set_system_time(datetime.datetime(2026, 11, 27, 13, 5, tzinfo=TZ))
    await page.evaluate("window.__neoExpress.openDrafts('r1')"); await page.wait_for_timeout(300)
    await page.click('[data-dsame]:not([disabled])'); await page.wait_for_timeout(300)
    # «как утром» — не одним кликом: форма, текст виден и правится, нужно время осмотра
    await page.click('[data-dsave]'); await page.wait_for_timeout(200)
    assert 'время вашего осмотра' in await page.locator('#exDErr').inner_text()
    for bad in ['13:30', '11:00']:  # будущая часть интервала / до интервала
        await page.fill('[data-dexam]', bad); await page.click('[data-dsave]'); await page.wait_for_timeout(200)
        assert 'время вашего осмотра' in await page.locator('#exDErr').inner_text(), bad
    d = json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'])"))
    assert '12:00–15:00' not in d['slotNote'] and len(d['drafts']) == 7
    await page.fill('[data-dexam]', '12:40'); await page.click('[data-dsave]'); await page.wait_for_timeout(300)
    d = json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'])"))
    t = d['slotNote']['12:00–15:00']
    assert 'Осмотр в 12:40' in t and 'без отрицательной динамики' in t and 'За время наблюдения' not in t
    assert '12:00–15:00' not in d['drafts'] and len(d['drafts']) == 6
    assert not errs


async def test_hr_only_does_not_confirm_exam(browser, base):
    """Замечание ChatGPT #10 (1): одно измерение не утверждает дыхание, неврологический статус и динамику."""
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    d = (await day(page, {'12:00–15:00|hr': '150'}))['2026-11-27']
    assert '12:00–15:00' not in d['slotNote'], 'без времени осмотра интервал — только черновик'
    t = d['drafts']['12:00–15:00']['text']
    assert 'ЧСС – 150' in t
    for bad in ['прежний', 'без отрицательной динамики', 'Продолжается респираторная', 'усваивает', 'Получает', 'При осмотре']:
        assert bad not in t, (bad, t)
    assert 'Неврологический статус: ___' in t and 'Состояние ребёнка: ___' in t


async def test_exam_time_without_same_keeps_claims_blank_then_with_same(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    d = (await day(page, {'12:00–15:00|hr': '150', '12:00–15:00|spo2': '94', '12:00–15:00|exam': '13:10'}))['2026-11-27']
    t = d['slotNote']['12:00–15:00']
    assert 'Осмотр в 13:10' in t and 'ЧСС – 150' in t and 'введено ___' in t
    assert 'прежний' not in t and 'усваивает' not in t and 'Состояние ребёнка: ___' in t
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    await page.click('#exTExp'); await page.fill('#exText', TXT); await page.click('[data-kid="r1"]'); await page.click('#exNext'); await page.wait_for_timeout(300)
    await page.click('[data-dyn="stab"]'); await page.fill('[data-vs="12:00–15:00|exam"]', '13:10'); await page.check('[data-vs="12:00–15:00|same"]')
    await page.click('#exBuild'); await page.wait_for_timeout(300); await page.click('#exSave'); await page.wait_for_timeout(400)
    d = json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'])"))
    t = d['slotNote']['12:00–15:00']
    assert 'При осмотре' in t and 'Осмотр в 13:10' in t and 'без отрицательной динамики' in t and 'за время наблюдения' not in t.lower()
    assert '15:00–18:00' in d['drafts'] and d['drafts']['15:00–18:00'].get('same'), 'текущий интервал без осмотра — черновик'


async def test_copy_excludes_drafts(browser, base):
    """Замечание ChatGPT #10 (2): обычное копирование не выносит черновики в МИС."""
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await page.evaluate("window.__cp=[]; Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>{window.__cp.push(t);return Promise.resolve();}},configurable:true})")
    await page.click('#exTExp'); await page.fill('#exText', TXT); await page.click('[data-kid="r1"]'); await page.click('#exNext'); await page.wait_for_timeout(300)
    await page.fill('#exExam', '09:00')
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    await page.click('#exCopy'); await page.wait_for_timeout(200)
    txt = (await page.evaluate("window.__cp"))[-1]
    assert '12:00–15:00' not in txt and 'Состояние ребёнка: ___' not in txt, 'черновиков в обычной копии нет'
    await page.click('#exCopyDr'); await page.wait_for_timeout(200)
    dr = (await page.evaluate("window.__cp"))[-1]
    assert dr.count('[ЧЕРНОВИК') == 7


LIMIT_JS = """(n)=>{const o=Storage.prototype.setItem; window.__realSet=o; window.__okLeft=n;
  Storage.prototype.setItem=function(k,v){ if(k==='neo.kids'){ if(window.__okLeft-- <= 0){const e=new Error('quota'); e.name='QuotaExceededError'; throw e;} } return o.call(this,k,v); };}"""
RESTORE = "(()=>{Storage.prototype.setItem = window.__realSet;})()"

async def test_confirm_draft_quota_rollback_and_retry(browser, base):
    """Замечание ChatGPT #10 (3): при сбое записи дневник и черновик не меняются, правка текста остаётся, повтор без дублей."""
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await day(page)
    await page.clock.set_system_time(datetime.datetime(2026, 11, 27, 13, 5, tzinfo=TZ))
    await page.evaluate("window.__neoExpress.openDrafts('r1')"); await page.wait_for_timeout(300)
    await page.click('[data-dsame]:not([disabled])'); await page.wait_for_timeout(300)
    await page.fill('[data-dtext]', 'Правка врача: состояние стабильное.'); await page.fill('[data-dexam]', '12:40')
    await page.evaluate(LIMIT_JS, 0)
    await page.click('[data-dsave]'); await page.wait_for_timeout(300)
    assert 'Не сохранено' in await page.locator('#exDErr').inner_text()
    assert await page.locator('[data-dtext]').input_value() == 'Правка врача: состояние стабильное.'
    d = json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'])"))
    assert '12:00–15:00' not in d['slotNote'] and '12:00–15:00' in d['drafts'], 'откат в памяти'
    await page.evaluate(RESTORE)
    await page.click('[data-dsave]'); await page.wait_for_timeout(300)
    await page.reload(); await page.wait_for_timeout(600)
    d = json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'])"))
    assert d['slotNote']['12:00–15:00'].count('Правка врача') == 1 and '12:00–15:00' not in d['drafts']

async def test_delete_draft_quota_rollback(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await day(page)
    await page.evaluate("window.__neoExpress.openDrafts('r1')"); await page.wait_for_timeout(300)
    await page.evaluate(LIMIT_JS, 0)
    await page.click('[data-ddel]'); await page.wait_for_timeout(300)
    assert 'Не сохранено' in await page.locator('#exDErr').inner_text()
    assert len(json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'].drafts)"))) == 7, 'черновик не потерян'
    await page.evaluate(RESTORE)
    await page.click('[data-ddel]'); await page.wait_for_timeout(300)
    assert len(json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'].drafts)"))) == 6


async def test_exsave_quota_rollback_and_retry(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    await page.click('#exTExp'); await page.fill('#exText', TXT); await page.click('[data-kid="r1"]'); await page.click('#exNext'); await page.wait_for_timeout(300)
    await page.fill('[data-vs="12:00–15:00|exam"]', '13:10'); await page.fill('#exExam', '09:00')
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    before = await page.evaluate("JSON.stringify(window.__neo.kids()[0].days)")
    await page.evaluate(LIMIT_JS, 0)
    await page.click('#exSave'); await page.wait_for_timeout(300)
    assert 'Не сохранено' in await page.locator('#exSave').inner_text()
    assert await page.evaluate("JSON.stringify(window.__neo.kids()[0].days)") == before, 'дневник в памяти не изменился'
    await page.evaluate(RESTORE)
    await page.click('#exSave'); await page.wait_for_timeout(400)
    await page.reload(); await page.wait_for_timeout(600)
    d = json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-27'])"))
    assert d['slotNote']['12:00–15:00'].count('Осмотр в 13:10') == 1 and d['note'].count('План лечения') == 1


async def test_night_belongs_to_previous_shift(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 28, 2, 0))
    await page.evaluate("window.__neoExpress.open({kid:'r1'})"); await page.wait_for_timeout(200)
    assert await page.evaluate("window.__neoExpress.state().date") == '2026-11-27'


# ---- ревью #10 (1455e52): единые ворота для всех интервалов и обоих режимов, осмотр в тексте и структурно, границы интервала ----
async def to_review(page, kid_id='r1', date=None, single=None, text=TXT):
    await page.click('#exTExp'); await page.wait_for_timeout(200)
    if date:
        await page.fill('#exDate', date); await page.dispatch_event('#exDate', 'change'); await page.wait_for_timeout(200)
    if single:
        await page.click('[data-day="0"]'); await page.wait_for_timeout(150)
        await page.click(f'[data-slot="{single}"]')
    else:
        await page.click('[data-day="1"]'); await page.wait_for_timeout(150)
    await page.fill('#exText', text); await page.click(f'[data-kid="{kid_id}"]'); await page.click('#exNext'); await page.wait_for_timeout(300)


async def days(page):
    return json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days)"))


async def test_morning_without_exam_is_draft_day_mode(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await to_review(page)
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    assert await page.locator('textarea[data-out="08:30–12:00"]').count() == 1
    assert 'черновик' in await page.locator('.ex-slh').first.inner_text()
    await page.click('#exSave'); await page.wait_for_timeout(400)
    d = (await days(page))['2026-11-27']
    assert 'note' not in d and 'exams' not in d, 'утро без времени осмотра — не в дневнике'
    assert '08:30–12:00' in d['drafts'] and len(d['drafts']) == 8
    assert 'Осмотр в' not in d['drafts']['08:30–12:00']['text']
    assert not errs


async def test_future_morning_day_and_single(browser, base):
    """Будущее утро: даже с временем «осмотра» — только черновик, в обоих режимах; обычной копии нет."""
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await to_review(page, date='2026-11-28')
    await page.fill('#exExam', '09:00')
    await page.click('#exBuild'); await page.wait_for_timeout(300); await page.click('#exSave'); await page.wait_for_timeout(400)
    d = (await days(page))['2026-11-28']
    assert 'note' not in d and 'slotNote' not in d and len(d['drafts']) == 8
    page, errs2, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await page.evaluate("window.__cp=[]; Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>{window.__cp.push(t);return Promise.resolve();}},configurable:true})")
    await to_review(page, date='2026-11-28', single='08:30–12:00')
    await page.fill('#exExam', '09:00')
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    assert await page.locator('#exCopy').count() == 0, 'обычной копии черновика нет'
    assert 'черновик' in (await page.locator('#exSave').inner_text()).lower()
    await page.click('#exCopyDr'); await page.wait_for_timeout(200)
    assert (await page.evaluate("window.__cp"))[-1].startswith('[ЧЕРНОВИК')
    await page.click('#exSave'); await page.wait_for_timeout(400)
    d = (await days(page))['2026-11-28']
    assert 'note' not in d and list(d['drafts']) == ['08:30–12:00']
    assert not errs and not errs2


async def test_single_mode_requires_exam_then_writes_it(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    await to_review(page, single='12:00–15:00')
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    assert await page.locator('#exCopy').count() == 0
    await page.click('#exSave'); await page.wait_for_timeout(400)
    d = (await days(page))['2026-11-27']
    assert d['slotNote'] == {'15:00–18:00': 'В 15:20 назначено: кофеин.'} and list(d['drafts']) == ['12:00–15:00'], 'без осмотра — черновик'
    # с осмотром: время видно в тексте и хранится структурно
    page, errs2, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    await to_review(page, single='12:00–15:00')
    await page.fill('#exExam', '13:10'); await page.click('#exBuild'); await page.wait_for_timeout(300)
    assert 'Осмотр в 13:10' in await page.locator('#exOut').input_value()
    await page.click('#exSave'); await page.wait_for_timeout(400)
    d = (await days(page))['2026-11-27']
    assert 'Осмотр в 13:10' in d['slotNote']['12:00–15:00'] and d['exams']['12:00–15:00']['hm'] == '13:10'
    assert not errs and not errs2


async def test_single_mode_exam_outside_interval_is_draft(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    await to_review(page, single='12:00–15:00')
    await page.fill('#exExam', '15:10'); await page.click('#exBuild'); await page.wait_for_timeout(300)
    assert await page.locator('#exCopy').count() == 0
    await page.click('#exSave'); await page.wait_for_timeout(400)
    d = (await days(page))['2026-11-27']
    assert '12:00–15:00' not in d['slotNote'] and '12:00–15:00' in d['drafts']
    assert not errs


async def test_single_mode_one_paragraph_manual_edit_keeps_exam_time(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await to_review(page, single='08:30–12:00')
    await page.fill('#exExam', '09:10'); await page.click('#exBuild'); await page.wait_for_timeout(300)
    await page.fill('#exOut', '27.11.2026 08:30–12:00\nСостояние стабильное, без отрицательной динамики.')
    await page.click('#exSave'); await page.wait_for_timeout(400)
    d = (await days(page))['2026-11-27']
    assert d['note'] == 'Осмотр в 09:10. Состояние стабильное, без отрицательной динамики.', d['note']
    assert d['exams']['08:30–12:00']['hm'] == '09:10'
    assert not errs


async def test_with_exam_any_format(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 13, 5))
    w = lambda t, h: page.evaluate("([t,h])=>window.__neoExpress.withExam(t,h)", [t, h])
    assert await w('Правка врача: состояние стабильное.', '12:40') == 'Осмотр в 12:40. Правка врача: состояние стабильное.'
    assert await w('ЧД – 50\n\nСостояние стабильное.', '12:40') == 'ЧД – 50\n\nОсмотр в 12:40. Состояние стабильное.'
    assert await w('Осмотр в 12:40. Текст.', '12:40') == 'Осмотр в 12:40. Текст.', 'без повтора'


async def test_confirm_one_paragraph_draft_has_exam(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await day(page)
    await page.clock.set_system_time(datetime.datetime(2026, 11, 27, 13, 5, tzinfo=TZ))
    ok = await page.evaluate("window.__neoExpress.confirmDraft('r1','2026-11-27','12:00–15:00','Правка врача: состояние стабильное.','12:40')")
    assert ok is True
    d = (await days(page))['2026-11-27']
    assert d['slotNote']['12:00–15:00'] == 'Осмотр в 12:40. Правка врача: состояние стабильное.'
    assert d['exams']['12:00–15:00']['hm'] == '12:40'
    assert not errs


# (дата смены, интервал, время осмотра) → ожидание; часы — 28.11 09:00, т. е. смена 27.11 целиком в прошлом
BOUNDS = [
    ('08:30–12:00', '08:30', True), ('08:30–12:00', '11:45', True), ('08:30–12:00', '08:29', False), ('08:30–12:00', '12:00', False),
    ('12:00–15:00', '12:00', True), ('12:00–15:00', '14:59', True), ('12:00–15:00', '15:00', False), ('12:00–15:00', '12:99', False),
    ('12:00–15:00', '1:05', False), ('12:00–15:00', '', False), ('12:00–15:00', '24:00', False), ('12:00–15:00', 'aa:bb', False),
    ('21:00–24:00', '23:59', True), ('21:00–24:00', '00:00', False), ('00:00–03:00', '00:00', True), ('00:00–03:00', '03:00', False),
    ('06:00–08:30', '06:00', True), ('06:00–08:30', '08:29', True), ('06:00–08:30', '08:30', False), ('06:00–08:30', '05:59', False),
]


@pytest.mark.parametrize('slot,hm,exp', BOUNDS)
async def test_exam_bounds(browser, base, slot, hm, exp):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 28, 9, 0))
    assert await page.evaluate("([s,h])=>window.__neoExpress.examOk('2026-11-27',s,h)", [slot, hm]) is exp


async def test_exam_not_in_future_and_bad_slot(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 13, 0))
    ok = lambda s, h, d='2026-11-27': page.evaluate("([d,s,h])=>window.__neoExpress.examOk(d,s,h)", [d, s, h])
    assert await ok('12:00–15:00', '12:59') is True and await ok('12:00–15:00', '13:30') is False
    assert await ok('15:00–18:00', '15:10') is False, 'интервал ещё не наступил'
    assert await ok('12:00-15:99', '12:30') is False and await ok('мусор', '12:30') is False
    assert await ok('08:30–12:00', '09:00', '2026-11-28') is False, 'будущее утро'
    g = await page.evaluate("window.__neoExpress.gate('2026-11-28','08:30–12:00','09:00')")
    assert g == {'ok': False, 'why': 'future'}


async def test_support_change_and_missed_feeding_not_carried_from_morning(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    await to_review(page)
    await page.fill('#exExam', '09:00'); await page.click('[data-dyn="stab"]')
    await page.fill('[data-vs="12:00–15:00|exam"]', '13:10'); await page.check('[data-vs="12:00–15:00|same"]')
    await page.fill('[data-vs="12:00–15:00|note"]', 'переведён на ИВЛ, кормление пропущено')
    await page.click('#exBuild'); await page.wait_for_timeout(300); await page.click('#exSave'); await page.wait_for_timeout(400)
    t = (await days(page))['2026-11-27']['slotNote']['12:00–15:00']
    assert 'Респираторная поддержка в интервале: ИВЛ (утром — CPAP)' in t, t
    assert 'Продолжается респираторная поддержка: CPAP' not in t and 'ЧД – ИВЛ' in t
    assert 'Энтеральное кормление в интервале не проведено' in t and 'Получает' not in t and 'усвоение' not in t
    assert not errs


async def test_same_writes_plan_not_fact(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    await page.evaluate("window.__neoExpress.open({kid:'r1'})"); await page.wait_for_timeout(200)
    await page.click('[data-day="1"]'); await page.wait_for_timeout(150)
    await page.fill('#exText', TXT); await page.click('#exNext'); await page.wait_for_timeout(300)
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    parts = await page.evaluate("window.__neoExpress.buildDay()")
    for x in parts[1:]:
        for t in [x['text'], x.get('same') or '']:
            assert 'Получает энтеральное' not in t, t
            if 'Энтеральное кормление' in t:
                assert 'по плану' in t and 'введено ___' in t, t
        assert 'ЧД – ИВЛ' not in x['text']
    assert not errs


async def test_stale_ventilation_not_in_draft_vitals(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 16, 30))
    await page.evaluate("window.__neoExpress.open({kid:'r1'})"); await page.wait_for_timeout(200)
    await page.click('[data-day="1"]'); await page.wait_for_timeout(150)
    await page.fill('#exText', TXT.replace('CPAP PEEP 6', 'ИВЛ PIP 18 PEEP 5')); await page.click('#exNext'); await page.wait_for_timeout(300)
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    parts = await page.evaluate("window.__neoExpress.buildDay()")
    for x in parts[1:]:
        assert x['draft'] and 'ЧД – ИВЛ' not in x['text'] and 'ЧД – ___' in x['text'], x['text'][:80]
        assert 'ЧД – ИВЛ' in x['same'], 'при подтверждении «как утром» — утренняя ИВЛ'
    assert not errs


async def test_events_and_plan_without_exam_marked(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    await to_review(page, single='08:30–12:00', text=TXT + ' Назначен кофеин 20 мг/кг.')
    await page.click('#exBuild'); await page.wait_for_timeout(300)
    await page.click('#exSaveEv'); await page.wait_for_timeout(400)
    n = (await days(page))['2026-11-27']['note']
    assert n.startswith('Без осмотра — события и план:') and 'кофеин' in n and 'План лечения' in n
    assert 'Осмотр в' not in n and 'При осмотре' not in n and 'тяжёлое' not in n
    assert not errs
