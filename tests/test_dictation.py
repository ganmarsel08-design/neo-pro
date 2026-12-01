"""Диктовка по нескольким детям: ребёнок и время определяются для каждой фразы отдельно. Синтетические данные."""
import json, pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
kids = [kid('k1', 'Сидорова', bd='2026-11-22'), kid('k2', 'Петрова', bd='2026-11-21'), kid('k3', 'Бокс 3 (К.)', bd='2026-11-20'),
        kid('k4', 'Иванова 1'), kid('k5', 'Иванова 2'), kid('k6', 'Иванов', bd='2026-11-24')]
CASES = [  # текст, ожидание [(kid, hmHow, hm?)]
 ("Сидорова: в 13:50 поступила, апноэ. В 14:10 куросурф 2 флакона. Назначил адреналин 0,1 мкг/кг/мин.", [('k1','said','13:50'),('k1','said','14:10'),('k1','prev','14:10')]),
 ("Петрова в 15:00 ЭхоКГ. Куросурф 2 флакона.", [('k2','said','15:00'),('','now','16:00')]),
 ("Сидорова в 13:50 апноэ. Петрова КОС pH 7,2.", [('k1','said','13:50'),('k2','now','16:00')]),
 ("Ивановой назначен ампициллин.", [('','now',None)]),
 ("Иванова 2: КОС pH 7,2. Иванова первая — глюкоза 2,1.", [('k5','now',None),('k4','now',None)]),
 ("КОС как у Сидоровой.", [('','now',None)]),
 ("Сидоровой и Петровой ОАК в 12:00.", [('','said','12:00')]),
 ("Третий бокс: снизил PIP до 13 в 02:15. Сидорова: в 10:00 ЭхоКГ.", [('k3','said','02:15'),('k1','said','10:00')]),
 ("Сидорова: апноэ.\n\nКуросурф 2 флакона.", [('k1','now',None),('','now',None)]),
 ("Иванов в 11:00 НСГ. Иванова 1: ОАК.", [('','said','11:00'),('k4','now',None)]),
]
FIND = [("Ребенок Петрова, 5 сутки жизни, масса 2300", 'k2'), ("Иванова, 5 сутки", None), ("Сидоровой 7 сутки", 'k1'), ("Сидорова и Петрова", None), ("масса 1800, ИВЛ", None)]


@pytest.mark.parametrize('text,exp', CASES)
async def test_parse(browser, base, text, exp):
    page, errs, _ = await open_app(browser, base, kids)
    rows = await page.evaluate("(t)=>window.__neoLog.parse(t, window.__neo.kids())", text)
    got = [(r.get('kid'), r.get('hmHow'), r.get('hm')) for r in rows]
    assert len(got) == len(exp), got
    for g, e in zip(got, exp):
        assert g[0] == e[0] and g[1] == e[1] and (e[2] is None or g[2] == e[2]), (got, exp)
    assert not errs


@pytest.mark.parametrize('text,exp', FIND)
async def test_find_kid(browser, base, text, exp):
    page, errs, _ = await open_app(browser, base, kids)
    k = await page.evaluate("(t)=>{const m=window.__neoLog.find(t); return m&&m.kid?m.kid.id:null}", text)
    assert k == exp


async def test_preview_requires_kid_and_confirmation(browser, base):
    page, errs, _ = await open_app(browser, base, kids)
    await page.locator('#slDictBtn').click(); await page.wait_for_timeout(300)
    assert await page.locator('.sl-kids').count() == 0, 'ребёнок по умолчанию не предлагается'
    await page.locator('#dtText').fill("Петрова в 15:00 ЭхоКГ, снижение СВ. Куросурф 2 флакона. КОС как у Сидоровой.")
    await page.locator('#dtParse').click(); await page.wait_for_timeout(400)
    await page.locator('#dtSave').click(); await page.wait_for_timeout(200)
    assert 'не выбран ребёнок' in await page.locator('#dtErr').inner_text()
    await page.locator('[data-sug="k1"]').click(); await page.wait_for_timeout(200)
    await page.locator('[data-bulk="k2"]').click(); await page.wait_for_timeout(200)
    await page.locator('#dtSave').click(); await page.wait_for_timeout(200)
    assert 'время предположено' in await page.locator('#dtErr').inner_text()
    while await page.locator('[data-ok]').count():
        await page.locator('[data-ok]').first.click(); await page.wait_for_timeout(150)
    await page.locator('#dtSave').click(); await page.wait_for_timeout(200)
    assert 'проверили' in await page.locator('#dtErr').inner_text()
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(400)
    logs = await page.evaluate("Object.fromEntries(window.__neo.kids().map(k=>[k.id,(k.log||[]).map(e=>e.hm+' '+e.text)]))")
    assert logs['k1'] == ['16:00 КОС как у Сидоровой']
    assert logs['k2'] == ['15:00 ЭхоКГ, снижение СВ', '16:00 Куросурф 2 флакона']
    assert not any(logs[i] for i in ['k3', 'k4', 'k5', 'k6'])
    assert not errs


