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


GEM = 'https://generativelanguage.googleapis.com/v1beta/models/x:generateContent'
ANT = 'https://api.anthropic.com/v1/messages'
SEND = "([u,b])=>fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(r=>'sent:'+r.status,e=>'blocked:'+e.message)"


async def test_gemini_dictation_body_redacted(browser, base):
    page, errs = await setup(browser, base)
    body = {'systemInstruction': {'parts': [{'text': 'Правила. Не путать с Сидоровым.'}]},
            'contents': [{'role': 'user', 'parts': [{'text': 'Ахметова, ИИН 261120500123, пятые сутки, дата рождения 2026-11-22'}]}],
            'generationConfig': {'responseMimeType': 'application/json', 'maxOutputTokens': 8000}}
    assert (await page.evaluate(SEND, [GEM, body])).startswith('sent:')
    txt = json.dumps((await page.evaluate("()=>window.__sent"))[0]['b'], ensure_ascii=False)
    for bad in ['Ахметов', 'Сидоров', '261120500123', '2026-11-22']:
        assert bad not in txt, (bad, txt)
    assert 'пятые сутки' in txt


async def test_anthropic_dictation_body_redacted_tools_kept(browser, base):
    page, errs = await setup(browser, base)
    tool = await page.evaluate("()=>__neo.tool")
    body = {'model': 'm', 'max_tokens': 4000, 'system': 'Сидоров — пример', 'tools': [tool], 'tool_choice': {'type': 'tool', 'name': 'fill_chart'},
            'messages': [{'role': 'user', 'content': 'Сидоровым занимались, ИИН 261120500123'}]}
    assert (await page.evaluate(SEND, [ANT, body])).startswith('sent:')
    b = (await page.evaluate("()=>window.__sent"))[0]['b']
    txt = json.dumps(b, ensure_ascii=False)
    assert 'Сидоров' not in txt and '261120500123' not in txt and b['tools'] == [tool]


# ревью #17 (P0): разрешённая схема; всё неизвестное — запрос не уходит, сеть не вызывается
BAD = [
    (GEM, {'system_instruction': {'parts': [{'text': 'ИИН 261120500123'}]}, 'contents': [], 'safetySettings': [{'x': 'Ахметова'}]}),   # неизвестное корневое поле
    (GEM, {'contents': [{'role': 'user', 'parts': [{'inline_data': {'mime_type': 'image/jpeg', 'data': 'AAAA'}, 'text': 'Ахметова'}]}]}),   # текст рядом с картинкой
    (GEM, {'contents': [{'role': 'user', 'parts': [{'inline_data': {'mime_type': 'application/pdf', 'data': 'AAAA'}}]}]}),
    (GEM, {'contents': [{'role': 'user', 'parts': [{'functionCall': {'args': {'n': 'Ахметова'}}}]}]}),
    (GEM, {'contents': 'Ахметова'}),
    (GEM, {'contents': [{'role': 'user', 'parts': [{'text': 5}]}]}),
    (ANT, {'model': 'm', 'max_tokens': 1, 'messages': [], 'metadata': {'user_id': 'Ахметова'}}),
    (ANT, {'model': 'm', 'max_tokens': 1, 'messages': [{'role': 'user', 'content': [{'type': 'document', 'source': {}}]}]}),
    (ANT, {'model': 'm', 'max_tokens': 1, 'messages': [{'role': 'user', 'content': [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': 'AA'}, 'text': 'Ахметова'}]}]}),
    (ANT, {'model': 'm', 'max_tokens': 1, 'tools': [{'name': 'x', 'description': 'Ахметова'}], 'messages': []}),
    (ANT, {'model': 'm', 'max_tokens': 1, 'messages': [{'role': 'system', 'content': 'x'}]}),
]


@pytest.mark.parametrize('url,body', BAD)
async def test_unknown_fields_or_structures_blocked_before_network(browser, base, url, body):
    page, errs = await setup(browser, base)
    r = await page.evaluate(SEND, [url, body])
    assert r.startswith('blocked:') and 'не отправлен' in r, r
    assert await page.evaluate("()=>window.__sent.length") == 0
    assert await page.locator('#egsh').count() == 0, 'до запроса подтверждения фото дело не доходит'


async def test_system_instruction_snake_case_redacted(browser, base):
    page, errs = await setup(browser, base)
    body = {'system_instruction': {'parts': [{'text': 'ИИН 261120500123'}]}, 'contents': []}
    assert (await page.evaluate(SEND, [GEM, body])).startswith('sent:')
    assert '261120500123' not in json.dumps((await page.evaluate("()=>window.__sent"))[0]['b'])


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
PHOTO_ANT = {'model': 'm', 'max_tokens': 2000, 'messages': [{'role': 'user', 'content': [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': 'AAAA'}}, {'type': 'text', 'text': 'Ахметова'}]}]}


async def test_anthropic_photo_cancel_no_network(browser, base):
    page, errs = await setup(browser, base)
    p = asyncio.ensure_future(page.evaluate(SEND, [ANT, PHOTO_ANT]))
    await page.wait_for_selector('#egsh #egCancel'); await page.click('#egCancel')
    assert (await p).startswith('blocked:Фото не отправлено')
    assert await page.evaluate("()=>window.__sent.length") == 0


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


@pytest.mark.parametrize('prov,key', [('gemini', 'AIza-synthetic'), ('claude', 'sk-ant-synthetic')])
async def test_real_photo_call_site_passes_schema_and_is_redacted(browser, base, prov, key):
    """Настоящий путь «фото карты» (quick-input.js vision): тело приложения проходит разрешённую схему, текст очищен, фото — после подтверждения."""
    page, errs = await setup(browser, base)
    await page.evaluate("([p,k])=>{ __neo.prov=()=>p; __neo.key=()=>k; }", [prov, key])
    run = asyncio.ensure_future(page.evaluate("""()=>{const k=__neo.kids().find(x=>x.id==='k1');
        return __neoKi({img:['AAAA'], kid:k, date:'2026-11-27', state:null, tab:'day', text:'Ахметова, ИИН 261120500123'}).then(()=>'ok', e=>'err:'+e.message)}"""))
    await page.wait_for_selector('#egsh #egOk'); await page.check('#egOk'); await page.click('#egSend')
    await run   # ответ заглушки пустой — разбор ответа может упасть; важно, что ушло
    sent = await page.evaluate("()=>window.__sent")
    assert len(sent) == 1, sent
    txt = json.dumps(sent[0]['b'], ensure_ascii=False)
    for bad in ['Ахметов', '261120500123', '2026-11-20']:
        assert bad not in txt, (bad, txt[:400])
    assert 'AAAA' in txt
