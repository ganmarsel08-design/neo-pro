"""Журнал клинической памяти входит в резервную копию storage-v1 и восстанавливается в той же транзакции.
Синтетические данные (tests/fixtures/zt_benchmark.json)."""
import json, hashlib, pathlib, pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
ROOT = pathlib.Path(__file__).resolve().parent.parent
FX = json.loads((ROOT / 'tests/fixtures/zt_benchmark.json').read_text(encoding='utf-8'))
KIDS = [kid(p['id'], p['label'], bd=p['bd'], ga=p['ga'], bw=p['bw']) for p in FX['patients']]
NOW = (2026, 11, 30, 0, 40)


def journal(events):
    return {'v': 1, 'events': events, 'docs': [], 'ops': {}, 'conflicts': []}


def backup(cm, kids=None):
    d = {'kids': kids or [], 'del': {}, 'team': None, 'teamT': 0}
    if cm is not None: d['cm'] = cm
    payload = json.dumps(d, ensure_ascii=False)
    return json.dumps({'app': 'neo-pro', 'v': 2, 'saved': '2026-11-30T00:00:00Z', 'sum': hashlib.sha256(payload.encode()).hexdigest(), 'payload': payload}, ensure_ascii=False)


async def start(browser, base, cm=None):
    page, errs, _ = await open_app(browser, base, KIDS, now=NOW)
    if cm is not None:
        await page.evaluate("j=>localStorage.setItem('neo.cm.v1', JSON.stringify(j))", cm)
    return page, errs


async def restore(page, text):
    return await page.evaluate("""async t=>{const v=await __neoStore.verify(t); if(!v.ok) return {v}; const r=await __neoStore.restore(v.data); return {v:{ok:true}, r}}""", text)


async def cm(page):
    return await page.evaluate("()=>JSON.parse(localStorage.getItem('neo.cm.v1')||'null')")


async def test_backup_contains_journal(browser, base):
    page, errs = await start(browser, base, journal(FX['events']))
    b = json.loads(await page.evaluate("()=>__neoStore.buildBackup()"))
    p = json.loads(b['payload'])
    assert [e['event_id'] for e in p['cm']['events']] == [e['event_id'] for e in FX['events']]
    assert errs == []


async def test_restore_into_empty_device_and_idempotent(browser, base):
    page, errs = await start(browser, base)
    r = await restore(page, backup(journal(FX['events'])))
    assert r['r']['ok'] and r['r']['rep']['cmEvents'] == len(FX['events']), r
    j1 = await cm(page)
    r2 = await restore(page, backup(journal(FX['events'])))
    assert r2['r']['ok'] and r2['r']['rep']['cmEvents'] == 0 and await cm(page) == j1, 'повтор не дублирует события'
    assert errs == []


async def test_same_event_id_different_content_is_conflict_not_overwrite(browser, base):
    ev = FX['events'][0]
    page, errs = await start(browser, base, journal([ev]))
    other = json.loads(json.dumps(ev)); other['data'] = json.loads(json.dumps(ev['data']))
    if 'findings' in other['data']: other['data']['findings'] = (other['data']['findings'] or '') + ' изменено'
    else: other['recorded_at'] = ev['recorded_at']; other['source'] = 'manual' if ev.get('source') != 'manual' else 'dictation'
    r = await restore(page, backup(journal([other])))
    assert r['r']['ok'] and r['r']['rep']['cmConflicts'] >= 1, r
    j = await cm(page)
    assert len(j['events']) == 1 and len(j['conflicts']) >= 1, 'одна версия + конфликт с проигравшей'
    assert errs == []


@pytest.mark.parametrize('bad,reason', [
    ({'events': 'x'}, 'bad_cm_journal'),
    ({'events': [{'event_id': 'e1', 'patient_id': ''}], 'docs': []}, 'bad_cm_event'),
    ({'events': [], 'docs': [{'doc_id': 'd1'}]}, 'bad_cm_doc'),
])
async def test_bad_journal_rejected_before_any_change(browser, base, bad, reason):
    page, errs = await start(browser, base, journal(FX['events'][:1]))
    before = await cm(page)
    r = await restore(page, backup(bad))
    assert r['v'] == {'ok': False, 'reason': reason}, r
    assert await cm(page) == before
    assert errs == []


async def test_crash_mid_restore_rolls_back_journal(browser, base):
    page, errs = await start(browser, base, journal(FX['events'][:1]))
    before = await page.evaluate("()=>localStorage.getItem('neo.cm.v1')")
    await page.evaluate("()=>{window.__neoStoreFault='mid-commit'}")
    r = await page.evaluate("""async t=>{const v=await __neoStore.verify(t); try{await __neoStore.restore(v.data); return 'no crash'}catch(e){return e.message}}""", backup(journal(FX['events'])))
    assert r == 'crash:mid-commit'
    await page.reload(); await page.wait_for_timeout(1200)
    assert await page.evaluate("()=>localStorage.getItem('neo.cm.v1')") == before, 'после перезапуска журнал возвращён к снимку'
    assert errs == []