async def test_single_event_no_silent_previous_kid(browser, base):
    page, errs, _ = await open_app(browser, base, kids)
    await page.evaluate("localStorage.setItem('neo.sl.kid','k2')")
    await page.locator('#slFab').click(); await page.wait_for_timeout(300)
    assert await page.locator('.sl-kids [aria-pressed="true"]').count() == 0


# ---- замечания ChatGPT к PR #6: дата/время не угадываются, неоднозначность не выдаётся за факт ----
AT9 = (2026, 11, 26, 9, 0)
async def parse_open(page, text):
    await page.locator('#slDictBtn').click(); await page.wait_for_timeout(300)
    await page.locator('#dtText').fill(text); await page.locator('#dtParse').click(); await page.wait_for_timeout(400)

async def save_all(page):
    while await page.locator('[data-ok]').count():
        await page.locator('[data-ok]').first.click(); await page.wait_for_timeout(120)
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(400)

async def test_future_time_date_not_guessed(browser, base):
    page, errs, _ = await open_app(browser, base, kids, now=AT9)
    rows = await page.evaluate("(t)=>window.__neoLog.parse(t, window.__neo.kids())", "Сидорова в 15:00 ЭхоКГ.")
    assert rows[0]['hm'] == '15:00' and rows[0]['date'] == '' and rows[0]['dateHow'] == 'ask'
    await parse_open(page, "Сидорова в 15:00 ЭхоКГ.")
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(200)
    assert 'не выбрана дата' in await page.locator('#dtErr').inner_text()
    await page.locator('[data-dt="yst"]').click(); await page.wait_for_timeout(200)
    assert await page.locator('[data-f="date"]').input_value() == '2026-11-25', 'выбранная дата видна в поле'
    await save_all(page)
    ev = await page.evaluate("window.__neo.kids().find(k=>k.id==='k1').log[0]")
    assert ev['date'] == '2026-11-25' and ev['hm'] == '15:00' and ev['src']['dateHow'] == 'doc' and ev['src']['hmHow'] == 'said'
    assert 'в 15:00' in ev['src']['phrase'] and ev['ts'] > 0 and not errs

async def test_edit_time_recomputes_date_until_chosen(browser, base):
    page, errs, _ = await open_app(browser, base, kids, now=AT9)
    await parse_open(page, "Сидорова в 15:00 ЭхоКГ.")
    await page.locator('[data-f="hm"]').fill('08:45'); await page.locator('[data-f="hm"]').dispatch_event('change'); await page.wait_for_timeout(200)
    assert await page.locator('[data-f="date"]').input_value() == '2026-11-26', 'время стало прошедшим — сегодня, видимо'
    # врач выбрал вчера вручную, затем правит время: выбор остаётся, но дата видна и можно править
    await page.locator('[data-f="date"]').fill('2026-11-25'); await page.locator('[data-f="date"]').dispatch_event('change'); await page.wait_for_timeout(200)
    await page.locator('[data-f="hm"]').fill('08:50'); await page.locator('[data-f="hm"]').dispatch_event('change'); await page.wait_for_timeout(200)
    assert await page.locator('[data-f="date"]').input_value() == '2026-11-25'
    assert 'не сегодняшняя' in await page.locator('.dt-row').inner_text()

