# Avalia a leitura de verdade (Gemini pelo Firebase AI Logic) com documentos de exemplo.
# Precisa de um token de depuração do App Check cadastrado no console do Firebase.
# Uso: APPCHECK_DEBUG=<token> python3 scripts/ai-eval.py [arquivo ...]
#      AI_MODEL=gemini-3.8-flash AI_THINK=MEDIUM ... para comparar modelos
# Os documentos de exemplo têm dados pessoais: ficam fora do repositório (pasta /tmp/samples).
import json, os, sys, time
from playwright.sync_api import sync_playwright

TOKEN = os.environ.get('APPCHECK_DEBUG')
if not TOKEN:
    sys.exit('defina APPCHECK_DEBUG com o token de depuração do App Check')
BASE = os.environ.get('BASE', 'http://localhost:8765/?local')
OUT = '/tmp/ai-eval'
os.makedirs(OUT, exist_ok=True)
files = sys.argv[1:] or sorted(os.path.join('/tmp/samples', f) for f in os.listdir('/tmp/samples'))

LIST = "\n".join([
    "Tijolo cerâmico 8 furos\t1000\tun",
    "Areia média\t3\tm³",
    "Cimento CP II 50 kg\t10\tsaco",
    "Coluna armada 7x17 3/8\t3\tun",
    "Brita 1\t2\tm³",
    "Eucalipto tratado 14 a 16 cm, 7 m\t20\tun",
    "Gravador NVR 16 canais\t1\tun",
    "Câmera IP bullet\t2\tun",
    "Conversor de mídia gigabit monomodo\t2\tun",
    "Patch cord cat6 1,5 m\t5\tun",
    "Caixa de passagem para câmera\t2\tun",
    "Quadro de avisos triplo\t1\tun",
    "Armário para depósito\t1\tun",
])

INIT = f"""
self.FIREBASE_APPCHECK_DEBUG_TOKEN = {json.dumps(TOKEN)};
window.__orcKeepRaw = true;
try {{
  {"localStorage.setItem('orc:ai-model', " + json.dumps(os.environ['AI_MODEL']) + ");" if os.environ.get('AI_MODEL') else "localStorage.removeItem('orc:ai-model');"}
  {"localStorage.setItem('orc:ai-think', " + json.dumps(os.environ['AI_THINK']) + ");" if os.environ.get('AI_THINK') else "localStorage.removeItem('orc:ai-think');"}
}} catch (e) {{}}
"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 920}, locale='pt-BR')
    ctx.add_init_script(INIT)
    pg = ctx.new_page()
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.goto(BASE + '#/novo')
    pg.fill('.landing__form input >> nth=0', 'Avaliação da leitura')
    pg.fill('.landing__form input >> nth=1', 'Teste')
    pg.click('.landing__form .btn')
    pg.wait_for_selector('.dialog__title')
    time.sleep(0.3)
    pg.keyboard.press('Escape')
    pg.wait_for_selector('.dialog', state='detached')
    pg.click('.empty .btn--primary')
    pg.fill('.dialog input.input >> nth=0', 'Avaliação')
    pg.click('.dialog .segmented__opt >> text=SA')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.paste__area')
    pg.fill('.paste__area', LIST)
    pg.wait_for_selector('.paste__row')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    for f in files:
        name = os.path.splitext(os.path.basename(f))[0]
        pg.evaluate('window.__orcLastRaw = null')
        pg.click('.bhead__read')
        pg.wait_for_selector('.imp-drop')
        t0 = time.time()
        pg.set_input_files('.imp-drop input[type=file]', f)
        pg.wait_for_selector('.imp-review, .imp-error', timeout=200000)
        dt = time.time() - t0
        if pg.locator('.imp-error').count():
            print(f'== {name}: ERRO em {dt:.1f}s:', pg.inner_text('.imp-error').replace('\n', ' | '))
            print('   console:', logs[-5:])
            pg.click('.imp__bar .icon-btn')
            continue
        raw = pg.evaluate('window.__orcLastRaw')
        json.dump(raw, open(f'{OUT}/{name}.json', 'w'), ensure_ascii=False, indent=1)
        meta = raw.get('meta') or {}
        usage = meta.get('usage') or {}
        print(f"== {name}: {dt:.1f}s modelo={meta.get('model')} tokens entrada={usage.get('promptTokenCount')} saída={usage.get('candidatesTokenCount')} raciocínio={usage.get('thoughtsTokenCount')}")
        r = raw['raw']
        sp = r.get('supplier') or {}
        print('   loja:', sp.get('name'), '|', sp.get('cnpj'), '|', sp.get('phone'), '|', sp.get('seller'), '| cliente:', (r.get('customer') or {}).get('name'))
        print('   doc:', r.get('docType'), r.get('number'), r.get('date'), 'validade', r.get('validUntil'), r.get('validityDays'), '| pag.', r.get('payment'), '| entrega', r.get('delivery'))
        for it in r.get('items') or []:
            print(f"   - [{it.get('kind')}] {it.get('desc')} | {it.get('qty')} {it.get('unit')} × {it.get('unitPrice')} = {it.get('total')} | liga: {it.get('itemId')} ({it.get('matchConfidence')}) {it.get('matchNote') or ''}")
        print('   totais: sub', r.get('subtotal'), 'desc', r.get('discount'), 'frete', r.get('freight'), 'outros', r.get('otherCosts'), 'total', r.get('total'))
        if r.get('warnings'):
            print('   avisos:', r.get('warnings'))
        print('   resumo na tela:', pg.inner_text('.imp-readsum').replace('\n', ' | ') if pg.locator('.imp-readsum').count() else '-')
        print('   loja na tela:', pg.eval_on_selector('.imp-sup__select', 'e => e.selectedOptions[0].textContent'))
        maps = pg.eval_on_selector_all('.iline', "els => els.map(e => { const s = e.querySelector('.iline__select'); return (e.querySelector('.iline__desc')||{}).value + ' -> ' + (s ? s.selectedOptions[0].textContent : '') })")
        for m in maps:
            print('     ', m)
        print('   total na tela:', pg.inner_text('.imp-totals__total').replace('\n', ' '))
        pg.screenshot(path=f'{OUT}/{name}.png')
        pg.click('.imp__bar .icon-btn')
        if pg.locator('.dialog__actions .btn--danger').count():
            pg.click('.dialog__actions .btn--danger')
        pg.wait_for_selector('.imp', state='detached')
    b.close()
