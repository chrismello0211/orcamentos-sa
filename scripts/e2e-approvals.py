# Valor aprovado (+10%), catálogo de fornecedores com logotipo e Excel.
import json, time
from playwright.sync_api import sync_playwright
BASE = 'http://localhost:8765/?local'
S = '/tmp/shots'
LIST = """Material\tQtd\tUnidade\tValor aprovado
Cimento CP-II 50kg\t10\tsacos\tR$ 330,00
Areia média\t3\tm³\tR$ 360,00
Tinta acrílica branca 18L\t3\tlatas\tR$ 780,00
Fita crepe 48mm\t6\tun\tR$ 45,00"""
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1366, 'height': 900}, locale='pt-BR', accept_downloads=True)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'favicons' not in m.text and 'Failed to load resource' not in m.text else None)
    pg.goto(BASE + '#/novo'); pg.evaluate('localStorage.clear()'); pg.goto(BASE + '#/novo')
    pg.fill('.landing__form input >> nth=0', 'Orçamentos SA')
    pg.fill('.landing__form input >> nth=1', 'Priscila'); pg.click('.landing__form .btn'); pg.wait_for_selector('.empty__title')
    pg.wait_for_selector('.dialog__title'); pg.keyboard.press('Escape'); pg.wait_for_selector('.dialog', state='detached')  # aviso "Seu quadro está pronto"
    pg.click('.empty .btn--primary'); pg.fill('.dialog input.input >> nth=0', 'Orçamento Alinny, reforma'); pg.click('.dialog .segmented__opt >> text=SA'); pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.paste__area'); budget_url = pg.url
    pg.fill('.paste__area', LIST); pg.wait_for_selector('.paste__row')
    print('paste rows:', pg.eval_on_selector_all('.paste__row', "els => els.map(e => [...e.querySelectorAll('input')].map(i => i.type === 'checkbox' ? i.checked : i.value))"))
    print('per toggle:', pg.locator('.paste__per').count())
    pg.screenshot(path=f'{S}/40-paste-values.png')
    pg.click('.dialog__actions .btn--primary'); pg.wait_for_selector('.row >> nth=3')
    # cotações e fornecedores
    pg.evaluate("""() => {
      const B = window.__orcBackend; const parts = location.hash.split('/'); const bid = parts[1]; const base = 'boards/' + bid; const qbase = base + '/budgets/' + parts[3];
      const items = Object.values(window.__orcSession.store.get().items); const now = Date.now();
      const S = [['sL','Leroy Merlin',{freight:0, url:'leroymerlin.com.br', phone:'(11) 4020-5376', leadTime:'2 dias úteis', payment:'Pix ou cartão em 10x', bulk:'yes'}],
                 ['sC','Casa do Construtor',{freight:60, freeShippingFrom:800, discountPct:5, phone:'11 98765-4321', email:'vendas@casadoconstrutor.com.br', address:'Av. Paulista, 1000, São Paulo', leadTime:'1 dia', orderAdvance:'2 dias antes', payment:'Pix com 5% de desconto', bulk:'partial'}],
                 ['sT','Tintas Real',{freight:35}]];
      const ops = S.map(([id,name,ex]) => ({op:'set', path: base + '/suppliers/' + id + 'xxxxxxxxxxxxxxxxx', data:{name, ...ex, createdAt: now, createdBy:'Alinny', updatedAt: now, updatedBy:'Alinny'}}));
      const price = {'Cimento CP-II 50kg':[34.9,32.5,null],'Areia média':[129,118,null],'Tinta acrílica branca 18L':[319.9,299,289.9],'Fita crepe 48mm':[9.9,null,7.8]};
      for (const it of items) { (price[it.name] || []).forEach((v,i) => { if (v == null) return; const sid = S[i][0] + 'xxxxxxxxxxxxxxxxx';
        ops.push({op:'set', path: qbase + '/quotes/' + it.id + '_' + sid, data:{itemId: it.id, supplierId: sid, price: v, availability:'ok', createdAt: now, createdBy:'Fernanda', updatedAt: now, updatedBy:'Fernanda'}}); }); }
      return B.batch(ops);
    }""")
    time.sleep(0.4)
    pg.screenshot(path=f'{S}/41-list-approved.png', full_page=True)
    print('auth filter:', pg.inner_text('.filters'))
    # painel do material com aprovado
    pg.click('.row >> nth=2 >> .row__title'); pg.wait_for_selector('.appr-field'); time.sleep(0.3)
    pg.screenshot(path=f'{S}/42-drawer-approved.png')
    pg.keyboard.press('Escape')
    # catálogo: logotipo por upload
    pg.click('.tab:has-text("Fornecedores")'); pg.wait_for_selector('.scard')
    pg.click('.scard:has-text("Casa do Construtor") .scard__name'); pg.wait_for_selector('.logo-edit')
    pg.set_input_files('.logo-edit input[type=file]', '/tmp/logo-test.png'); time.sleep(0.8)
    pg.screenshot(path=f'{S}/43-supplier-drawer.png')
    pg.keyboard.press('Escape'); time.sleep(0.3)
    pg.screenshot(path=f'{S}/44-catalog.png', full_page=True)
    # onde comprar
    pg.goto(budget_url + '/onde-comprar'); pg.wait_for_selector('.suggest')
    print('suggest:', pg.inner_text('.suggest__title').replace('\n', ' '))
    print('warns:', pg.inner_text('.suggest__warns').replace('\n', ' | ') if pg.locator('.suggest__warns').count() else '-')
    pg.click('text=Usar esta combinação'); time.sleep(0.3)
    if pg.locator('.dialog').count(): pg.click('.dialog__actions .btn--primary'); time.sleep(0.3)
    # força uma escolha acima do limite: tinta na Leroy
    sel = pg.locator('select[aria-label="Loja para Tinta acrílica branca 18L"]')
    sel.select_option(label='Leroy Merlin (R$ 319,90)'); time.sleep(0.4)
    print('authbox:', pg.inner_text('.authbox').replace('\n', ' | ') if pg.locator('.authbox').count() else 'none')
    pg.screenshot(path=f'{S}/45-where-auth.png', full_page=True)
    with pg.expect_download() as dl:
        pg.click('.plan__tools .btn:has-text("Exportar Excel")')
    dl.value.save_as(f'{S}/export2.xlsx')
    # celular: catálogo
    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    state = pg.evaluate('localStorage.getItem("orc-local-db-v1")')
    board = pg.url.split('#/')[1].split('/')[0]
    mp = m.new_page(); mp.goto(BASE + '#/novo')
    mp.evaluate('s => { localStorage.setItem("orc-local-db-v1", s); localStorage.setItem("orc:me", JSON.stringify({name:"Alinny"})); }', state)
    mp.goto(f'{BASE}#/{board}/fornecedores'); mp.wait_for_selector('.scard'); time.sleep(0.4)
    mp.screenshot(path=f'{S}/46-m-catalog.png', full_page=True)
    mp.goto(budget_url); mp.reload(); mp.wait_for_selector('.row'); time.sleep(0.3)
    mp.screenshot(path=f'{S}/47-m-list.png')
    print('errors:', errors or 'none')
    b.close()