async def test_midnight_boundary(browser, base):
    page, errs, _ = await open_app(browser, base, kids, now=(2026, 11, 26, 0, 10))
    rows = await page.evaluate("(t)=>window.__neoLog.parse(t, window.__neo.kids())", "Сидорова в 23:50 ЭхоКГ. Сидорова в 00:05 санация.")
    assert (rows[0]['hm'], rows[0]['dateHow']) == ('23:50', 'ask'), rows[0]
    assert (rows[1]['hm'], rows[1]['date'], rows[1]['dateHow']) == ('00:05', '2026-11-26', 'default'), rows[1]

async def test_two_times_flagged_and_split(browser, base):
    page, errs, _ = await open_app(browser, base, kids, now=(2026, 11, 26, 16, 0))
    txt = "Сидорова в 08:30 назначил препарат, в 09:00 ввёл."
    rows = await page.evaluate("(t)=>window.__neoLog.parse(t, window.__neo.kids())", txt)
    assert len(rows) == 1 and rows[0]['hmHow'] == 'multi' and rows[0]['hm'] == '' and rows[0]['times'] == ['08:30', '09:00']
    await parse_open(page, txt)
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(200)
    assert 'не выбрана дата или время' in await page.locator('#dtErr').inner_text()
    await page.locator('[data-split]').click(); await page.wait_for_timeout(250)
    hms = await page.locator('[data-f="hm"]').evaluate_all("els=>els.map(e=>e.value)")
    assert hms == ['08:30', '09:00']
    await save_all(page)
    logs = await page.evaluate("window.__neo.kids().find(k=>k.id==='k1').log.map(e=>e.hm+' '+e.text)")
    assert sorted(logs) == ['08:30 препарат', '09:00 ввёл'], logs

async def test_guessed_time_needs_confirmation(browser, base):
    page, errs, _ = await open_app(browser, base, kids)
    await parse_open(page, "Сидорова: апноэ.")
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(200)
    assert 'время предположено' in await page.locator('#dtErr').inner_text()
    await page.locator('[data-ok]').click(); await page.wait_for_timeout(150)
    await save_all(page)
    ev = await page.evaluate("window.__neo.kids().find(k=>k.id==='k1').log[0]")
    assert ev['src']['hmHow'] == 'now' and ev['src']['hmOk'] is True

async def test_bulk_skips_ambiguous_rows(browser, base):
    page, errs, _ = await open_app(browser, base, kids)
    await parse_open(page, "Сидоровой и Петровой ОАК в 12:00. Куросурф в 12:10.")
    assert await page.locator('.dt-bulk').count() == 1
    await page.locator('[data-bulk="k3"]').click(); await page.wait_for_timeout(200)
    kidsel = await page.locator('select[data-f="kid"]').evaluate_all("els=>els.map(e=>e.value)")
    assert kidsel == ['', 'k3'], 'строка с двумя возможными детьми остаётся без ребёнка'


# ---- повторное ревью #6: запись без потери диктовки ----
LIMIT_JS = """(n)=>{const o=Storage.prototype.setItem; window.__realSet=o; window.__okLeft=n;
  Storage.prototype.setItem=function(k,v){ if(k==='neo.kids'){ if(window.__okLeft-- <= 0){const e=new Error('quota'); e.name='QuotaExceededError'; throw e;} } return o.call(this,k,v); };}"""
TXT3 = "Сидорова в 10:00 ЭхоКГ. Петрова в 10:10 КОС. Сидорова в 10:20 санация."

async def count_logs(page):
    return await page.evaluate("Object.fromEntries(window.__neo.kids().map(k=>[k.id,(k.log||[]).map(e=>e.hm)]))")

