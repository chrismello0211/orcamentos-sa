# Teste de ponta a ponta (modo local): orçamentos com nome, lista geral, colar com cabeçalho,
# loja escolhida, fornecedores com dimensão/setor, exportações e migração do formato antigo.
import json, time, os
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
SHOTS = '/tmp/shots/b'
os.makedirs(SHOTS, exist_ok=True)
errors = []

# Linhas copiadas do Excel (com cabeçalho e coluna de índice)
EXCEL = "\n".join([
    "Item\tDescrição\tQtd\tUnid.\tValor aprovado",
    "1\tCimento CP-II 50kg\t10\tsc\tR$ 350,00",
    "2\tAreia média\t3\tm³\tR$ 390,00",
    "3\tArgamassa AC-III 20kg\t15\tsc\tR$ 600,00",
    "4\tTinta acrílica branca 18L\t3\tlata\tR$ 900,00",
    "5\tFita crepe 48mm\t6\tun\tR$ 50,00",
    "\tTOTAL\t\t\tR$ 2.290,00",
])

PRICES = {
    'Cimento CP-II 50kg': [('Leroy Merlin', 34.9), ('Casa do Construtor', 32.5)],
    'Areia média': [('Leroy Merlin', 129), ('Casa do Construtor', 118)],
    'Argamassa AC-III 20kg': [('Leroy Merlin', 41.9), ('Casa do Construtor', 38.9)],
    'Tinta acrílica branca 18L': [('Leroy Merlin', 349.9), ('Tintas Real', 329.9)],
    'Fita crepe 48mm': [('Leroy Merlin', 9.9), ('Tintas Real', 7.8)],
}


def seed_quotes(pg):
    """Cota tudo pelo próprio app (as ações da sessão), como se alguém tivesse digitado."""
    return pg.evaluate(
        """(prices) => {
      const s = window.__orcSession;
      const st = () => s.store.get();
      const sup = (name, extra) => {
        let x = Object.values(st().suppliers).find((v) => v.name === name);
        if (x) return x.id;
        return s.actions.addSupplier({ name, ...extra });
      };
      const ids = {
        'Leroy Merlin': sup('Leroy Merlin', { freight: 0, phone: '(11) 4020-5376', url: 'leroymerlin.com.br', payment: 'Pix ou cartão em 10x', leadTime: '2 dias úteis' }),
        'Casa do Construtor': sup('Casa do Construtor', { freight: 60, freeShippingFrom: 800, discountPct: 5, phone: '11 98765-4321' }),
        'Tintas Real': sup('Tintas Real', { freight: 35, minOrder: 150 }),
      };
      let n = 0;
      for (const it of Object.values(st().items)) {
        for (const [store, price] of prices[it.name] || []) {
          if (st().quotes[it.id + '_' + ids[store]]) continue;
          s.actions.saveQuote(it.id, ids[store], { price });
          n++;
        }
      }
      return n;
    }""",
        PRICES,
    )


