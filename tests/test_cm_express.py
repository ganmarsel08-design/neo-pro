"""Экспресс-дневник → подтверждённые события клинической памяти (эксперимент под флагом). Синтетические данные."""
import json
import pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
KIDS = [kid('k1', 'Кювез 5 Сидоров', bd='2026-11-21', ga='25', bw='780')]
TXT = 'Сидоров, пятые сутки, CPAP PEEP 6 FiO2 25, сатурация 92, ЧСС 156. Живот мягкий, кормление по 4 мл каждые 3 часа через зонд.'


async def save_interval(page, flag=True, slot=None, exam='auto'):
    await page.evaluate("f=>{ if(f) localStorage.setItem('neo.exp.memory','1'); else localStorage.removeItem('neo.exp.memory'); localStorage.setItem('neo.ex.day','0'); }", flag)
    await page.click('#exTExp'); await page.fill('#exText', TXT); await page.click('[data-kid="k1"]')
    if slot: await page.click('[data-slot="%s"]' % slot)
    await page.click('#exNext'); await page.wait_for_timeout(400)
    if exam == 'auto': exam = '10:00' if slot == '08:30–12:00' else '15:40'
    if exam: await page.fill('#exExam', exam)  # #10: без времени осмотра — только черновик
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
    # время события — время осмотра врача (15:40), время записи — момент нажатия «Записать»
    assert v['event_time'] == '2026-11-26T15:40:00+05:00' and v['recorded_at'].startswith('2026-11-26T16:0') and v['recorded_at'].endswith('+05:00')
    assert not errs, errs


async def test_draft_without_exam_writes_nothing(browser, base):
    # Черновик без времени осмотра (#10) — не подтверждённое наблюдение, в клиническую память не пишется.
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, exam=None)
    assert await events(page) == []
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.pending')") in (None, '[]', '{}')
    assert not errs, errs


async def test_flag_off_writes_nothing(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, flag=False)
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.v1')") is None
    assert not errs, errs


async def test_past_interval_events_at_exam_time(browser, base):
    # прошлый интервал со временем осмотра: время наблюдения известно (осмотр 10:00) — события с этим временем
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, slot='08:30–12:00')
    ev = await events(page)
    assert len(ev) == 3 and all(e['event_time'] == '2026-11-26T10:00:00+05:00' for e in ev), ev
    assert all(e['recorded_at'].startswith('2026-11-26T16:0') for e in ev), ev
    assert not errs, errs


async def confirm_draft(page, text=None, exam='15:40'):
    await page.evaluate("window.__neoExpress.openDrafts('k1')"); await page.wait_for_timeout(300)
    await page.click('[data-dedit]:not([disabled])'); await page.wait_for_timeout(200)
    if text is not None: await page.fill('[data-dtext]', text)
    await page.fill('[data-dexam]', exam); await page.click('[data-dsave]'); await page.wait_for_selector('.vundo.ex')
    return await page.locator('.vundo.ex').inner_text()


async def test_confirmed_draft_writes_events_at_exam_time(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, exam=None)
    assert await events(page) == []
    dr = json.loads(await page.evaluate("JSON.stringify(window.__neo.kids()[0].days['2026-11-26'].drafts['15:00–18:00'])"))
    assert 'raw' not in dr['f'] and 'kid' not in dr['f'], 'в черновике только переносимые значения, без текста диктовки и данных пациента'
    msg = await confirm_draft(page)
    assert '✓ клиническая память' in msg, msg
    ev = await events(page)
    assert sorted(e['type'] for e in ev) == ['feeding_plan', 'support_change', 'vitals'], ev
    assert all(e['event_time'] == '2026-11-26T15:40:00+05:00' and e['status'] == 'confirmed' and e['source'] == 'dictation' for e in ev), ev
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.pending')") in (None, '[]', '{}')
    note = await page.evaluate("window.__neo.kids()[0].days['2026-11-26'].slotNote['15:00–18:00']")
    assert 'Осмотр в 15:40' in note
    assert not errs, errs