@pytest.mark.parametrize('ok_first', [0, 1, 2])
async def test_save_failure_keeps_dictation_and_retries_only_failed(browser, base, ok_first):
    page, errs, _ = await open_app(browser, base, kids)
    await parse_open(page, TXT3)
    await page.evaluate(LIMIT_JS, ok_first)
    await page.locator('#dtConfirm').check()
    while await page.locator('[data-ok]').count():
        await page.locator('[data-ok]').first.click(); await page.wait_for_timeout(100)
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(500)
    assert await page.locator('#dtSave').count() == 1, 'превью не закрыто'
    assert 'НЕ записано' in await page.locator('#dtErr').inner_text()
    assert f'Записано {ok_first}' in await page.locator('#dtErr').inner_text()
    assert await page.locator('.dt-row').count() == 3, 'строки на месте'
    # записанные строки — только для чтения (ревью #6, 83d30cc); правки незаписанных остаются редактируемыми
    assert await page.locator('textarea[data-f="text"]').count() == 3 - ok_first, 'незаписанные строки редактируются'
    assert await page.locator('.dt-done textarea, .dt-done input, .dt-done select').count() == 0
    assert await page.locator('.dt-ok').count() == ok_first
    logs = await count_logs(page)
    assert sum(len(v) for v in logs.values()) == ok_first, ('в памяти только реально записанное', logs)
    await page.evaluate("(()=>{Storage.prototype.setItem = window.__realSet;})()")
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(500)
    assert await page.locator('#dtSave').count() == 0
    logs = await count_logs(page)
    assert sorted(logs['k1']) == ['10:00', '10:20'] and logs['k2'] == ['10:10'], ('без дублей', logs)
    await page.reload(); await page.wait_for_timeout(600)
    logs = await count_logs(page)
    assert sorted(logs['k1']) == ['10:00', '10:20'] and logs['k2'] == ['10:10'], ('после перезагрузки', logs)
    assert not errs, errs


# ---- ревью #6 (83d30cc): откат — снимок карточки байт в байт; записанные строки только для чтения; «Назад» без дублей ----
NOTES = ['Состояние стабильное.', 'в 10:00 ЭхоКГ; затем осмотр.']
QUOTA_ON = """(()=>{const o=Storage.prototype.setItem; window.__realSet=o; Storage.prototype.setItem=function(k,v){
  if(k==='neo.kids'){const e=new Error('quota'); e.name='QuotaExceededError'; throw e;} return o.call(this,k,v);};})()"""
QUOTA_OFF = "(()=>{Storage.prototype.setItem = window.__realSet;})()"
DAYS_K1 = "JSON.stringify(window.__neo.kids().find(k=>k.id==='k1').days)"
LOG_K1 = "JSON.stringify(window.__neo.kids().find(k=>k.id==='k1').log||[])"


def kids_note(note):
    ks = list(kids)
    ks[0] = kid('k1', 'Сидорова', bd='2026-11-22', days={'2026-11-26': {'note': note, 'slotNote': {'12:00–15:00': 'Без изменений.'}}})
    return ks


@pytest.mark.parametrize('note', NOTES)
async def test_failed_write_rolls_back_card_byte_for_byte(browser, base, note):
    """Сбой записи: карточка (дневник, журнал) возвращается к снимку точно, даже если в дневнике уже есть такая же фраза."""
    page, errs, _ = await open_app(browser, base, kids_note(note))
    # карточку держит в памяти один и тот же объект — проверяется откат именно в памяти, а не только в localStorage
    r = await page.evaluate("""(q)=>{ const cache = window.__neo.kids(); window.__neo.kids = ()=>cache;
      const k = cache.find(x=>x.id==='k1'), before = JSON.stringify(k); (0, eval)(q);
      const res = window.__neoLog.add('k1', {id:'eX1', atomic:true, date:'2026-11-26', hm:'10:00', type:'dx', text:'ЭхоКГ'});
      return {failed: !!(res && res.failed), same: JSON.stringify(k) === before, after: JSON.stringify(k.days)}; }""", QUOTA_ON)
    assert r['failed'] and r['same'], r
    assert not errs, errs


@pytest.mark.parametrize('note', NOTES)
async def test_dictation_quota_keeps_storage_byte_for_byte(browser, base, note):
    page, errs, _ = await open_app(browser, base, kids_note(note))
    raw0 = await page.evaluate("localStorage.getItem('neo.kids')")
    await parse_open(page, "Сидорова в 10:00 ЭхоКГ.")
    await page.evaluate(QUOTA_ON)
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(400)
    assert 'НЕ записано' in await page.locator('#dtErr').inner_text()
    assert await page.evaluate("localStorage.getItem('neo.kids')") == raw0, 'хранилище не изменилось ни на байт'
    assert json.loads(await page.evaluate(DAYS_K1))['2026-11-26']['note'] == note
    assert not errs, errs


