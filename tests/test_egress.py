"""Защита исходящих данных к внешним моделям ИИ (Issue #3, P0 «Конфиденциальность»). Только синтетические данные.
Настоящая сеть не используется: отправка подменяется заглушкой, которая запоминает тело запроса."""
import asyncio, json, pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio
KIDS = [kid('k1', 'Ахметова Синтетика', bd='2026-11-20'), kid('k2', 'Кювез 5 Сидоров', bd='2026-11-22')]

CAPTURE = """() => { window.__sent = []; window.__neoEgress.send = (u, i) => { window.__sent.push({u, b: i && i.body ? JSON.parse(i.body) : null}); 
  return Promise.resolve(new Response(JSON.stringify({candidates: [], content: []}), {status: 200, headers: {'content-type': 'application/json'}})); }; }"""


async def setup(browser, base):
    page, errs, _ = await open_app(browser, base, KIDS, now=(2026, 11, 27, 10, 0))
    await page.evaluate(CAPTURE)
    return page, errs


async def test_redacts_names_declensions_iin_phone_birthdate(browser, base):
    page, errs = await setup(browser, base)
    got = await page.evaluate("""()=>__neoEgress.redactText('Ахметовой, ИИН 261120500123, тел. +7 701 123 45 67, у Сидорова от 20.11.2026 сатурация 92, ЧСС 156, масса 1080')""")
    for bad in ['Ахметов', 'Сидоров', '261120500123', '701 123', '20.11.2026']:
        assert bad not in got, (bad, got)
    for keep in ['сатурация 92', 'ЧСС 156', 'масса 1080', '[ИИН скрыт]', '[телефон скрыт]', '[пациент]', '[дата рождения скрыта]']:
        assert keep in got, (keep, got)
    # служебные слова карточки («Кювез») и клинические слова не трогаются
    assert __import__('re').search('Кювез', await page.evaluate("()=>__neoEgress.redactText('Кювез 5, CPAP, PEEP 6')")), 'кювез — не имя'
    assert errs == []


@pytest.mark.parametrize('url', ['https://generativelanguage.googleapis.com/v1beta/models/x:generateContent', 'https://api.anthropic.com/v1/messages'])
async def test_dictation_body_is_redacted_before_send(browser, base, url):
    page, errs = await setup(browser, base)
    body = {'contents': [{'role': 'user', 'parts': [{'text': 'Ахметова, ИИН 261120500123, пятые сутки'}]}],
            'messages': [{'role': 'user', 'content': 'Сидоровым занимались, дата рождения 2026-11-22'}],
            'tools': [{'name': 'fill_chart', 'input_schema': {'type': 'object'}}]}
    await page.evaluate("([u,b])=>fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)})", [url, body])
    sent = await page.evaluate("()=>window.__sent")
    assert len(sent) == 1
    txt = json.dumps(sent[0]['b'], ensure_ascii=False)
    for bad in ['Ахметов', 'Сидоров', '261120500123', '2026-11-22']:
        assert bad not in txt, (bad, txt)
    assert 'пятые сутки' in txt and sent[0]['b']['tools'] == body['tools']


async def test_unparseable_body_to_ai_is_blocked(browser, base):
    page, errs = await setup(browser, base)
    r = await page.evaluate("""()=>fetch('https://api.anthropic.com/v1/messages',{method:'POST',body:'Ахметова не JSON'}).then(()=>'sent',e=>e.message)""")
    assert 'не отправлен' in r and await page.evaluate("()=>window.__sent.length") == 0


async def test_other_hosts_untouched(browser, base):
    page, errs = await setup(browser, base)
    await page.evaluate("()=>fetch('news.json',{cache:'no-store'})")
    sent = await page.evaluate("()=>window.__sent")
    assert sent == [] or sent[0]['u'] == 'news.json'


PHOTO = {'contents': [{'role': 'user', 'parts': [{'inline_data': {'mime_type': 'image/jpeg', 'data': 'AAAA'}}, {'text': 'Ахметова'}]}]}


async def test_photo_not_sent_without_confirmation(browser, base):
    page, errs = await setup(browser, base)
    p = asyncio.ensure_future(page.evaluate("([b])=>fetch('https://generativelanguage.googleapis.com/v1beta/models/x:generateContent',{method:'POST',body:JSON.stringify(b)}).then(()=>'sent',e=>e.message)", [PHOTO]))
    await page.wait_for_selector('#egsh #egSend')
    assert await page.locator('#egSend').is_disabled(), 'без отметки отправить нельзя'
    await page.click('#egCancel')
    assert 'Фото не отправлено' in await p
    assert await page.evaluate("()=>window.__sent.length") == 0 and await page.locator('#egsh').count() == 0


async def test_photo_sent_after_explicit_confirmation(browser, base):
    page, errs = await setup(browser, base)
    p = asyncio.ensure_future(page.evaluate("([b])=>fetch('https://generativelanguage.googleapis.com/v1beta/models/x:generateContent',{method:'POST',body:JSON.stringify(b)}).then(r=>r.status,e=>e.message)", [PHOTO]))
    await page.wait_for_selector('#egsh #egOk')
    await page.check('#egOk'); await page.click('#egSend')
    assert await p == 200
    sent = await page.evaluate("()=>window.__sent")
    assert len(sent) == 1 and sent[0]['b']['contents'][0]['parts'][0]['inline_data']['data'] == 'AAAA'
    assert 'Ахметов' not in json.dumps(sent[0]['b'], ensure_ascii=False)


async def test_dictation_context_has_age_not_birth_date(browser, base):
    page, errs = await setup(browser, base)
    ctx = await page.evaluate("()=>{const k=__neo.kids().find(x=>x.id==='k1'); return __neo.ctx(k,'2026-11-27',null,'day')}")
    assert '2026-11-20' not in ctx and '10:00' not in ctx, ctx
    assert '7 по Дамумед (с 0) = 8-е фактические' in ctx, ctx


async def test_all_ai_call_sites_go_through_global_fetch():
    """Статическая проверка: в исходниках нет обходных путей (XHR, sendBeacon, сохранённой ссылки на fetch) к хостам ИИ."""
    import pathlib, re
    root = pathlib.Path(__file__).resolve().parent.parent
    for f in list((root / 'src').glob('*.js')) + list((root / 'src/modules').glob('*.js')):
        s = f.read_text(encoding='utf-8')
        if f.name == 'egress-guard.js': continue
        assert 'XMLHttpRequest' not in s and 'sendBeacon' not in s, f
        for m in re.finditer(r'(generativelanguage\.googleapis\.com|api\.anthropic\.com)', s):
            pre = s[max(0, m.start() - 300):m.start()]
            assert re.search(r'(?<![\w.])fetch\(\s*$|(?<![\w.])fetch\(\s*["\']?$|fetch\(\s*\n?\s*["\']https', pre + '"https', re.S) or 'fetch(' in pre[-120:], (f.name, pre[-120:])