def text(pg, sel):
    return pg.inner_text(sel).replace('\n', ' | ')


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1366, 'height': 900}, locale='pt-BR', accept_downloads=True)
    pg = ctx.new_page()
    pg.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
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
    print('vazio:', pg.inner_text('.empty__title'))
    pg.screenshot(path=f'{SHOTS}/01-sem-orcamentos.png')
    board = pg.url.split('#/')[1].split('/')[0]

    # 1. novo orçamento com nome, já abrindo o colar lista
    pg.click('.empty .btn--primary')
    pg.fill('.dialog input.input >> nth=0', 'Orçamento Priscila, reforma da cozinha')
    pg.click('.dialog .segmented__opt >> text=SA')
    pg.screenshot(path=f'{SHOTS}/02-novo-orcamento.png')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.paste__area')
    print('url do orçamento:', pg.url.split('#')[1])
    print('título do colar:', pg.inner_text('.dialog__title'))
    pg.fill('.paste__area', EXCEL)
    pg.wait_for_selector('.paste__row')
    rows = pg.eval_on_selector_all('.paste__row', "els => els.map(e => [...e.querySelectorAll('input')].filter(i => i.type !== 'checkbox').map(i => i.value).join(' / '))")
    print('prévia:', json.dumps(rows, ensure_ascii=False))
    pg.screenshot(path=f'{SHOTS}/03-colar-excel.png')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    time.sleep(0.3)
    print('materiais no orçamento:', pg.locator('.row').count())
    print('coluna:', pg.inner_text('.tbl__head'))
    print('como funciona visível:', pg.locator('.howto').count())

    # 2. cotações (pelo painel e pelo app) e loja escolhida
    pg.click('.row >> nth=0 >> .row__title')
    pg.wait_for_selector('.drawer')
    pg.click('.drawer .qchip--add, .drawer button:has-text("Adicionar cotação")') if pg.locator('.drawer button:has-text("Adicionar cotação")').count() else None
    pg.keyboard.press('Escape')
    n = seed_quotes(pg)
    print('cotações gravadas:', n)
    time.sleep(0.6)
    pg.click('.row >> nth=0 >> .row__title')
    pg.wait_for_selector('.qcard')
    print('dica do painel:', pg.inner_text('.quotes__hint'))
    pg.click('.qcard__pick >> nth=0')
    time.sleep(0.3)
    print('dica depois de escolher:', pg.inner_text('.quotes__hint'))
    pg.screenshot(path=f'{SHOTS}/04-painel-loja-escolhida.png')
    pg.keyboard.press('Escape')
    time.sleep(0.3)
    print('linha 1 (loja escolhida):', text(pg, '.row >> nth=0 >> .cell--decision'))
    print('linha 2 (a definir):', text(pg, '.row >> nth=1 >> .cell--decision'))
    pg.screenshot(path=f'{SHOTS}/05-orcamento.png', full_page=True)

    # 3. onde comprar
    pg.click('.subtab:has-text("Onde comprar")')
    pg.wait_for_selector('.suggest')
    pg.click('text=Usar esta combinação')
    time.sleep(0.2)
    if pg.locator('.dialog').count():
        pg.click('.dialog__actions .btn--primary')
    time.sleep(0.5)
    print('plano:', pg.inner_text('.plan__total strong'))
    pg.screenshot(path=f'{SHOTS}/06-onde-comprar.png', full_page=True)

    # exporta o orçamento
    with pg.expect_download() as dl:
        pg.click('.bhead__tools .menu button')
        pg.click('.menu__item:has-text("Exportar este orçamento")')
    dl.value.save_as(f'{SHOTS}/orcamento.xlsx')
    print('excel do orçamento:', dl.value.suggested_filename)

    # 4. lista de orçamentos com o resumo
    time.sleep(2.0)  # resumo é gravado depois de 1,5 s
    pg.click('.bhead__back')
    pg.wait_for_selector('.bcard')
    print('cartão:', text(pg, '.bcard >> nth=0'))
    pg.screenshot(path=f'{SHOTS}/07-lista-orcamentos.png')

    # 5. lista geral: preços por loja; cria orçamento com 3 materiais
    pg.click('.tab:has-text("Lista geral")')
    pg.wait_for_selector('.grow')
    print('lista geral:', pg.locator('.grow').count(), 'materiais')
    print('linha cimento:', text(pg, '.grow:has-text("Cimento")'))
    pg.screenshot(path=f'{SHOTS}/08-lista-geral.png', full_page=True)
    pg.click('.grow:has-text("Cimento") .row__title')
    pg.wait_for_selector('.drawer--material')
    time.sleep(0.3)
    pg.screenshot(path=f'{SHOTS}/09-material.png')
    pg.keyboard.press('Escape')
    for name in ['Cimento', 'Areia', 'Fita']:
        pg.click(f'.grow:has-text("{name}") .grow__check input')
    print('barra:', text(pg, '.selbar'))
    pg.screenshot(path=f'{SHOTS}/10-selecao.png')
    pg.click('.selbar .btn--primary')
    pg.fill('.dialog input.input >> nth=0', 'Orçamento Alinny, escritório')
    pg.click('.dialog .segmented__opt >> text=SA')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    time.sleep(0.3)
    print('novo orçamento a partir da lista geral:', pg.locator('.row').count(), 'materiais')

    # adiciona da lista geral pelo menu
    pg.click('.bhead__tools .menu button')
    pg.click('.menu__item:has-text("Adicionar da lista geral")')
    pg.wait_for_selector('.pick-row')
    print('opções:', pg.eval_on_selector_all('.pick-row', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    pg.click('.pick-row:has-text("Tinta") input')
    pg.screenshot(path=f'{SHOTS}/11-da-lista-geral.png')
    pg.click('.dialog__actions .btn--primary')
    time.sleep(0.4)
    print('depois de adicionar:', pg.locator('.row').count(), 'materiais')

    # renomeia e muda situação
    pg.fill('.input--budget', 'Orçamento Alinny, escritório (dezembro)')
    pg.keyboard.press('Enter')
    pg.select_option('.status-select select', 'done')
    time.sleep(0.3)

    # 6. duplicar e excluir com desfazer
    pg.click('.bhead__tools .menu button')
    pg.click('.menu__item:has-text("Duplicar")')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    time.sleep(0.4)
    print('cópia:', pg.input_value('.input--budget'), pg.locator('.row').count(), 'materiais')
    pg.click('.bhead__tools .menu button')
    pg.click('.menu__item:has-text("Excluir orçamento")')
    pg.click('.dialog__actions .btn--danger')
    pg.wait_for_selector('.bcard')
    time.sleep(0.3)
    print('depois de excluir:', pg.locator('.bcard').count(), 'orçamentos visíveis no filtro')
    pg.click('.toast__action')
    time.sleep(0.5)
    pg.click('.fchip:has-text("Todos")')
    print('depois de desfazer:', pg.locator('.bcard').count(), 'orçamentos')
    pg.screenshot(path=f'{SHOTS}/12-orcamentos-todos.png')

    # 7. fornecedores: dimensão e setor (campos separados)
    pg.click('.tab:has-text("Fornecedores")')
    pg.wait_for_selector('.scard')
    pg.click('.scard:has-text("Tintas Real") .scard__name')
    pg.wait_for_selector('#sp-dim')
    pg.fill('#sp-dim', 'Pintura')
    pg.keyboard.press('Enter')
    pg.fill('#sp-sector', 'Tintas')
    pg.keyboard.press('Enter')
    time.sleep(0.2)
    pg.screenshot(path=f'{SHOTS}/13-fornecedor.png')
    pg.keyboard.press('Escape')
    pg.click('.scard:has-text("Leroy") .scard__name')
    pg.wait_for_selector('#sp-dim')
    pg.fill('#sp-dim', 'Material de construção')
    pg.keyboard.press('Enter')
    pg.keyboard.press('Escape')
    time.sleep(0.3)
    print('filtros:', pg.eval_on_selector_all('.view .fchip', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    pg.click('.view .fchip:has-text("Pintura")')
    print('com filtro Pintura:', pg.locator('.scard').count(), '| setores:', pg.eval_on_selector_all('.filters--sub .fchip', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    pg.click('.view .fchip:has-text("Todos")')
    pg.screenshot(path=f'{SHOTS}/14-fornecedores.png', full_page=True)

    # exportação geral
    with pg.expect_download() as dl:
        pg.click('.top__end .menu button')
        pg.click('.menu__item:has-text("Excel")')
    dl.value.save_as(f'{SHOTS}/geral.xlsx')
    print('excel geral:', dl.value.suggested_filename)

    # 8. celular
    state = pg.evaluate('JSON.stringify(localStorage)')
    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    mp = m.new_page()
    mp.on('pageerror', lambda e: errors.append(f'mobile pageerror: {e}'))
    mp.goto(BASE + '#/novo')
    mp.evaluate('s => { const o = JSON.parse(s); for (const k in o) localStorage.setItem(k, o[k]); }', state)
    mp.goto(f'{BASE}#/{board}')
    mp.wait_for_selector('.bcard')
    time.sleep(0.3)
    mp.screenshot(path=f'{SHOTS}/20-m-orcamentos.png', full_page=True)
    mp.click('.bcard >> nth=0')
    mp.wait_for_selector('.row')
    time.sleep(0.3)
    mp.screenshot(path=f'{SHOTS}/21-m-orcamento.png')
    mp.goto(f'{BASE}#/{board}/materiais')
    mp.wait_for_selector('.grow')
    mp.click('.grow >> nth=0 >> .grow__check input')
    time.sleep(0.2)
    mp.screenshot(path=f'{SHOTS}/22-m-lista-geral.png')
    mp.goto(f'{BASE}#/{board}/fornecedores')
    mp.wait_for_selector('.scard')
    mp.screenshot(path=f'{SHOTS}/23-m-fornecedores.png')

    # 9. migração do formato antigo (itens e cotações direto no quadro)
    pg.goto(BASE + '#/novo')
    pg.fill('.landing__form input >> nth=0', 'Quadro antigo')
    pg.click('.landing__form .btn')
    pg.wait_for_selector('.empty__title')
    pg.wait_for_selector('.dialog__title')  # aviso "Seu quadro está pronto"
    pg.keyboard.press('Escape')
    pg.wait_for_selector('.dialog', state='detached')
    old = pg.url.split('#/')[1].split('/')[0]
    pg.evaluate(
        """(board) => {
      const base = 'boards/' + board;
      const now = Date.now();
      window.__orcBackend.batch([
        { op: 'set', path: base + '/suppliers/supAAAAAAAAAAAAAAAAAA', data: { name: 'Depósito Central', createdAt: now, createdBy: 'Laís' } },
        { op: 'set', path: base + '/items/itmAAAAAAAAAAAAAAAAAA', data: { name: 'Cimento', qty: 10, unit: 'saco', approved: 500, approvedPer: 'total', order: 1, createdAt: now, createdBy: 'Laís', decision: null, bought: false } },
        { op: 'set', path: base + '/quotes/itmAAAAAAAAAAAAAAAAAA_supAAAAAAAAAAAAAAAAAA', data: { itemId: 'itmAAAAAAAAAAAAAAAAAA', supplierId: 'supAAAAAAAAAAAAAAAAAA', price: 45, availability: 'ok', createdAt: now, updatedAt: now, createdBy: 'Laís' } },
      ]);
    }""",
        old,
    )
    pg.reload()
    pg.wait_for_selector('.bcard', timeout=10000)
    print('migração:', text(pg, '.bcard >> nth=0'))
    pg.click('.bcard >> nth=0')
    pg.wait_for_selector('.row')
    print('item migrado:', text(pg, '.row >> nth=0'))
    left = pg.evaluate("""(board) => Object.keys(JSON.parse(localStorage.getItem('orc-local-db-v1'))).filter(k => k.startsWith('boards/' + board + '/items/') || k.startsWith('boards/' + board + '/quotes/'))""", old)
    print('sobrou no formato antigo:', left)
    pg.click('.tab:has-text("Lista geral")')
    pg.wait_for_selector('.grow')
    print('lista geral migrada:', text(pg, '.grow >> nth=0'))

    print('errors:', '\n'.join(errors) or 'none')
    b.close()