async def test_edited_draft_writes_no_events(browser, base):
    # врач исправил текст при подтверждении — значения сеанса могут не совпадать с записью: в память не переносятся
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, exam=None)
    msg = await confirm_draft(page, text='Состояние тяжёлое. ЧСС 170 в мин.')
    assert 'значения не перенесены' in msg, msg
    assert await events(page) == []
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.pending')") in (None, '[]', '{}')
    assert not errs, errs


async def test_confirmed_draft_flag_off_writes_nothing(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, flag=False, exam=None)
    msg = await confirm_draft(page)
    assert 'клиническая память' not in msg, msg
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.v1')") is None
    assert not errs, errs


async def test_confirmed_draft_journal_failure_is_shown_and_retried(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page, exam=None)
    await page.evaluate("()=>{ const s=__neoMemory.store, o=s.recordExpress; window.__cmFail=1; s.recordExpress=function(x){ if(window.__cmFail){ window.__cmFail=0; return {ok:false,error:'quota'}; } return o.call(s,x); }; }")
    msg = await confirm_draft(page)
    assert 'НЕ записано' in msg, msg
    assert await events(page) == []
    assert len(json.loads(await page.evaluate("()=>localStorage.getItem('neo.cm.pending')"))) == 1, 'операция ждёт повтора'
    await page.click('.vundo.ex button'); await page.wait_for_timeout(200)
    assert '✓ клиническая память' in await page.locator('.vundo.ex').inner_text()
    assert len(await events(page)) == 3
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


# ---------- ревью #20 (P0): отказ журнала или отмены не скрывается; повтор без дублей; восстановление после перезагрузки ----------
DAY, SLOT = '2026-11-26', '15:00–18:00'
STORED_NOTE = "()=>{const k=JSON.parse(localStorage.getItem('neo.kids')||'[]').find(x=>x.id==='k1'); return ((k&&k.days&&k.days['%s'])||{}).slotNote ? k.days['%s'].slotNote['%s']||null : null}" % (DAY, DAY, SLOT)
LIVE = "()=>{const j=localStorage.getItem('neo.cm.v1'); return j ? __neoMemory.effective(JSON.parse(j),'k1').events.length : 0}"
PEND = "()=>__neoMemory.store.pending().length"


async def open_with(browser, base, patch):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await page.evaluate("p=>{ window.__orig={rec:__neoMemory.store.recordExpress, cx:__neoMemory.store.cancelIds, save:__neo.save}; (new Function(p))(); }", patch)
    return page, errs


@pytest.mark.parametrize('patch', ["__neoMemory.store.recordExpress=()=>({ok:false,error:'storage'})", "__neoMemory.store.recordExpress=()=>{throw new Error('x')}"])
async def test_journal_failure_is_visible_and_retry_has_no_duplicates(browser, base, patch):
    page, errs = await open_with(browser, base, patch)
    await save_interval(page)
    msg = await page.inner_text('.vundo.ex')
    assert 'Дневник сохранён' in msg and 'НЕ записано' in msg, msg
    assert await page.evaluate(STORED_NOTE), 'дневник сохранён'
    assert await events(page) == [] and await page.evaluate(PEND) == 1
    await page.wait_for_timeout(7500); assert await page.locator('.vundo.ex').count() == 1, 'предупреждение не исчезает само'
    await page.evaluate("()=>{__neoMemory.store.recordExpress=__orig.rec}")
    await page.click('.vundo.ex button')
    assert '✓ клиническая память' in await page.inner_text('.vundo.ex')
    assert await page.evaluate(LIVE) == 3 and await page.evaluate(PEND) == 0
    assert await page.evaluate("()=>__neoMemory.store.retryPending().left") == 0 and len(await events(page)) == 3, 'повтор без дублей'
    assert not errs, errs


