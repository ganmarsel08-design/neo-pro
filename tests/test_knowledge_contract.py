"""knowledge-contract-v1: схема, валидатор, сценарии G6–G10 из присланного контракта (синтетические, только структура).
Клинические правила НЕ исполняются и не включаются: advisory-only, candidate_rule, pending_expert, blocking=false.
G1–G5 (22 сценария) в присланный файл не вошли — они не реализованы и не домысливаются."""
import copy, json, subprocess, sys
from pathlib import Path
import pytest
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'tools'))
import validate_knowledge as vk

ROOT = Path(__file__).resolve().parent.parent
CONTRACT = json.load(open(ROOT / 'knowledge/audit-v3-v4.contract.json', encoding='utf-8'))
SCHEMA = json.load(open(ROOT / 'knowledge/knowledge-contract-v1.schema.json', encoding='utf-8'))
PROTO = ROOT / 'data/protocols.json'
BASE = ROOT / 'knowledge/known-findings.json'


def codes(c):
    E, W, _ = vk.validate(c, SCHEMA, PROTO); return sorted({e['code'] for e in E})


def mut(fn):
    c = copy.deepcopy(CONTRACT); fn(c); return c


# ---- исходный файл ----
def test_report_clean_except_acknowledged():
    rep = vk.run(ROOT / 'knowledge/audit-v3-v4.contract.json', ROOT / 'knowledge/knowledge-contract-v1.schema.json', PROTO, BASE)
    assert rep['errors'] == [], rep['errors']
    assert rep['stale_baseline'] == []
    assert [(a['code'], a['where']) for a in rep['acknowledged']] == [('DOSE_NO_WEIGHT_TIME', 'G7-CMV-PRETERM-OFFLABEL')]
    assert rep['stats']['recommendations'] == 10 and rep['stats']['protocols_covered'] == 29


def test_known_gaps_are_visible_not_hidden():
    rep = vk.run(ROOT / 'knowledge/audit-v3-v4.contract.json', ROOT / 'knowledge/knowledge-contract-v1.schema.json', PROTO, BASE)
    w = {x['code'] for x in rep['warnings']}
    assert 'TEST_COUNT' in w and 'CONFLICT_REGISTRY_ABSENT' in w   # 20 из 42; реестр конфликтов не передан


def test_29_protocols_not_modified():
    r = subprocess.run([sys.executable, 'tests/hash_protocols.py', 'data/protocols.json'], cwd=ROOT, capture_output=True, text=True)
    want = (ROOT / 'tests/protocols.sha256').read_text().split()[0]
    assert want in r.stdout and CONTRACT['protocols_29_modified'] is False


def test_all_statuses_candidate_pending_advisory():
    for r in CONTRACT['recommendations']:
        assert r['regulatory_status'] == 'candidate_rule' and r['approval']['status'] == 'pending_expert' and r['approval']['advisory_only'] is True
        assert all(not r['approval'][k] for k in ('reviewer', 'date', 'decision_ref'))
        assert all(w['blocking'] is False and w['review_status'] == 'pending_expert' for w in r['safety_warnings'])


def test_unique_ids_and_complete_coverage():
    ids = [r['recommendation_id'] for r in CONTRACT['recommendations']]; assert len(ids) == len(set(ids))
    t = [x['id'] for x in CONTRACT['synthetic_tests']]; assert len(t) == len(set(t)) == 20
    a = [c for k, v in CONTRACT['protocols_coverage'].items() if k.startswith('audited') for c in v]; assert len(a) == len(set(a)) == 29


def test_national_and_international_sources_separated():
    for r in CONTRACT['recommendations']:
        kz = {s['jurisdiction'] == 'KZ' for s in r['sources']}
        assert kz == ({True} if r['source_type'] == 'national_protocol' else {False}), r['recommendation_id']


# ---- 20 сценариев G6–G10 (структура: есть правило группы, группа совпадает, нет дублей) ----
@pytest.mark.parametrize('t', CONTRACT['synthetic_tests'], ids=lambda t: t['id'])
def test_scenario_registered(t):
    groups = {r['recommendation_id'].split('-')[0] for r in CONTRACT['recommendations']}
    assert t['group'] in groups and t['id'].split('-')[1] == t['group'] and len(t['assertion']) > 10


# ---- валидатор ловит порчу (негативные случаи) ----
def test_neg_active_hard_block():
    assert 'HARD_BLOCK_ACTIVE' in codes(mut(lambda c: c['recommendations'][0]['safety_warnings'][0].__setitem__('blocking', True)))

def test_neg_approved_without_decision():
    assert 'STATUS' in codes(mut(lambda c: c['recommendations'][0]['approval'].__setitem__('status', 'approved')))

def test_neg_advisory_false():
    assert 'STATUS' in codes(mut(lambda c: c['recommendations'][1]['approval'].__setitem__('advisory_only', False)))

def test_neg_regulatory_status_active():
    assert 'STATUS' in codes(mut(lambda c: c['recommendations'][2].__setitem__('regulatory_status', 'approved_rule')))

