"""Шифрование файла резервной копии (Issue #3, P0: незашифрованный экспорт медданных не допускается). Синтетические данные."""
import json, pytest
from harness import open_app, kid
from test_storage_v1 import B, NOW, INCOMING, backup, state

pytestmark = pytest.mark.asyncio
PASS = 'синтетика-2026'


async def test_roundtrip_and_ciphertext_has_no_plaintext(browser, base):
    page, errs, _ = await open_app(browser, base, B, now=NOW)
    r = await page.evaluate("""async (p)=>{const S=window.__neoStore, b=await S.buildBackup(), e=await S.encrypt(b,p), d=await S.decrypt(e,p);
        return {b, e, d, isEnc:S.isEnc(e), plainIsEnc:S.isEnc(b)}}""", PASS)
    assert r['isEnc'] and not r['plainIsEnc']
    assert r['d'] == {'ok': True, 'text': r['b']}
    for leak in ['Кувез', 'kids', '1500', '"payload"']:
        assert leak not in r['e'], leak
    f = json.loads(r['e']); assert f['alg'] == 'AES-GCM-256' and f['kdf']['iter'] >= 100000 and len(f['iv']) == 16
    assert errs == []


@pytest.mark.parametrize('pw', ['', 'short7!', None])
async def test_weak_password_refused(browser, base, pw):
    page, errs, _ = await open_app(browser, base, B, now=NOW)
    r = await page.evaluate("async (p)=>window.__neoStore.encrypt('x', p).then(()=>'ok', e=>e.message)", pw)
    assert r == 'weak_password'


async def test_wrong_password_and_tamper_rejected(browser, base):
    page, errs, _ = await open_app(browser, base, B, now=NOW)
    r = await page.evaluate("""async (p)=>{const S=window.__neoStore, e=await S.encrypt('{"a":1}',p), f=JSON.parse(e);
        const ct=atob(f.ct); f.ct=btoa(String.fromCharCode(ct.charCodeAt(0)^1)+ct.slice(1));
        return [await S.decrypt(e,'неверный-пароль'), await S.decrypt(JSON.stringify(f),p), await S.decrypt(e,''), await S.decrypt('{"v":2}',p)]}""", PASS)
    assert [x['reason'] for x in r] == ['wrong_password_or_corrupt', 'wrong_password_or_corrupt', 'password_required', 'not_encrypted_backup']


async def test_ui_save_requires_password_and_writes_encrypted_file(browser, base):
    page, errs, _ = await open_app(browser, base, B, now=NOW, hash='#pset')
    await page.wait_for_selector('#bkSave')
    await page.click('#bkSave')
    assert 'не сохраняется' in await page.inner_text('#bkMsg')
    await page.fill('#bkPass', PASS)
    async with page.expect_download() as dl:
        await page.click('#bkSave')
    text = open(await (await dl.value).path(), encoding='utf-8').read()
    assert json.loads(text)['enc'] == 'neo-pro-enc' and 'Кувез' not in text
    assert 'зашифрованном' in await page.inner_text('#bkMsg')
    assert errs == []


async def test_ui_restore_encrypted_file(browser, base):
    page, errs, _ = await open_app(browser, base, B, now=NOW, hash='#pset')
    await page.wait_for_selector('#bkLoad', state='attached')
    enc = await page.evaluate("([t,p])=>window.__neoStore.encrypt(t,p)", [backup(INCOMING), PASS])
    before = await state(page)
    f = {'name': 'copy.json', 'mimeType': 'application/json', 'buffer': enc.encode()}
    # без пароля
    await page.set_input_files('#bkLoad', files=[f]); await page.wait_for_function("()=>!document.querySelector('#bkMsg').hidden")
    assert 'введите пароль' in await page.inner_text('#bkMsg')
    # неверный пароль — база не меняется
    await page.fill('#bkPass', 'неверный-пароль'); await page.set_input_files('#bkLoad', files=[f])
    await page.wait_for_function("()=>document.querySelector('#bkMsg').textContent.includes('Неверный пароль')")
    assert (await state(page))['sha'] == before['sha']
    # верный пароль — восстановлено
    await page.fill('#bkPass', PASS); await page.set_input_files('#bkLoad', files=[f])
    await page.wait_for_function("()=>document.querySelector('#bkMsg').textContent.includes('Добавлено детей: 1')")
    assert {k['id'] for k in (await state(page))['kids']} == {'b1', 'b2', 'c1'}
    assert errs == []


async def test_ui_legacy_plain_backup_still_restorable(browser, base):
    page, errs, _ = await open_app(browser, base, B, now=NOW, hash='#pset')
    await page.wait_for_selector('#bkLoad', state='attached')
    await page.set_input_files('#bkLoad', files=[{'name': 'old.json', 'mimeType': 'application/json', 'buffer': backup(INCOMING).encode()}])
    await page.wait_for_function("()=>document.querySelector('#bkMsg').textContent.includes('Добавлено детей: 1')")
    assert errs == []
