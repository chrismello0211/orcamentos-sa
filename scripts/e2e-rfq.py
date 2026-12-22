# Teste de ponta a ponta (modo local): lista em PDF para as lojas e orçamento só com valor total.
# Dados fictícios. Uso: python3 scripts/e2e-rfq.py  (com o servidor em dist na porta 8765)
import json, time, os
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
SHOTS = '/tmp/shots/rfq'
os.makedirs(SHOTS, exist_ok=True)
errors = []

LIST = "\n".join([
    "Cimento CP II 50 kg\t10\tsaco",
    "Areia média\t2\tm³",
    "Telha metálica trapezoidal\t8\tun",
])

SEED = """(cfg) => {
  const s = window.__orcSession;
  const st = () => s.store.get();
  const ids = {};
  for (const [name, extra] of Object.entries(cfg.suppliers)) {
    const found = Object.values(st().suppliers).find((v) => v.name === name);
    ids[name] = found ? found.id : s.actions.addSupplier({ name, ...extra });
  }
  for (const it of Object.values(st().items)) {
    for (const [store, price] of cfg.prices[it.name] || []) s.actions.saveQuote(it.id, ids[store], { price });
  }
  return ids;
}"""

SUPPLIERS = {
    'Depósito Boa Obra': {'address': 'Rua das Flores, 100 - Centro - Olinda/PE', 'freight': 40},
    'Ferragens Exemplo': {'city': 'Paulista', 'freight': 0, 'deliversSA': True},
}
PRICES = {
    'Cimento CP II 50 kg': [('Depósito Boa Obra', 46.0), ('Ferragens Exemplo', 49.0)],
    'Areia média': [('Depósito Boa Obra', 130.0), ('Ferragens Exemplo', 125.0)],
    'Telha metálica trapezoidal': [('Ferragens Exemplo', 68.0)],
}


