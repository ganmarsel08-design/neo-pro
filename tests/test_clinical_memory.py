"""Клиническая память (эксперимент P1 «Zero Typing»): модульные тесты чистой логики (node) и сценарий в браузере.
Только синтетические данные (tests/fixtures/zt_benchmark.json). Это автоматический прогон безопасности,
а не измерение времени врача: числа нажатий/символов — программные, для сравнения маршрутов, не результат бенчмарка."""
import json, pathlib, subprocess, pytest
from harness import open_app, kid

ROOT = pathlib.Path(__file__).resolve().parent.parent
FX = json.loads((ROOT / 'tests/fixtures/zt_benchmark.json').read_text(encoding='utf-8'))
KIDS = [kid(p['id'], p['label'], bd=p['bd'], ga=p['ga'], bw=p['bw']) for p in FX['patients']]
NOW = (2026, 11, 30, 0, 40)
A = 'pt-syn-a'


def journal(events=None):
    return {'v': 1, 'events': events if events is not None else FX['events'], 'docs': [], 'ops': {}, 'conflicts': []}


def test_unit_logic_node():
    r = subprocess.run(['node', 'tests/clinical_memory.js'], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_module_registered_and_protocols_untouched():
    man = json.loads((ROOT / 'src/manifest.json').read_text(encoding='utf-8'))
    assert any(p.get('file') == 'src/modules/clinical-memory.js' for p in man)
    assert 'id="clinical-memory"' in (ROOT / 'index.html').read_text(encoding='utf-8')


async def start(browser, base, flag=True, j=None, kids=KIDS):
    page, errs, dialogs = await open_app(browser, base, kids, now=NOW, hash='#kid-' + A)
    await page.evaluate("""([f, j]) => { if (f) localStorage.setItem('neo.exp.memory', '1'); else localStorage.removeItem('neo.exp.memory');
        if (j) localStorage.setItem('neo.cm.v1', JSON.stringify(j)); }""", [flag, j])
    await page.reload(); await page.wait_for_timeout(1400)
    return page, errs


CLIP_JS = """(mode)=>{ window.__clip = 'ПРЕЖНЕЕ СОДЕРЖИМОЕ БУФЕРА';
  window.__pend = [];
  const cb = mode === 'absent' ? undefined : { writeText: (t) => mode === 'defer'
      ? new Promise((res, rej) => window.__pend.push({ t, ok: () => { window.__clip = t; res(); }, no: () => rej(new DOMException('denied', 'NotAllowedError')) }))
      : mode === 'resolve' ? (window.__clip = t, Promise.resolve()) : Promise.reject(new DOMException('denied', 'NotAllowedError')) };
  Object.defineProperty(navigator, 'clipboard', { value: cb, configurable: true }); }"""


async def clip(page, mode):
    await page.evaluate(CLIP_JS, mode)


async def docs(page):
    return await page.evaluate("()=>JSON.parse(localStorage.getItem('neo.cm.v1')||'{\"docs\":[]}').docs")


async def open_slot(page, slot=FX['interval_index']):
    await page.click('#cmKidBtn')
    await page.wait_for_selector('#cmsh #cmExp')
    await page.click('#cmSlots [data-slot="%d"]' % slot)
    await page.wait_for_selector('#cmText')


@pytest.mark.asyncio
async def test_flag_off_nothing_visible_nothing_written(browser, base):
    page, errs = await start(browser, base, flag=False)
    assert await page.locator('h1').count() > 0
    assert await page.locator('#cmKidBtn').count() == 0, 'без флага кнопки нет — в клиническом режиме выключено'
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.v1')") is None
    assert errs == []


@pytest.mark.asyncio
async def test_flow_draft_correct_confirm_export(browser, base):
    page, errs = await start(browser, base, j=journal())
    btn = page.locator('#cmKidBtn'); assert await btn.count() == 1
    assert 'эксперимент' in (await btn.inner_text()).lower()
    await open_slot(page)
    assert 'Экспериментально, синтетические данные' in await page.inner_text('#cmExp')
    assert await page.input_value('#cmDate') == FX['shift_date'], 'в 00:40 смена — с 29.11'
    t1 = await page.inner_text('#cmText')
    assert 'SpO2 93%' in t1 and 'Санация' not in t1
    miss = await page.inner_text('#cmMiss'); assert 'ЧД' in miss and 't°' in miss
    # исправить один факт → событие-исправление
    await page.click('#cmFacts summary')
    await page.click('#cmFacts [data-fix="zt-a-exam"]')
    await page.fill('.cm-fix [data-p="vitals.spo2"]', '95')
    await page.click('#cmFixSave')
    t2 = await page.inner_text('#cmText')
    assert 'SpO2 95%' in t2 and 'SpO2 93%' not in t2
    ev = await page.evaluate("()=>JSON.parse(localStorage.getItem('neo.cm.v1')).events.filter(e=>e.supersedes==='zt-a-exam')")
    assert len(ev) == 1 and ev[0]['revision'] == 2 and ev[0]['data']['vitals']['spo2']['value'] == 95 and ev[0]['author'] is None
    # копия до подтверждения — только как черновик (буфер обмена — синтетическая заглушка, разрешённая)
    await clip(page, 'resolve')
    await page.click('#cmDraftCopy'); await page.wait_for_selector('#cmCopied')
    assert (await page.evaluate("()=>__neoMemory.ui().lastExport")).startswith('ЧЕРНОВИК')
    # подтвердить; повтор той же операции (двойное нажатие) — тот же документ
    await page.click('#cmConfirm'); await page.wait_for_selector('#cmDoc')
    dup = await page.evaluate("""()=>{const d=__neoMemory.ui().draft, op='op-'+d.draft_id;
        const a=__neoMemory.store.confirm(d,d.revision,op), b=__neoMemory.store.confirm(d,d.revision,op); return [a.doc.doc_id,b.doc.doc_id,a.duplicate,b.duplicate]}""")
    assert dup[0] == dup[1] and dup[2] and dup[3]
    assert len(await docs(page)) == 1
    out = await page.input_value('#cmOut')
    await page.click('#cmCopy'); await page.wait_for_selector('#cmCopied')
    exp = await page.evaluate("()=>__neoMemory.ui().lastExport")
    assert exp == await page.evaluate("()=>window.__clip")
    assert exp == out and 'ЧЕРНОВИК' not in exp
    for s in FX['expected']['must_contain_once']: assert exp.count(s) == 1, (s, exp)
    for s in FX['expected']['must_not_contain']: assert s not in exp, (s, exp)
    ref = await page.inner_text('#cmDoc'); d = (await docs(page))[0]
    assert d['doc_id'] in ref and 'версия 1' in ref and d['journal_revision'] in ref
    acts = await page.evaluate("()=>__neoMemory.ui().actions")
    print('\nпрограммный маршрут (не измерение врача): нажатий в окне =', acts['taps'], ', введено символов =', acts['chars'])
    # перезагрузка: документ на месте; повторное подтверждение того же черновика не создаёт второй документ
    await page.reload(); await page.wait_for_timeout(1400)
    await open_slot(page)
    await page.click('#cmConfirm'); await page.wait_for_selector('#cmDoc')
    assert 'уже подтверждён' in await page.inner_text('#cmMsg')
    assert len(await docs(page)) == 1
    assert errs == []


@pytest.mark.asyncio
async def test_conflict_when_sync_brings_correction_between_draft_and_confirm(browser, base):
    page, errs = await start(browser, base, j=journal())
    await open_slot(page)
    assert 'SpO2 93%' in await page.inner_text('#cmText')
    # другое устройство исправило SpO2 офлайн; переподключение — слияние журналов, пока черновик открыт
    corr = dict(FX['events'][0]); corr = json.loads(json.dumps(corr))
    corr.update(event_id='dev2-corr', supersedes='zt-a-exam', revision=2, recorded_at='2026-11-30T00:39:00+05:00', source='manual')
    corr['data']['vitals']['spo2']['value'] = 95
    r = await page.evaluate("j=>__neoMemory.store.syncMerge(j).ok", journal(FX['events'] + [corr]))
    assert r
    await page.click('#cmConfirm')
    msg = await page.inner_text('#cmMsg')
    assert 'Журнал изменился' in msg and 'Ничего не подтверждено' in msg
    assert await docs(page) == [], 'текст r1 не подтверждён как текущий'
    assert 'SpO2 95%' in await page.inner_text('#cmText'), 'черновик пересобран из r2'
    await page.click('#cmConfirm'); await page.wait_for_selector('#cmDoc')
    ds = await docs(page); assert len(ds) == 1 and 'SpO2 95%' in ds[0]['text'] and 'dev2-corr' in ds[0]['source_event_ids']
    assert errs == []


@pytest.mark.asyncio
async def test_confirmed_then_sync_marks_doc_stale(browser, base):
    page, errs = await start(browser, base, j=journal())
    await open_slot(page)
    await page.click('#cmConfirm'); await page.wait_for_selector('#cmDoc')
    corr = json.loads(json.dumps(FX['events'][0]))
    corr.update(event_id='dev2-corr', supersedes='zt-a-exam', revision=2, recorded_at='2026-11-30T00:39:00+05:00')
    corr['data']['vitals']['spo2']['value'] = 95
    await page.evaluate("j=>__neoMemory.store.syncMerge(j)", journal(FX['events'] + [corr]))
    d = (await docs(page))[0]
    x = await page.evaluate("id=>__neoMemory.store.exportDoc(id)", d['doc_id'])
    assert x['stale'] and 'SpO2 93%' in x['text'] and x['journal_revision'] == d['journal_revision']
    assert errs == []


@pytest.mark.asyncio
async def test_missing_data_and_kid_log_migration(browser, base):
    k = [kid(A, 'Синтетик А', log=[{'id': 'l1', 'date': '2026-11-29', 'hm': '22:30', 'type': 'proc', 'text': 'Санация ВДП', 'ts': 1}]), KIDS[1]]
    page, errs = await start(browser, base, j=None, kids=k)
    await page.evaluate("()=>localStorage.removeItem('neo.cm.v1')")
    await open_slot(page)
    t = await page.inner_text('#cmText')
    assert '22:30 — санация ВДП' in t
    assert 'Осмотр: в интервале не записан.' in t and 'нет данных' in t
    miss = await page.inner_text('#cmMiss')
    for s in ['осмотр', 'ЧСС', 'SpO2', 'введённый объём питания']: assert s in miss
    # пустое значение при исправлении не сохраняется (отсутствие ≠ ноль)
    await page.click('#cmFacts summary')
    await page.click('#cmFacts [data-fix]')
    await page.fill('.cm-fix [data-p="text"]', '')
    await page.click('#cmFixSave')
    assert 'Пустое значение не сохраняется' in await page.inner_text('#cmMsg')
    n = await page.evaluate("()=>JSON.parse(localStorage.getItem('neo.cm.v1')).events.length")
    assert n == 1
    assert errs == []



@pytest.mark.asyncio
@pytest.mark.parametrize('mode', ['reject', 'absent'])
@pytest.mark.parametrize('btn', ['#cmDraftCopy', '#cmCopy'])
async def test_clipboard_failure_is_not_reported_as_success(browser, base, mode, btn):
    """Ревью #16: отказ или отсутствие буфера обмена — явная ошибка, ручное копирование, буфер и факт экспорта не меняются."""
    page, errs = await start(browser, base)
    await open_slot(page)
    if btn == '#cmCopy':
        await page.click('#cmConfirm'); await page.wait_for_selector('#cmDoc')
    await clip(page, mode)
    await page.click(btn); await page.wait_for_selector('#cmManual')
    assert await page.locator('#cmCopied').count() == 0
    assert 'Не удалось скопировать' in await page.inner_text('#cmMsg')
    assert await page.evaluate("()=>window.__clip") == 'ПРЕЖНЕЕ СОДЕРЖИМОЕ БУФЕРА'
    assert await page.evaluate("()=>__neoMemory.ui().lastExport") is None, 'неудачный экспорт не засчитывается'
    manual = await page.input_value('#cmManual')
    if btn == '#cmCopy':
        assert manual == await page.input_value('#cmOut') and 'ЧЕРНОВИК' not in manual
    else:
        assert manual.startswith('ЧЕРНОВИК')
    assert errs == [], errs


@pytest.mark.asyncio
async def test_clipboard_success_after_failure_updates(browser, base):
    page, errs = await start(browser, base)
    await open_slot(page)
    await clip(page, 'reject'); await page.click('#cmDraftCopy'); await page.wait_for_selector('#cmManual')
    await clip(page, 'resolve'); await page.click('#cmDraftCopy'); await page.wait_for_selector('#cmCopied')
    assert await page.locator('#cmManual').count() == 0 and (await page.evaluate("()=>window.__clip")).startswith('ЧЕРНОВИК')
    assert (await page.evaluate("()=>__neoMemory.ui().lastExport")).startswith('ЧЕРНОВИК')



# ---------- ревью #16 (P0): асинхронное завершение копирования не пересекает границу пациента/сессии ----------
SETTLE = "async ([i, how]) => { window.__pend[i][how](); await new Promise(r => setTimeout(r, 50)); return __neoMemory.ui(); }"


@pytest.mark.asyncio
@pytest.mark.parametrize('how', ['ok', 'no'])
async def test_deferred_copy_after_switch_to_other_patient(browser, base, how):
    page, errs = await start(browser, base, j=journal())
    await open_slot(page)
    await clip(page, 'defer'); await page.click('#cmDraftCopy')
    a_text = await page.evaluate("()=>window.__pend[0].t")
    await page.evaluate("()=>__neoMemory.open('pt-syn-b')")
    ui = await page.evaluate(SETTLE, [0, how])
    assert ui['pid'] == 'pt-syn-b' and ui['lastExport'] is None and ui['copied'] is None and ui['manual'] is None, ui
    body = await page.inner_text('#cmsh')
    assert a_text.splitlines()[1] not in body and await page.locator('#cmManual').count() == 0, 'текст пациента A не показывается в листе B'
    if how == 'ok':
        assert 'ПРЕДЫДУЩИЙ текст' in ui['msg'] and 'pt-syn-a' not in ui['msg'], ui['msg']
    else:
        assert not ui['msg'], 'устаревший отказ ничего не показывает'
    assert errs == [], errs


@pytest.mark.asyncio
@pytest.mark.parametrize('how', ['ok', 'no'])
async def test_deferred_copy_after_close_and_reopen(browser, base, how):
    page, errs = await start(browser, base, j=journal())
    await open_slot(page)
    await clip(page, 'defer'); await page.click('#cmDraftCopy')
    await page.click('#cmsh [data-close]'); assert await page.locator('#cmsh').count() == 0
    ui = await page.evaluate(SETTLE, [0, how])
    assert await page.locator('#cmsh').count() == 0, 'закрытый лист не открывается завершением копирования'
    assert ui['lastExport'] is None and ui['manual'] is None and ui['copied'] is None
    await page.click('#cmKidBtn'); await page.wait_for_selector('#cmsh #cmExp')
    ui = await page.evaluate("()=>__neoMemory.ui()")
    assert ui['lastExport'] is None and ui['manual'] is None and not ui['msg'] and await page.locator('#cmManual').count() == 0
    assert errs == [], errs


@pytest.mark.asyncio
async def test_deferred_copies_out_of_order(browser, base):
    page, errs = await start(browser, base, j=journal())
    await open_slot(page)
    await clip(page, 'defer')
    await page.click('#cmDraftCopy'); await page.click('#cmDraftCopy')
    second = await page.evaluate("()=>window.__pend[1].t")
    ui = await page.evaluate(SETTLE, [1, 'ok'])
    assert ui['lastExport'] == second and ui['copied'], ui
    ui = await page.evaluate(SETTLE, [0, 'ok'])  # первая запись завершилась последней — буфер мог получить её текст
    assert 'ПРЕДЫДУЩИЙ текст' in ui['msg'] and ui['copied'] is None, ui
    assert errs == [], errs


@pytest.mark.asyncio
async def test_deferred_reject_after_new_slot_has_no_manual_fallback(browser, base):
    page, errs = await start(browser, base, j=journal())
    await open_slot(page)
    await clip(page, 'defer'); await page.click('#cmDraftCopy')
    await page.click('#cmSlots [data-slot="0"]')
    ui = await page.evaluate(SETTLE, [0, 'no'])
    assert ui['manual'] is None and not ui['msg'] and await page.locator('#cmManual').count() == 0, ui
    assert errs == [], errs
