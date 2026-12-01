"""Синхронизация по событиям (ревью #14) на СОБРАННОМ index.html — синтетические данные.
tests/sync_merge.js проверяет вырезанные функции; здесь — то, что реально работает в приложении,
включая подмену функции одноимённым объявлением в том же файле."""
import json, re, pathlib, pytest
from harness import open_app, kid

ROOT = pathlib.Path(__file__).resolve().parent.parent
NOW = (2026, 11, 27, 10, 0)


def test_top_level_function_names_unique():
    """Два `function X(` в одной области: побеждает последнее объявление. Так слияние Ml подменялось экраном «Расчёты»."""
    src = (ROOT / 'src/app.js').read_text(encoding='utf-8')
    names = re.findall(r'^  (?:async )?function ([A-Za-z0-9_$]+)\(', src, re.M)
    dup = sorted({n for n in names if names.count(n) > 1})
    assert dup == [], dup
    for n in ['syncJ', 'syncObj', 'syncOwn', 'syncHas', 'syncRev', 'syncVal', 'syncList', 'syncTombs', 'syncKid', 'SYNC_TOMB']:
        decl = re.findall(r'(?:\bfunction\s+|\b(?:var|let|const)\s+|,\n\s+)' + re.escape(n) + r'\b\s*(?:\(|=(?!=))', src)
        assert len(decl) == 1, (n, decl)


@pytest.mark.asyncio
async def test_built_app_merges_logs_of_same_patient(browser, base):
    page, errs, _ = await open_app(browser, base, [kid('s1', 'Кувез 1')], now=NOW)
    A = kid('s1', 'Кувез 1', log=[{'id': 'e1', 'ts': 10, 'text': 'событие A'}], upd=100)
    B = kid('s1', 'Кувез 1', log=[{'id': 'e2', 'ts': 20, 'text': 'событие B'}], fluid=[{'id': 'e1', 'ts': 15, 'ml': 6}], ldel={'e9': 5}, upd=200)
    r = await page.evaluate("""([a,b])=>{const m=window.__neoSyncMerge; const x=m({kids:[a],del:{}},{kids:[b],del:{}}), y=m({kids:[b],del:{}},{kids:[a],del:{}});
        return {x:x, same: JSON.stringify(x)===JSON.stringify(y), title: document.title}}""", [A, B])
    k = r['x']['kids'][0]
    assert [e['id'] for e in k['log']] == ['e1', 'e2'], k
    assert k['fluid'] == [{'id': 'e1', 'ts': 15, 'ml': 6}], 'удаление e9 в журнале не трогает гидробаланс; id e1 в log и fluid независимы'
    assert r['same'] and errs == [], (r, errs)


@pytest.mark.asyncio
@pytest.mark.parametrize('bad', ['__proto__', 'constructor', 'toString'])
async def test_built_app_service_ids(browser, base, bad):
    page, errs, _ = await open_app(browser, base, [kid('s1', 'Кувез 1')], now=NOW)
    r = await page.evaluate("""(bad)=>{const P=(s)=>JSON.parse(s);
        const a=P(`{"id":"${bad}","label":"К","log":[{"id":"${bad}","ts":1,"text":"x"}],"upd":1}`),
              b=P(`{"id":"${bad}","label":"К","log":[{"id":"${bad}","ts":1,"text":"x"},{"id":"e2","ts":2,"text":"y"}],"upd":2}`);
        const m=window.__neoSyncMerge({kids:[a],del:{}},{kids:[b],del:P(`{"${bad}":1}`)});
        return {ids:m.kids.map(k=>k.id), log:m.kids[0]&&m.kids[0].log.map(e=>e.id), del:Object.keys(m.del),
                proto:Object.getPrototypeOf({})===Object.prototype && !('text' in {})}}""", bad)
    assert r == {'ids': [bad], 'log': [bad, 'e2'], 'del': [bad], 'proto': True}, r
