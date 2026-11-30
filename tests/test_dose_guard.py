"""Защита расчёта доз (замечание ChatGPT, Issue #3, P0): масса — только текущая, строго числовая; возраст/срок не подставляются.
Синтетические данные. Первоисточники и 29 КП не менялись."""
import re, pytest
from harness import open_app, kid

pytestmark = pytest.mark.asyncio

# Рассчитанная доза в обычном тексте: абсолютное количество (мг, мкг, г, мл, ЕД) или скорость (…/ч), но не «на кг».
# Ревью #12: прежняя проверка искала HTML <b>…мг</b> в простом тексте и пропускала бы утечку.
_AMT = re.compile(r'(?<![\d.,])\d+(?:[.,]\d+)?\s*(?:мкг|мг|г|мл|ЕД|ед)(?:\s*/\s*ч)?(?![а-яА-Я])(?!\s*/\s*(?:кг|л|дл|сут))', re.I)


def computed_doses(text):
    return _AMT.findall(re.sub(r'<[^>]+>', '', text or ''))
K = [kid('r1', 'Ахметов', bd='2026-11-20', ga='32', bw='1500')]


async def doses_for(page, f, kid_id='r1', cid='sep'):
    return await page.evaluate("""([f, kid, cid])=>{
      const X=window.__neoExpress; X.open({kid:kid, f:f, date:'2026-11-27'});
      const E=X.state(); E.f=Object.assign(E.f||{}, f); E.kid=kid; E.date='2026-11-27';
      const e=window.__neoConds.make(cid, ''); e.tact='start';
      const c=X.cctx(E,e); const d=window.__neoConds.by[cid];
      return {w:c.w, dol:c.dol, dol0:c.dol0, ga:c.ga, doses:d.doses(c), text:X.ctext(E,e)};
    }""", [f, kid_id, cid])


@pytest.mark.parametrize('w', ['', None, '0', '-5', 'NaN', 'Infinity', '12abc', '1080 г', '1e999', '--1', '1,2,3'])
async def test_bad_weight_blocks_doses_everywhere(browser, base, w):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': w, 'dol': 5})
    assert r['w'] is None and r['doses'] is None, ('дозы без валидной текущей массы не показываются', r['doses'])
    assert 'мг)' not in r['text'] and 'мг/кг (' not in r['text'], r['text']
    assert '___' in r['text'] and 'масса для расчёта не указана' in r['text'] or 'не указана' in r['text'], 'текст не содержит готовой схемы с дозами'


async def test_birth_weight_not_used_for_doses(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'dol': 5})
    assert r['w'] is None and r['doses'] is None, 'масса при рождении 1500 г не подставляется в дозы'


