# Teste de ponta a ponta no modo local (?local): cria quadro, cola lista, cota, mapa, lojas, onde comprar, Excel.
import json, time, sys
from playwright.sync_api import sync_playwright, expect
BASE = 'http://localhost:8765/?local'
SHOTS = '/tmp/shots'
errors = []

LIST = """Lista de materiais SA
10 sacos de cimento CP-II 50kg
Areia média - 3 m³
Brita 1: 2 m³
Argamassa AC-III 20kg (15 sc)
Tinta acrílica branca 18L - 3 latas
Rolo de lã 23cm x4
Fita crepe 48mm 6 un
Disjuntor 20A 4 unidades
Cabo flexível 2,5mm 100m"""

def seed_quotes(pg):
    # completa cotações direto no banco local, para ter um cenário rico
    pg.evaluate("""() => {
      const db = JSON.parse(localStorage.getItem('orc-local-db-v1'));
      // (lê o estado atual, completa e grava de volta pelo backend do app)
      const board = Object.keys(db).find(k => /^boards\\/[^/]+$/.test(k));
      const items = Object.keys(db).filter(k => k.startsWith(board + '/items/')).map(k => ({ id: k.split('/').pop(), ...db[k] }));
      const sups = Object.keys(db).filter(k => k.startsWith(board + '/suppliers/')).map(k => ({ id: k.split('/').pop(), ...db[k] }));
      const mk = (name, extra) => { let s = sups.find(x => x.name === name); if (!s) { const id = 'sup' + Math.random().toString(36).slice(2, 12) + 'xxxxxxxxx'; s = { id, name }; db[board + '/suppliers/' + id] = { name, phone: '', url: '', leadTime: '', payment: '', notes: '', freight: null, freeShippingFrom: null, minOrder: null, discountPct: null, createdAt: Date.now(), createdBy: 'Alinny', updatedAt: Date.now(), updatedBy: 'Alinny', ...extra }; } else { Object.assign(db[board + '/suppliers/' + s.id], extra); } return s.id; };
      const L = mk('Leroy Merlin', { freight: 0, phone: '(11) 4020-5376', url: 'leroymerlin.com.br', payment: 'Pix ou cartão em 10x', leadTime: '2 dias úteis' });
      const C = mk('Casa do Construtor', { freight: 60, freeShippingFrom: 800, discountPct: 5, phone: '11 98765-4321', payment: 'Pix com 5% de desconto' });
      const T = mk('Tintas Real', { freight: 35, minOrder: 150 });
      const E = mk('Elétrica Paulista', { freight: 25 });
      const prices = {
        'Cimento CP-II 50kg': [[L, 34.9], [C, 32.5]],
        'Areia média': [[L, 129], [C, 118]],
        'Brita 1': [[L, 139], [C, 126]],
        'Argamassa AC-III 20kg': [[L, 41.9], [C, 38.9]],
        'Tinta acrílica branca 18L': [[L, 319.9], [T, 289.9], [C, 299]],
        'Rolo de lã 23cm': [[L, 24.9], [T, 21.5]],
        'Fita crepe 48mm': [[L, 9.9], [T, 7.8]],
        'Disjuntor 20A': [[L, 16.9], [E, 12.4]],
      };
      const who = ['Alinny', 'Fernanda'];
      let n = 0;
      for (const it of items) {
        const list = prices[it.name]; if (!list) continue;
        for (const [sid, price] of list) {
          const id = it.id + '_' + sid; if (db[board + '/quotes/' + id]) continue;
          db[board + '/quotes/' + id] = { itemId: it.id, supplierId: sid, price, availability: 'ok', url: '', notes: '', createdAt: Date.now() - (n * 3600e3), createdBy: who[n % 2], updatedAt: Date.now() - (n++ * 3600e3), updatedBy: who[n % 2] };
        }
      }
      const ops = Object.entries(db).filter(([k]) => k.startsWith(board)).map(([path, data]) => ({ op: 'set', path, data }));
      window.__orcBackend.batch(ops);
      return n;
    }""")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1366, 'height': 900}, locale='pt-BR', accept_downloads=True)
    pg = ctx.new_page()
    pg.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type in ('error',) else None)
    pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    pg.goto(BASE + '#/novo')
    pg.evaluate('localStorage.clear()')
    pg.goto(BASE + '#/novo')
    pg.fill('.landing__form input >> nth=1', 'Priscila')
    pg.click('.landing__form .btn')
    pg.wait_for_selector('.empty__title')

    # colar lista
    pg.click('text=Colar lista')
    pg.fill('.paste__area', LIST)
    pg.wait_for_selector('.paste__row')
    rows = pg.eval_on_selector_all('.paste__row', "els => els.map(e => [...e.querySelectorAll('input')].map(i => i.type === 'checkbox' ? i.checked : i.value))")
    print('preview:', json.dumps(rows, ensure_ascii=False))
    pg.screenshot(path=f'{SHOTS}/03-paste.png')
    # desmarca a linha de título
    pg.click('.paste__row >> nth=0 >> input[type=checkbox]')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    print('rows:', pg.locator('.row').count())

    # cotação pelo painel
    pg.click('.row >> nth=0 >> .qchip--add')
    pg.wait_for_selector('.drawer')
    pg.fill('.qform input[role=combobox]', 'Leroy Merlin')
    pg.fill('.qform__price input', '34,90')
    pg.click('.qform .btn--primary')
    time.sleep(0.3)
    pg.fill('.qform input[role=combobox]', 'Casa do Construtor')
    pg.fill('.qform__price input', '32,5')
    pg.click('.qform .btn--primary')
    time.sleep(0.4)
    pg.screenshot(path=f'{SHOTS}/04-drawer.png')
    # escolhe a mais barata
    pg.click('.qcard__pick >> nth=0')
    time.sleep(0.3)
    pg.keyboard.press('Escape')
    time.sleep(0.2)

    seed_quotes(pg)
    time.sleep(0.3)
    pg.reload()
    pg.wait_for_selector('.row')
    time.sleep(0.4)
    pg.screenshot(path=f'{SHOTS}/05-list.png', full_page=True)

    # mapa
    pg.click('.segmented__opt:has-text("Mapa")')
    pg.wait_for_selector('.map')
    pg.screenshot(path=f'{SHOTS}/06-map.png')
    # edita a célula do Cabo (última linha) na primeira loja
    last = pg.locator('.map tbody tr').last
    last.locator('.map__btn').first.click()
    pg.keyboard.type('389,90')
    pg.keyboard.press('Tab')
    time.sleep(0.2)
    pg.keyboard.type('412')
    pg.keyboard.press('Enter')
    time.sleep(0.4)
    txt = last.inner_text()
    print('map last row:', txt.replace('\n', ' | '))
    pg.screenshot(path=f'{SHOTS}/07-map-edited.png')
    pg.click('.segmented__opt:has-text("Lista")')

    # fornecedores
    pg.click('.tab:has-text("Fornecedores")')
    pg.wait_for_selector('.scard')
    pg.screenshot(path=f'{SHOTS}/08-suppliers.png', full_page=True)
    pg.click('.scard >> nth=0 >> .scard__name')
    pg.wait_for_selector('.drawer--supplier')
    time.sleep(0.3)
    pg.screenshot(path=f'{SHOTS}/09-supplier-drawer.png')
    pg.keyboard.press('Escape')

    # onde comprar
    pg.click('.tab:has-text("Onde comprar")')
    pg.wait_for_selector('.suggest')
    time.sleep(0.3)
    pg.screenshot(path=f'{SHOTS}/10-where.png', full_page=True)
    print('suggest:', pg.inner_text('.suggest__title'))
    print('bars:', pg.eval_on_selector_all('.bar', 'els => els.map(e => e.innerText.replace(/\\n/g, " | "))'))
    pg.click('text=Usar esta combinação')
    time.sleep(0.2)
    if pg.locator('.dialog').count():
        pg.click('.dialog__actions .btn--primary')
    time.sleep(0.6)
    pg.screenshot(path=f'{SHOTS}/11-where-applied.png', full_page=True)
    print('plan total:', pg.inner_text('.plan__total strong'))

    # Excel
    with pg.expect_download() as dl:
        pg.click('.plan__tools .btn:has-text("Exportar Excel")')
    d = dl.value
    path = '/tmp/shots/export.xlsx'
    d.save_as(path)
    print('download:', d.suggested_filename)

    # celular
    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    state = pg.evaluate('JSON.stringify(localStorage)')
    mp = m.new_page()
    mp.on('pageerror', lambda e: errors.append(f'mobile pageerror: {e}'))
    mp.goto(BASE + '#/novo')
    mp.evaluate('s => { const o = JSON.parse(s); for (const k in o) localStorage.setItem(k, o[k]); }', state)
    board = pg.url.split('#/')[1].split('/')[0]
    mp.goto(f'{BASE}#/{board}')
    mp.wait_for_selector('.row')
    time.sleep(0.3)
    mp.screenshot(path=f'{SHOTS}/12-m-list.png')
    mp.click('.row >> nth=4 >> .row__title')
    mp.wait_for_selector('.drawer')
    time.sleep(0.4)
    mp.screenshot(path=f'{SHOTS}/13-m-drawer.png')
    mp.keyboard.press('Escape')
    mp.goto(f'{BASE}#/{board}/onde-comprar')
    mp.wait_for_selector('.suggest')
    time.sleep(0.3)
    mp.screenshot(path=f'{SHOTS}/14-m-where.png', full_page=True)
    mp.goto(f'{BASE}#/{board}/fornecedores')
    mp.wait_for_selector('.scard')
    mp.screenshot(path=f'{SHOTS}/15-m-suppliers.png', full_page=True)
    print('errors:', '\n'.join(errors) or 'none')
    b.close()