@pytest.mark.parametrize('note', NOTES)
async def test_undo_restores_diary_exactly(browser, base, note):
    """«Отменить» сразу после записи возвращает заметку дневника точно: с точкой и в прежнем порядке."""
    page, errs, _ = await open_app(browser, base, kids_note(note))
    days0, log0 = await page.evaluate(DAYS_K1), await page.evaluate(LOG_K1)
    await parse_open(page, "Сидорова в 10:00 ЭхоКГ.")
    await save_all(page)
    d1 = json.loads(await page.evaluate(DAYS_K1))['2026-11-26']['note']
    assert d1 != note and d1.endswith('в 10:00 выполнено: ЭхоКГ'), d1
    await page.locator('.vundo.sl button').click(); await page.wait_for_timeout(300)
    assert await page.evaluate(DAYS_K1) == days0 and await page.evaluate(LOG_K1) == log0
    assert 'Отменено событий: 1' in await page.locator('.vundo.sl').inner_text()
    assert not errs, errs


async def test_delete_after_reload_keeps_other_text_and_period(browser, base):
    """Без следа в памяти (после перезагрузки) удаляется последнее совпадение, снятая точка возвращается."""
    page, errs, _ = await open_app(browser, base, kids_note(NOTES[1]))
    await parse_open(page, "Сидорова в 10:00 ЭхоКГ.")
    await save_all(page)
    await page.reload(); await page.wait_for_timeout(800)
    r = await page.evaluate("()=>{const k=window.__neo.kids().find(k=>k.id==='k1'); return window.__neoLog.del('k1', k.log[0].id)}")
    assert r['ok'] and r['saved'], r
    assert json.loads(await page.evaluate(DAYS_K1))['2026-11-26']['note'] == NOTES[1]
    assert not errs, errs


async def test_undo_failure_is_reported(browser, base):
    page, errs, _ = await open_app(browser, base, kids_note(NOTES[0]))
    await parse_open(page, "Сидорова в 10:00 ЭхоКГ.")
    await save_all(page)
    days1, log1 = await page.evaluate(DAYS_K1), await page.evaluate(LOG_K1)
    await page.evaluate(QUOTA_ON)
    await page.locator('.vundo.sl button').click(); await page.wait_for_timeout(300)
    assert 'НЕ отменено 1' in await page.locator('.vundo.sl').inner_text()
    assert await page.evaluate(DAYS_K1) == days1 and await page.evaluate(LOG_K1) == log1
    assert not errs, errs


async def partial(page, ok_first=1):
    await parse_open(page, TXT3)
    await page.evaluate(LIMIT_JS, ok_first)
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(500)
    assert f'Записано {ok_first}' in await page.locator('#dtErr').inner_text()


async def test_done_row_is_read_only(browser, base):
    page, errs, _ = await open_app(browser, base, kids)
    await partial(page)
    done = page.locator('.dt-done')
    assert await done.count() == 1
    assert await done.locator('input, select, textarea').count() == 0, 'у записанной строки нет полей ребёнка/даты/времени/типа/текста'
    assert await done.locator('button:not([data-fixdone])').count() == 0, 'нет кнопок разбора (время, ребёнок, разделить, исправить слово)'
    assert 'Записано' in await done.inner_text() and '10:00' in await done.inner_text()
    await page.evaluate(QUOTA_OFF)
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(500)
    logs = await count_logs(page)
    assert sorted(logs['k1']) == ['10:00', '10:20'] and logs['k2'] == ['10:10'], logs
    ev = await page.evaluate("window.__neo.kids().find(k=>k.id==='k1').log.find(e=>e.hm==='10:00')")
    assert ev['text'] == 'ЭхоКГ' and ev['type'] == 'dx'
    assert not errs, errs