def test_neg_duplicate_recommendation_id():
    assert 'DUP_ID' in codes(mut(lambda c: c['recommendations'][1].__setitem__('recommendation_id', c['recommendations'][0]['recommendation_id'])))

def test_neg_duplicate_test_id():
    assert 'DUP_ID' in codes(mut(lambda c: c['synthetic_tests'][1].__setitem__('id', c['synthetic_tests'][0]['id'])))

def test_neg_duplicate_test_assertion():
    assert 'TEST_DUPLICATE' in codes(mut(lambda c: c['synthetic_tests'][1].__setitem__('assertion', c['synthetic_tests'][0]['assertion'].upper())))

def test_neg_unknown_card():
    assert 'CARD_UNKNOWN' in codes(mut(lambda c: c['recommendations'][0].__setitem__('card_id', 'kz-no-such-card')))

def test_neg_protocol_missing_from_local_db():
    assert 'COVERAGE_UNKNOWN_PROTOCOL' in codes(mut(lambda c: c['protocols_coverage']['audited_v4'].__setitem__(0, 'poroki-razvitiya-diafragmy-x')))

def test_neg_coverage_not_29():
    assert 'COVERAGE_COUNT' in codes(mut(lambda c: c['protocols_coverage']['audited_v4'].pop()))

def test_neg_protocols_modified_flag():
    assert 'SCHEMA' in codes(mut(lambda c: c.__setitem__('protocols_29_modified', True)))

def test_neg_bad_sha():
    assert 'SCHEMA' in codes(mut(lambda c: c.__setitem__('base_commit_sha', '04b0d80')))

def test_neg_source_without_doi_and_url():
    def f(c): s = c['recommendations'][0]['sources'][0]; s['doi'] = None; s['source_url'] = None
    assert 'SCHEMA' in codes(mut(f))

def test_neg_bad_doi():
    assert 'SCHEMA' in codes(mut(lambda c: c['recommendations'][0]['sources'][0].__setitem__('doi', 'not-a-doi')))

def test_neg_source_version_after_verified():
    assert 'SOURCE_DATE' in codes(mut(lambda c: c['recommendations'][0]['sources'][0].__setitem__('version_date', '2027-01-01')))

def test_neg_kz_source_in_non_national_rule():
    assert 'SOURCE_KIND' in codes(mut(lambda c: c['recommendations'][0]['sources'][0].__setitem__('jurisdiction', 'KZ')))

def test_neg_international_source_in_national_rule():
    assert 'SOURCE_KIND' in codes(mut(lambda c: c['recommendations'][1]['sources'][0].__setitem__('jurisdiction', 'International')))

def test_neg_per_kg_dose_without_weight():
    def f(c): c['recommendations'][0]['dose_guard']['required_inputs'] = ['ga_weeks']
    assert 'DOSE_NO_WEIGHT' in codes(mut(f))

def test_neg_per_kg_dose_without_weight_time():
    def f(c): ri = c['recommendations'][0]['dose_guard']['required_inputs']; ri.remove('weight_measured_at')
    assert 'DOSE_NO_WEIGHT_TIME' in codes(mut(f))

def test_neg_supersedes_without_redirect():
    def f(c): del c['recommendations'][1]['dose_guard']['redirect_to']
    assert 'SUPERSEDES_NO_REDIRECT' in codes(mut(f))

def test_neg_conflict_from_other_group():
    assert 'CONFLICT_GROUP' in codes(mut(lambda c: c['recommendations'][0]['conflicts'].append('G7-X-01')))

def test_neg_group_without_tests():
    def f(c): c['synthetic_tests'] = [t for t in c['synthetic_tests'] if t['group'] != 'G10']
    assert 'GROUP_NO_TEST' in codes(mut(f))

def test_neg_test_without_rule_group():
    def f(c): c['synthetic_tests'].append({'id': 'TEST-G99-01', 'group': 'G99', 'assertion': 'произвольная проверка без правила'})
    assert 'TEST_NO_RULE' in codes(mut(f))


# ---- ревью #15: типизированная основа дозы, integrity против readiness, трассировка ----
OV = vk.load_overlay()


def ocodes(c, ov):
    E, W, _ = vk.validate(c, SCHEMA, PROTO, ov); return sorted({e['code'] for e in E})


@pytest.mark.parametrize('newkey', ['dose_mgkg', 'dose_mg_per_g', 'dose', 'valganciclovir_dose_q12h'])
def test_neg_renamed_dose_key_is_untyped_not_silently_passed(newkey):
    """Переименование ключа больше не обходит проверку массы: нетипизированное поле — ошибка."""
    def f(c):
        dr = c['recommendations'][4]['dose_guard']['dose_rules']; dr[newkey] = dr.pop('valganciclovir_po_mg_kg_q12h')
    assert 'DOSE_BASIS_UNKNOWN' in codes(mut(f))