async def test_pending_recovered_after_reload(browser, base):
    page, errs = await open_with(browser, base, "__neoMemory.store.recordExpress=()=>{throw new Error('x')}")
    await save_interval(page)
    assert await page.evaluate(PEND) == 1 and await events(page) == []
    await page.reload(); await page.wait_for_timeout(1500)
    assert await page.evaluate(LIVE) == 3 and await page.evaluate(PEND) == 0 and await page.locator('#cmPend').count() == 0
    await page.reload(); await page.wait_for_timeout(1500)
    assert len(await events(page)) == 3, 'повторный запуск не дублирует'
    assert not errs, errs


async def test_pending_banner_when_retry_still_fails(browser, base):
    page, errs = await open_with(browser, base, "__neoMemory.store.recordExpress=()=>({ok:false})")
    await save_interval(page)
    await page.evaluate("()=>{ localStorage.setItem('neo.cm.v1','{\"v\":1,\"events\":[],\"docs\":[],\"ops\":{},\"conflicts\":[]}'); }")
    # имитация отказа хранилища после перезагрузки: события некорректного пациента не записываются
    await page.evaluate("()=>{ const a=__neoMemory.store.pending(); a[0].pid='Кувез 3'; localStorage.setItem('neo.cm.pending', JSON.stringify(a)); }")
    await page.reload(); await page.wait_for_timeout(1500)
    assert 'не записано' in await page.inner_text('#cmPend')
    assert not errs, errs


async def test_journal_failed_then_retry_then_undo_leaves_nothing(browser, base):
    page, errs = await open_with(browser, base, "__neoMemory.store.recordExpress=()=>({ok:false})")
    await save_interval(page)
    await page.evaluate("()=>{__neoMemory.store.recordExpress=__orig.rec}")
    # повтор записи в память, затем отмена: ни дневника, ни событий, ни незаписанных операций
    await page.click('.vundo.ex button'); await page.click('.vundo.ex button')
    assert await page.evaluate(STORED_NOTE) is None and await page.evaluate(LIVE) == 0 and await page.evaluate(PEND) == 0
    assert not errs, errs


@pytest.mark.parametrize('patch', ["__neoMemory.store.cancelIds=()=>({ok:false})", "__neoMemory.store.cancelIds=()=>{throw new Error('x')}"])
async def test_cancel_failure_changes_nothing_and_says_so(browser, base, patch):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page)
    before_events = await events(page)
    await page.evaluate("p=>{ window.__orig={cx:__neoMemory.store.cancelIds}; (new Function(p))(); }", patch)
    await page.click('.vundo.ex button')
    assert 'Отмена не выполнена' in await page.inner_text('.vundo.ex')
    assert await page.evaluate(STORED_NOTE), 'дневник не изменён'
    assert await events(page) == before_events, 'журнал не изменён'
    await page.evaluate("()=>{__neoMemory.store.cancelIds=__orig.cx}")
    await page.click('.vundo.ex button')   # «Повторить отмену»
    assert 'Отменено' in await page.inner_text('.vundo.ex')
    assert await page.evaluate(STORED_NOTE) is None and await page.evaluate(LIVE) == 0
    assert not errs, errs


async def test_diary_save_failure_on_undo_restores_journal(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, tools=False)
    await save_interval(page)
    before_events = await events(page)
    await page.evaluate("()=>{ window.__origSave=__neo.save; __neo.save=()=>{ window.__neoSaveFails=(window.__neoSaveFails||0)+1; }; }")
    await page.click('.vundo.ex button')
    assert 'дневник не сохранился' in await page.inner_text('.vundo.ex')
    assert await events(page) == before_events, 'отмена событий откатилась'
    assert await page.evaluate(STORED_NOTE) and await page.evaluate("()=>!!__neo.kids().find(x=>x.id==='k1').days['%s'].slotNote['%s']" % (DAY, SLOT)), 'дневник в памяти и в хранилище прежний'
    await page.evaluate("()=>{ __neo.save=window.__origSave; }")
    await page.click('.vundo.ex button')
    assert 'Отменено' in await page.inner_text('.vundo.ex') and await page.evaluate(LIVE) == 0 and await page.evaluate(STORED_NOTE) is None
    assert not errs, errs
