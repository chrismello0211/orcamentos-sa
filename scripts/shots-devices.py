# Capturas em celulares e tablets (modo local), com um quadro de exemplo preenchido.
# Uso: python3 scripts/shots-devices.py [pasta]   (padrão: /tmp/shots/dev)
import os, sys, time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots/dev'
os.makedirs(OUT, exist_ok=True)

DEVICES = {
    'iphone': dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True),
    'android-pequeno': dict(viewport={'width': 360, 'height': 740}, device_scale_factor=2, is_mobile=True, has_touch=True),
    'ipad-retrato': dict(viewport={'width': 820, 'height': 1180}, device_scale_factor=1, is_mobile=True, has_touch=True),
    'ipad-mini-retrato': dict(viewport={'width': 768, 'height': 1024}, device_scale_factor=1, is_mobile=True, has_touch=True),
    'tablet-android': dict(viewport={'width': 800, 'height': 1280}, device_scale_factor=1, is_mobile=True, has_touch=True),
    'ipad-paisagem': dict(viewport={'width': 1180, 'height': 820}, device_scale_factor=1, is_mobile=True, has_touch=True),
    'ipad-mini-paisagem': dict(viewport={'width': 1024, 'height': 768}, device_scale_factor=1, is_mobile=True, has_touch=True),
}
ONLY = os.environ.get('ONLY', '').split(',') if os.environ.get('ONLY') else None

SEED = """async () => {
  const s = window.__orcSession, a = s.actions, st = () => s.store.get();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const L = a.addSupplier({ name: 'Leroy Merlin', freight: 0, phone: '(11) 4020-5376', url: 'leroymerlin.com.br', payment: 'Pix ou cartão em 10x', leadTime: '2 dias úteis', sector: 'Material de construção' });
  const C = a.addSupplier({ name: 'Casa do Construtor', freight: 60, freeShippingFrom: 800, discountPct: 5, phone: '11 98765-4321', sector: 'Material de construção' });
  const T = a.addSupplier({ name: 'Tintas Real', freight: 35, minOrder: 150, sector: 'Pintura' });
  const E = a.addSupplier({ name: 'Elétrica Paulista', freight: 25, sector: 'Elétrica' });
  const items = [
    { name: 'Cimento CP-II 50kg', qty: 10, unit: 'saco', approved: 350, approvedPer: 'total', category: 'Alvenaria' },
    { name: 'Areia média', qty: 3, unit: 'm³', approved: 390, approvedPer: 'total', category: 'Alvenaria' },
    { name: 'Argamassa AC-III 20kg', qty: 15, unit: 'saco', approved: 600, approvedPer: 'total', category: 'Alvenaria' },
    { name: 'Tinta acrílica branca fosca 18L', qty: 3, unit: 'lata', approved: 900, approvedPer: 'total', category: 'Pintura' },
    { name: 'Rolo de lã 23cm', qty: 4, unit: 'un', approved: 25, approvedPer: 'unit', category: 'Pintura' },
    { name: 'Fita crepe 48mm', qty: 6, unit: 'un', approved: 50, approvedPer: 'total', category: 'Pintura' },
    { name: 'Disjuntor bipolar 20A', qty: 4, unit: 'un', approved: 60, approvedPer: 'total', category: 'Elétrica' },
  ];
  const B = a.createBudget({ name: 'Orçamento Priscila, reforma da cozinha', owner: 'Priscila', items });
  a.createBudget({ name: 'Orçamento Alinny, escritório', owner: 'Alinny' });
  a.createBudget({ name: 'Orçamento Laís, depósito', owner: 'Laís' });
  location.hash = '#/' + s.boardId + '/o/' + B;
  for (let i = 0; i < 40 && st().budgetState !== 'ready'; i++) await wait(100);
  await wait(300);
  const prices = {
    'Cimento CP-II 50kg': [[L, 34.9], [C, 32.5]],
    'Areia média': [[L, 129], [C, 118]],
    'Argamassa AC-III 20kg': [[L, 41.9], [C, 38.9]],
    'Tinta acrílica branca fosca 18L': [[L, 349.9], [T, 329.9]],
    'Rolo de lã 23cm': [[L, 24.9], [T, 21.5]],
    'Fita crepe 48mm': [[L, 9.9], [T, 7.8]],
    'Disjuntor bipolar 20A': [[L, 16.9], [E, 12.4]],
  };
  for (const it of Object.values(st().items)) for (const [sid, price] of prices[it.name] || []) a.saveQuote(it.id, sid, { price });
  await wait(300);
  const first = Object.values(st().items).find((i) => i.name.startsWith('Cimento'));
  a.setDecision(first.id, C);
  return B;
}"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    seed = b.new_context(viewport={'width': 1280, 'height': 900}, locale='pt-BR')
    pg = seed.new_page()
    pg.goto(BASE + '#/novo')
    pg.evaluate('localStorage.clear()')
    pg.goto(BASE + '#/novo')
    pg.fill('.landing__form input >> nth=0', 'Orçamentos SA')
    pg.fill('.landing__form input >> nth=1', 'Priscila')
    pg.click('.landing__form .btn')
    pg.wait_for_selector('.empty__title')
    pg.wait_for_selector('.dialog__title')  # aviso "Seu quadro está pronto"
    pg.keyboard.press('Escape')
    pg.wait_for_selector('.dialog', state='detached')
    board = pg.url.split('#/')[1].split('/')[0]
    budget = pg.evaluate(SEED)
    time.sleep(1.8)  # resumo do orçamento
    db = pg.evaluate('localStorage.getItem("orc-local-db-v1")')
    base = f'{BASE}#/{board}'
    errs = []
    for name, opts in DEVICES.items():
        if ONLY and name not in ONLY:
            continue
        ctx = b.new_context(locale='pt-BR', **opts)
        d = ctx.new_page()
        d.on('pageerror', lambda e: errs.append(f'{name}: {e}'))
        d.goto(BASE + '#/novo')
        d.evaluate('([db]) => { localStorage.setItem("orc-local-db-v1", db); localStorage.setItem("orc:me", JSON.stringify({ name: "Priscila" })); localStorage.setItem("orc:howto", "1"); }', [db])
        shots = [
            ('1-orcamentos', base, '.bcard'),
            ('2-materiais', f'{base}/o/{budget}', '.row'),
            ('3-onde-comprar', f'{base}/o/{budget}/onde-comprar', '.suggest, .plan'),
            ('4-lista-geral', f'{base}/materiais', '.grow'),
            ('5-fornecedores', f'{base}/fornecedores', '.scard'),
        ]
        for label, url, sel in shots:
            d.goto(url)
            d.wait_for_selector(sel)
            time.sleep(0.4)
            d.screenshot(path=f'{OUT}/{name}-{label}.png')
        # mapa (planilha)
        d.goto(f'{base}/o/{budget}')
        d.wait_for_selector('.row')
        if d.locator('button:has-text("Mapa")').count():
            d.click('button:has-text("Mapa")', timeout=5000)
            time.sleep(0.4)
            d.screenshot(path=f'{OUT}/{name}-6-mapa.png')
            d.click('button:has-text("Lista")')
        # painel do material
        d.click('.row >> nth=0 >> .row__title')
        d.wait_for_selector('.drawer')
        time.sleep(0.4)
        d.screenshot(path=f'{OUT}/{name}-7-painel.png')
        ctx.close()
    print('erros:', errs or 'nenhum')
    b.close()