async def test_valid_current_weight_gives_doses(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1080', 'dol': 5})
    assert r['w'] == 1080 and r['doses'] and any('Бензилпенициллин' in x['n'] for x in r['doses'])
    r = await doses_for(page, {'w': '1080,5', 'dol': 5}); assert r['w'] == 1080.5


async def test_unknown_dol_does_not_pick_age_regimen(browser, base):
    page, errs, _ = await open_app(browser, base, [kid('r2', 'Бекова', bd='', ga='32', bw='1500')], now=(2026, 11, 27, 10, 0))  # дата рождения неизвестна → сутки неизвестны
    r = await doses_for(page, {'w': '1500'}, kid_id='r2')
    assert r['dol'] is None
    names = {x['n']: x for x in r['doses']}
    assert 'мг/кг' not in names['Ампициллин']['t'] and 'укажите сутки жизни' in names['Ампициллин']['t']
    g = names['Гентамицин (КР РФ, по сроку)']
    assert 'мг/кг' not in g['t'] and 'укажите сутки жизни' in g['t']
    # возрастнонезависимые строки остаются
    assert 'мг/кг' in names['Бензилпенициллин']['t']


async def test_known_dol_selects_branch(browser, base):
    # ребёнок без даты рождения: сутки — только введённые врачом (с датой рождения 20.11 введённые 3/9 были бы конфликтом)
    page, errs, _ = await open_app(browser, base, [kid('r5', 'Синтетова', bd='', ga='32', bw='1500')], now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1500', 'dol': 3}, kid_id='r5')
    amp = [x for x in r['doses'] if x['n'] == 'Ампициллин'][0]
    assert '25–50 мг/кг каждые 12 ч' in amp['t']
    r = await doses_for(page, {'w': '1500', 'dol': 9}, kid_id='r5')
    amp = [x for x in r['doses'] if x['n'] == 'Ампициллин'][0]
    assert '50 мг/кг каждые 8 ч' in amp['t']


async def test_ga_garbage_not_accepted(browser, base):
    page, errs, _ = await open_app(browser, base, [kid('r3', 'Дарханова', bd='2026-11-20', ga='32недели?', bw='1500')], now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1500', 'dol': 5}, kid_id='r3')
    assert r['ga'] is None and not [x for x in r['doses'] if 'по сроку' in x['n']]


@pytest.mark.parametrize('cid', ['pda', 'rds', 'sep', 'nec', 'hyp', 'chd'])
@pytest.mark.parametrize('w', ['', '0', '-5', 'Infinity', '12abc'])
async def test_all_cards_no_doses_on_bad_weight(browser, base, cid, w):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    r = await page.evaluate("""([w, cid])=>{
      const X=window.__neoExpress; X.open({kid:'r1', f:{w:w, dol:5}, date:'2026-11-27'});
      const E=X.state(); E.f=Object.assign(E.f||{}, {w:w, dol:5}); E.kid='r1'; E.date='2026-11-27';
      const e=window.__neoConds.make(cid, ''); e.tact='start';
      const c=X.cctx(E,e); const d=window.__neoConds.by[cid];
      let ds=null; try{ ds=d.doses ? d.doses(c) : null }catch(x){ ds='ERR '+x }
      return {w:c.w, ds:ds, text:X.ctext(E,e)};
    }""", [w, cid])
    assert r['w'] is None and not r['ds'], r
    assert computed_doses(r['text']) == [], (computed_doses(r['text']), r['text'])



# ---------- ревью #12: сутки жизни — отдельный валидатор, область применения, чувствительность проверки ----------
def test_computed_doses_detector_catches_leaks():
    """Искусственная утечка в тестовой строке: детектор обязан её найти; дозы «на кг» и лабораторные единицы — нет."""
    leaks = ['бензилпенициллин 25 мг/кг (37,5 мг) каждые 12 ч', 'гентамицин 7.5 мг', 'кофеин 30 мкг', 'инфузия 1,2 мл/ч',
             'инсулин 0,05 ЕД', '<b>12 мг</b>', 'NaCl 15 мл']
    for t in leaks: assert computed_doses(t), t
    for t in ['25 мг/кг каждые 12 ч', '5 мг/кг, вторая доза через 36 ч', 'СРБ 12 мг/л', 'глюкоза 2,1 ммоль/л', 'препараты, дозы и кратность — ___']:
        assert computed_doses(t) == [], t


async def test_detector_sees_real_doses_with_valid_weight(browser, base):
    """Та же проверка на настоящем тексте карточки с валидной массой находит дозы — значит, на невалидной массе она не слепа."""
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1500', 'dol': 8})
    assert computed_doses(r['text']), r['text']


async def test_dol_validator_domain(browser, base):
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    got = await page.evaluate("""()=>[0,'0',1,'1',7,8,28,29,'5.5',5.5,-1,'-1','abc',null,'',' 9 '].map(v=>window.__neoExpress.dolS(v))""")
    assert got == [0, 0, 1, 1, 7, 8, 28, 29, None, None, None, None, None, None, None, 9], got


@pytest.mark.parametrize('dol,expect', [(0, '25–50 мг/кг каждые 12 ч'), (6, '25–50 мг/кг каждые 12 ч'), (7, '50 мг/кг каждые 8 ч'), (27, '50 мг/кг каждые 8 ч')])
async def test_sep_ampicillin_boundaries(browser, base, dol, expect):
    # Ввод — по Дамумед (с 0), режим — по фактическим суткам (с 1): уточнение владельца 30.11.2026. bd 2026-11-20, дата 2026-11-27 → 7-е сутки; берём ребёнка без даты рождения, чтобы проверить введённые сутки
    page, errs, _ = await open_app(browser, base, [kid('r4', 'Синтетов', bd='', ga='32', bw='1500')], now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1500', 'dol': dol}, kid_id='r4')
    amp = [x for x in r['doses'] if x['n'] == 'Ампициллин'][0]
    assert r['dol0'] == dol and r['dol'] == dol + 1 and expect in amp['t'], amp


@pytest.mark.parametrize('dol', [28, 29, 45, '5.5', -3, 'abc'])
async def test_sep_out_of_scope_or_bad_dol_no_regimen(browser, base, dol):
    page, errs, _ = await open_app(browser, base, [kid('r4', 'Синтетов', bd='', ga='32', bw='1500')], now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1500', 'dol': dol}, kid_id='r4')
    names = {x['n']: x for x in r['doses']}
    amp = names['Ампициллин']
    assert 'мг/кг' not in amp['t'] and computed_doses(amp['t']) == [], amp
    assert amp.get('note') in ('вне области применения', 'нужны сутки жизни'), amp
    if isinstance(dol, int) and dol >= 28:  # 28-е по Дамумед = 29-е фактические > 28 — вне области (граница источника не сдвинута)
        assert r['dol0'] == dol and r['dol'] == dol + 1 and 'вне области' in amp['t'] and (str(dol + 1) + '-е фактические') in amp['t']
    else:
        assert r['dol'] is None and 'введены неверно' in amp['t'], amp
        g = names['Гентамицин (КР РФ, по сроку)']
        assert 'мг/кг' not in g['t'], g


async def test_typed_dol_conflicting_with_birth_date(browser, base):
    """bd 2026-11-20, дата 27.11 → 7-е сутки (счёт с 0); врач ввёл 3 — конфликт, режим по возрасту не выбирается."""
    page, errs, _ = await open_app(browser, base, K, now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1500', 'dol': 3})
    assert r['dol'] is None, r
    amp = [x for x in r['doses'] if x['n'] == 'Ампициллин'][0]
    assert 'не совпадают с датой рождения (по дате: 7-е сутки по Дамумед, счёт с 0 = 8-е фактические)' in amp['t'] and 'мг/кг' not in amp['t'], amp
    r = await doses_for(page, {'w': '1500', 'dol': 7})
    assert r['dol0'] == 7 and r['dol'] == 8


async def test_birth_day_is_day_zero(browser, base):
    """Решение владельца 30.11.2026: день рождения = 0-е сутки. Введённый 0 в день рождения — не конфликт."""
    page, errs, _ = await open_app(browser, base, [kid('r6', 'Нулева', bd='2026-11-27', ga='32', bw='1500')], now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1500'}, kid_id='r6')
    assert r['dol0'] == 0 and r['dol'] == 1, r
    r = await doses_for(page, {'w': '1500', 'dol': 0}, kid_id='r6')
    assert r['dol0'] == 0, r
    amp = [x for x in r['doses'] if x['n'] == 'Ампициллин'][0]
    assert '25–50 мг/кг каждые 12 ч' in amp['t'], amp
    r = await doses_for(page, {'w': '1500', 'dol': 1}, kid_id='r6')
    assert r['dol'] is None, 'в день рождения введённые 1-е сутки — конфликт'


async def test_both_counts_shown_and_regimen_uses_actual_day(browser, base):
    """«Дамумед считает с 0, фактически — с 1»: карточка показывает оба числа; гентамицин подписан фактическими сутками."""
    page, errs, _ = await open_app(browser, base, [kid('r7', 'Двоева', bd='2026-11-20', ga='32', bw='1500')], now=(2026, 11, 27, 10, 0))
    r = await doses_for(page, {'w': '1500'}, kid_id='r7')
    assert r['dol0'] == 7 and r['dol'] == 8, r
    g = [x for x in r['doses'] if x['n'] == 'Гентамицин (КР РФ, по сроку)'][0]
    assert '8-е фактические сутки = 7-е по Дамумед' in g['s'], g