def test_neg_mass_field_typed_as_fixed_is_mismatch():
    ov = copy.deepcopy(OV); ov['dose_basis']['G6-ENT-VITD-CEILING']['iron_mg_kg_day'] = {'basis': 'fixed_max_dose', 'unit': 'mg/day'}
    assert 'DOSE_BASIS_MISMATCH' in ocodes(CONTRACT, ov)


def test_neg_unknown_basis_value():
    ov = copy.deepcopy(OV); ov['dose_basis']['G8-ROP-RANIBIZUMAB-CAP']['max_injections_6m'] = {'basis': 'whatever', 'unit': 'n'}
    assert 'DOSE_BASIS_UNKNOWN' in ocodes(CONTRACT, ov)


def test_neg_mass_basis_requires_measured_weight_even_without_kg_in_name():
    """Основа из типизации: поле без «kg» в имени, типизированное как доза на массу, требует массу и время измерения."""
    def f(c):
        r = c['recommendations'][5]; r['dose_guard']['required_inputs'] = ['ga_weeks']   # ROP: нет массы
    ov = copy.deepcopy(OV); ov['dose_basis']['G8-ROP-RANIBIZUMAB-CAP']['max_injections_6m'] = {'basis': 'mass_based_dose', 'unit': 'mg/kg'}
    assert {'DOSE_NO_WEIGHT', 'DOSE_NO_WEIGHT_TIME'} <= set(ocodes(mut(f), ov))


def test_neg_overlay_types_missing_field():
    ov = copy.deepcopy(OV); ov['dose_basis']['G10-HA-CKRT-SCAVENGERS']['ghost_field'] = {'basis': 'lab_threshold', 'unit': 'umol/L'}
    assert 'DOSE_BASIS_STALE' in ocodes(CONTRACT, ov)


def test_changed_defect_does_not_inherit_acknowledgement(tmp_path):
    """Подтверждение привязано к коду, месту и тексту: изменённый дефект при том же code/where — новая ошибка."""
    b = json.load(open(BASE, encoding='utf-8')); b[0]['message'] = b[0]['message'].replace('ganciclovir_iv_mg_kg_q12h', 'другое_поле')
    p = tmp_path / 'kf.json'; p.write_text(json.dumps(b, ensure_ascii=False), encoding='utf-8')
    rep = vk.run(ROOT / 'knowledge/audit-v3-v4.contract.json', ROOT / 'knowledge/knowledge-contract-v1.schema.json', PROTO, p)
    assert [e['code'] for e in rep['errors']] == ['DOSE_NO_WEIGHT_TIME'] and rep['acknowledged'] == [] and len(rep['stale_baseline']) == 1
    assert vk.exit_code(rep, 'integrity') == 1


def test_integrity_passes_but_readiness_fails_on_original():
    py = sys.executable
    r1 = subprocess.run([py, 'tools/validate_knowledge.py'], cwd=ROOT, capture_output=True, text=True)
    r2 = subprocess.run([py, 'tools/validate_knowledge.py', '--readiness'], cwd=ROOT, capture_output=True, text=True)
    assert r1.returncode == 0, r1.stdout[-2000:] + r1.stderr
    assert r2.returncode == 1, 'клиническая готовность не может быть зелёной при известном дефекте и неполном пакете'
    rep = json.loads(r1.stdout)
    assert rep['readiness']['status'] == 'incomplete'
    b = {x['code'] for x in json.loads(r2.stdout)['readiness']['blockers']}
    assert {'SAFETY_DOSE_NO_WEIGHT_TIME', 'SCENARIOS_INCOMPLETE', 'CONFLICTS_UNRESOLVED', 'TRACE_UNRESOLVED', 'NOT_APPROVED', 'OVERLAY_REQUIREMENT_NOT_IN_SOURCE'} <= b, b


def test_trace_map_explicit_and_unresolved_listed():
    rep = vk.run(ROOT / 'knowledge/audit-v3-v4.contract.json', ROOT / 'knowledge/knowledge-contract-v1.schema.json', PROTO, BASE)
    unres = sorted(w['where'] for w in rep['warnings'] if w['code'] == 'TEST_MAP_UNRESOLVED')
    assert unres == ['TEST-G7-03', 'TEST-G8-02', 'TEST-G8-05', 'TEST-G9-03'], unres
    assert set(OV['test_map']) == {t['id'] for t in CONTRACT['synthetic_tests']}


def test_neg_test_without_mapping():
    ov = copy.deepcopy(OV); del ov['test_map']['TEST-G6-02']
    assert 'TEST_UNMAPPED' in ocodes(CONTRACT, ov)


def test_neg_mapping_to_other_group_or_foreign_conflict():
    ov = copy.deepcopy(OV); ov['test_map']['TEST-G6-02'] = {'status': 'mapped', 'recommendation_id': 'G7-VKDB-ELBW-DOSE'}
    assert 'TEST_MAP_UNKNOWN' in ocodes(CONTRACT, ov)
    ov = copy.deepcopy(OV); ov['test_map']['TEST-G6-01']['conflict_id'] = 'G6-RES-01'
    assert 'TEST_MAP_UNKNOWN' in ocodes(CONTRACT, ov)