def new_budget(pg, name, site=None):
    pg.click('.view__head .btn--primary, .empty .btn--primary')
    pg.wait_for_selector('.dialog input.input')
    pg.fill('.dialog input.input >> nth=0', name)
    if site:
        pg.click(f'.dialog .segmented__opt >> text={site}')
    pg.click('.dialog__actions .btn--primary')


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}, locale='pt-BR')
    pg = ctx.new_page()
    pg.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    pg.goto(BASE + '#/novo')
    pg.evaluate('localStorage.clear()')
    pg.goto(BASE + '#/novo')
    pg.fill('.landing__form input >> nth=0', 'Obras SA')
    pg.fill('.landing__form input >> nth=1', 'Priscila')
    pg.click('.landing__form .btn')
    pg.wait_for_selector('.dialog__title')
    time.sleep(0.2)
    pg.keyboard.press('Escape')
    pg.wait_for_selector('.dialog', state='detached')
    board = pg.url.split('#/')[1].split('/')[0]

    new_budget(pg, 'Reforma do galpão', 'SA')
    pg.wait_for_selector('.bhead')
    pg.click('.empty .btn--primary')
    pg.wait_for_selector('.paste__area')
    pg.fill('.paste__area', LIST)
    pg.wait_for_selector('.paste__row')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    pg.evaluate(SEED, {'suppliers': SUPPLIERS, 'prices': PRICES})
    time.sleep(0.5)

    # 1) Compartilhar: opção da lista em PDF
    pg.click('.top__share')
    pg.wait_for_selector('.share-rfq')
    print('compartilhar tem PDF:', pg.inner_text('.share-rfq').replace('\n', ' | '))
    pg.click('.share-rfq .btn')
    pg.wait_for_selector('.rfq__file')
    pg.wait_for_function("() => !document.querySelector('.rfq__file strong').innerText.includes('Preparando')", timeout=15000)
    print('arquivo:', pg.inner_text('.rfq__file').replace('\n', ' | '))
    print('escolha de materiais:', pg.inner_text('.rfq__which') if pg.locator('.rfq__which').count() else 'nenhuma')
    pg.screenshot(path=f'{SHOTS}/01-pdf.png')
    with pg.expect_download() as dl:
        pg.click('.rfq__actions .btn:has-text("Baixar PDF")')
    path = dl.value.path()
    data = open(path, 'rb').read()
    print('download:', dl.value.suggested_filename, len(data), 'bytes', data[:5])
    import subprocess
    txt = subprocess.run(['pdftotext', '-layout', path, '-'], capture_output=True, text=True).stdout
    print('pdf tem materiais:', all(n in txt for n in ['Cimento CP II 50 kg', 'Areia média', 'Telha metálica']), '| sem preço de loja:', 'R$ 46' not in txt and '46,00' not in txt and 'Boa Obra' not in txt)
    pg.click('.rfq__which .segmented__opt:has-text("faltam")')
    pg.wait_for_function("() => document.querySelector('.rfq__file .muted').innerText.startsWith('1 ')", timeout=15000)
    print('só os que faltam:', pg.inner_text('.rfq__file .muted'))
    pg.keyboard.press('Escape')
    pg.wait_for_selector('.dialog', state='detached')
    # também no menu do orçamento
    pg.click('.bhead [aria-label="Opções do orçamento"]')
    print('menu do orçamento:', pg.locator('text=Lista em PDF para as lojas').count())
    pg.click('.bhead [aria-label="Opções do orçamento"]')
    time.sleep(0.2)

    # 2) Orçamento só com valor total
    total_before = pg.inner_text('.summary__total strong')
    pg.click('.lumps__add')
    pg.wait_for_selector('#lump-store')
    pg.click('.lump-form .btn--primary')
    print('sem loja:', pg.inner_text('.lump-form .qform__error'))
    pg.fill('#lump-store', 'Casa do Construtor Exemplo')
    pg.fill('#lump-amount', '1.150,00')
    pg.click('.lump-form .segmented__opt:has-text("Incluso")')
    pg.fill('#lump-note', 'Não cotou a telha.')
    pg.screenshot(path=f'{SHOTS}/02-dialogo.png')
    pg.click('.lump-form .btn--primary')
    pg.wait_for_selector('.dialog', state='detached')
    time.sleep(0.3)
    print('cartão:', pg.inner_text('.lump').replace('\n', ' | '))
    print('total igual:', total_before, '->', pg.inner_text('.summary__total strong'))
    print('loja nova no catálogo:', pg.evaluate("() => Object.values(window.__orcSession.store.get().suppliers).some(s => s.name === 'Casa do Construtor Exemplo')"))
    pg.screenshot(path=f'{SHOTS}/03-materiais.png')
    # editar e excluir (com desfazer)
    pg.click('.lump')
    pg.wait_for_selector('#lump-amount')
    print('edição carrega:', pg.input_value('#lump-amount'), pg.input_value('#lump-store'))
    pg.fill('#lump-amount', '2000')
    pg.click('.lump-form .btn--primary')
    time.sleep(0.3)
    print('editado:', pg.inner_text('.lump__amount'), '|', pg.inner_text('.lump__meta'))
    pg.click('.lump')
    pg.click('.lump-form .btn--danger-text')
    time.sleep(0.3)
    print('excluído:', pg.locator('.lump').count())
    pg.click('.toast button:has-text("Desfazer")')
    time.sleep(0.4)
    print('desfeito:', pg.locator('.lump').count())

    # o Excel do orçamento traz os valores totais numa aba à parte
    with pg.expect_download() as dl:
        pg.click('.bhead [aria-label="Opções do orçamento"]')
        pg.click('.menu__item:has-text("Exportar este orçamento")')
    xp = f'{SHOTS}/orcamento.xlsx'
    dl.value.save_as(xp)
    try:
        import openpyxl
        wbk = openpyxl.load_workbook(xp)
        ws = wbk['Só valor total'] if 'Só valor total' in wbk.sheetnames else None
        print('excel aba valor total:', bool(ws), [c.value for c in ws[2]][:4] if ws else wbk.sheetnames)
    except ImportError:
        print('excel baixado (sem openpyxl para conferir)')
    pg.click('.subtab:has-text("Onde comprar")')
    pg.wait_for_selector('.suggest')
    print('onde comprar mostra:', pg.locator('.where .lump').count(), pg.inner_text('.where .lump__amount'))
    pg.click('.subtab:has-text("Materiais")')
    # celular
    m = b.new_context(viewport={'width': 390, 'height': 844}, locale='pt-BR', is_mobile=True, has_touch=True)
    mp = m.new_page()
    mp.goto(pg.url.replace('#', '#'))
    mp.add_init_script('')
    st = pg.evaluate('JSON.stringify(Object.fromEntries(Object.entries(localStorage)))')
    mp.evaluate('(s) => { for (const [k, v] of Object.entries(JSON.parse(s))) localStorage.setItem(k, v); }', st)
    mp.goto(pg.url)
    mp.reload()
    mp.wait_for_selector('.row')
    time.sleep(0.5)
    print('celular sem rolagem lateral:', mp.evaluate('document.documentElement.scrollWidth <= 390'), mp.evaluate('document.documentElement.scrollWidth'))
    print('largos:', mp.evaluate('''() => [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > 392).slice(0, 8).map(e => e.className + ' ' + Math.round(e.getBoundingClientRect().right))'''))
    mp.screenshot(path=f'{SHOTS}/04-celular.png')

    b.close()
    print('erros no console:', [e for e in errors if 'ERR_TUNNEL' not in e and 'favicon' not in e] or 'nenhum')