async def test_back_and_close_after_partial_save_no_duplicates(browser, base):
    page, errs, _ = await open_app(browser, base, kids)
    days0 = await page.evaluate("JSON.stringify(window.__neo.kids().map(k=>k.days))")
    await partial(page)
    await page.locator('#dtBack').click(); await page.wait_for_timeout(300)
    assert 'уже записано событий: 1' in await page.locator('#dtDoneNote').inner_text()
    assert await page.locator('#dtText').input_value() == TXT3, 'текст диктовки на месте'
    await page.locator('#dtParse').click(); await page.wait_for_timeout(400)
    assert await page.locator('.dt-done').count() == 1, 'записанная фраза снова отмечена, а не разобрана заново'
    assert await page.locator('.dt-row:not(.dt-done)').count() == 2
    # закрыть ✕ и открыть заново — разбор и отметки на месте
    await page.locator('#slsh [data-close]').click(); await page.wait_for_timeout(200)
    await page.locator('#slDictBtn').click(); await page.wait_for_timeout(300)
    assert await page.locator('.dt-done').count() == 1 and await page.locator('#dtSave').count() == 1
    await page.evaluate(QUOTA_OFF)
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(500)
    assert await page.locator('#dtSave').count() == 0
    logs = await count_logs(page)
    assert sorted(logs['k1']) == ['10:00', '10:20'] and logs['k2'] == ['10:10'], ('без дублей', logs)
    assert 'Записано событий: 3' in await page.locator('.vundo.sl').inner_text()
    # отмена убирает все три — по подтверждённым id, включая записанное в первой попытке
    await page.locator('.vundo.sl button').click(); await page.wait_for_timeout(400)
    logs = await count_logs(page)
    assert not any(logs.values()), logs
    assert await page.evaluate("JSON.stringify(window.__neo.kids().map(k=>k.days))") == days0
    assert not errs, errs


async def test_back_with_new_phrase_adds_only_new(browser, base):
    page, errs, _ = await open_app(browser, base, kids)
    await partial(page)
    await page.evaluate(QUOTA_OFF)
    await page.locator('#dtBack').click(); await page.wait_for_timeout(300)
    # врач убрал записанную фразу из текста и дописал новую: записанная остаётся видимой, не удаляется и не повторяется
    await page.locator('#dtText').fill("Петрова в 10:10 КОС. Сидорова в 10:20 санация. Петрова в 11:00 НСГ.")
    await page.locator('#dtParse').click(); await page.wait_for_timeout(400)
    assert await page.locator('.dt-done').count() == 1 and await page.locator('.dt-row:not(.dt-done)').count() == 3
    await page.locator('#dtConfirm').check(); await page.locator('#dtSave').click(); await page.wait_for_timeout(500)
    logs = await count_logs(page)
    assert sorted(logs['k1']) == ['10:00', '10:20'] and sorted(logs['k2']) == ['10:10', '11:00'], logs
    assert not errs, errs


async def test_fix_done_row_is_separate_version(browser, base):
    page, errs, _ = await open_app(browser, base, kids)
    await partial(page)
    await page.evaluate(QUOTA_OFF)
    await page.locator('[data-fixdone]').click(); await page.wait_for_timeout(300)
    assert await page.locator('.sl-kids button').count() == 1, 'ребёнка у записанного события не меняют'
    await page.locator('#slText').fill('ЭхоКГ, ООО 2 мм'); await page.locator('#slSave').click(); await page.wait_for_timeout(400)
    assert await page.locator('#dtSave').count() == 1, 'после правки — обратно в разбор диктовки'
    txt = await page.locator('.dt-done').inner_text()
    assert 'ООО 2 мм' in txt and 'версия 2' in txt, txt
    ev = await page.evaluate("window.__neo.kids().find(k=>k.id==='k1').log.find(e=>e.hm==='10:00')")
    assert ev['v'] == 2 and ev['prev'][0]['text'] == 'ЭхоКГ' and ev['text'] == 'ЭхоКГ, ООО 2 мм'
    note = await page.evaluate("window.__neo.kids().find(k=>k.id==='k1').days['2026-11-26'].note")
    assert note == 'в 10:00 выполнено: ЭхоКГ, ООО 2 мм', note
    assert not errs, errs
