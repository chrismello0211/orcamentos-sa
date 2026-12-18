# Teste de ponta a ponta (modo local): SA ou REC no orçamento, cidade da loja, "Entrega no SA"
# e dimensão/setor separados (inclusive o cadastro antigo, com um campo só). Dados fictícios.
# Uso: python3 scripts/e2e-sites.py  (com o servidor em dist na porta 8765)
import json, time, os
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
SHOTS = '/tmp/shots/sites'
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

    # 1) novo orçamento: precisa escolher SA ou REC
    new_budget(pg, 'Compra REC: telhado')
    time.sleep(0.2)
    print('sem escolher:', pg.inner_text('.site-field .field__hint'), '| ainda aberto:', pg.locator('.dialog').count() > 0)
    pg.screenshot(path=f'{SHOTS}/01-pergunta.png')
    pg.click('.dialog .segmented__opt >> text=REC')
    print('regra REC:', pg.inner_text('.site-field .field__hint'))
    pg.uncheck('.dialog .check-line input')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.bhead')
    print('cabeçalho:', pg.eval_on_selector('.site-select select', 'e => e.value'))

    # materiais e cotações
    pg.click('.empty .btn--primary')
    pg.wait_for_selector('.paste__area')
    pg.fill('.paste__area', LIST)
    pg.wait_for_selector('.paste__row')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    ids = pg.evaluate(SEED, {'suppliers': SUPPLIERS, 'prices': PRICES})
    time.sleep(0.5)
    print('aprovado por item (REC não usa):', pg.locator('.cell--appr').count())
    print('resumo REC:', pg.inner_text('.summary__total').replace('\n', ' | '))
    pg.screenshot(path=f'{SHOTS}/02-rec-materiais.png')
    # cidade junto da loja nas cotações
    print('chips:', pg.eval_on_selector_all('.row >> nth=0 >> .qchip', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    # clicar numa loja soma o orçamento todo nela; clicar de novo (ou no X) volta
    pg.locator('.row >> nth=0 >> .qchip:not(.qchip--add)').nth(1).click()
    time.sleep(0.3)
    print('drawer aberto pelo chip?', pg.locator('.drawer').count())
    print('total da loja:', pg.inner_text('.summary .storesum').replace('\n', ' | '))
    print('chips em foco:', pg.locator('.qchip.is-focus').count())
    pg.set_viewport_size({'width': 1280, 'height': 500})
    pg.locator('.row').last.scroll_into_view_if_needed()
    time.sleep(0.4)
    print('barra flutuante ao rolar:', pg.locator('.storesum--float').count())
    pg.screenshot(path=f'{SHOTS}/02b-loja-em-foco.png')
    pg.click('.storesum--float .storesum__close')
    time.sleep(0.2)
    print('depois do X:', pg.locator('.storesum').count(), pg.locator('.qchip.is-focus').count())
    pg.set_viewport_size({'width': 1280, 'height': 900})
    pg.evaluate('window.scrollTo(0, 0)')
    pg.locator('.row >> nth=0 >> .qchip:not(.qchip--add)').nth(0).click()
    print('modais abertos:', pg.eval_on_selector_all('[aria-modal="true"]', 'els => els.map(e => e.className)'), 'foco:', pg.evaluate('document.activeElement.className'))
    pg.keyboard.press('Escape')
    time.sleep(0.2)
    print('Esc volta:', pg.locator('.storesum').count())
    pg.click('.row >> nth=0 >> .row__title')
    pg.wait_for_selector('.drawer')
    print('nome do material abre a cotação:', pg.locator('.drawer').count())
    pg.keyboard.press('Escape')
    time.sleep(0.3)

    # Onde comprar: aviso de aprovação do REC
    pg.click('.subtab:has-text("Onde comprar")')
    pg.wait_for_selector('.suggest')
    time.sleep(0.3)
    print('aba com aviso:', pg.inner_text('.subtab:has-text("Onde comprar")').replace('\n', ' '))
    print('avisos da sugestão:', pg.eval_on_selector_all('.suggest__warns li', 'els => els.map(e => e.innerText)'))
    print('campo do limite:', pg.inner_text('label[for=rec-limit]'), pg.input_value('#rec-limit'))
    pg.click('.suggest .btn--primary')
    time.sleep(0.5)
    print('caixa REC:', pg.inner_text('.authbox').replace('\n', ' | ')[:300])
    print('total do plano:', pg.inner_text('.plan__total').replace('\n', ' | '))
    print('lojas no plano:', pg.eval_on_selector_all('.pgroup__name', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    pg.screenshot(path=f'{SHOTS}/03-rec-onde-comprar.png', full_page=True)
    # limite maior: o aviso some
    pg.fill('#rec-limit', '2000')
    pg.keyboard.press('Enter')
    time.sleep(0.5)
    print('com limite 2000:', pg.locator('.authbox').count(), 'caixas |', pg.inner_text('.plan__total').replace('\n', ' | '))
    pg.fill('#rec-limit', '700')
    pg.keyboard.press('Enter')
    time.sleep(0.3)

    # lista de orçamentos: etiqueta e aviso
    pg.click('.bhead__back')
    pg.wait_for_selector('.bcard')
    time.sleep(1.8)  # o resumo é gravado depois de um instante
    print('cartão REC:', pg.inner_text('.bcard >> nth=0').replace('\n', ' | '))

    # 2) orçamento do SA: valor aprovado por material, como antes
    new_budget(pg, 'Compra SA: cimento', 'SA')
    pg.wait_for_selector('.bhead')
    pg.wait_for_selector('.paste__area')  # "colar a lista em seguida" vem marcado
    pg.fill('.paste__area', "Item\tQtd\tUnid.\tValor aprovado\nCimento CP II 50 kg\t10\tsaco\tR$ 400,00")
    pg.wait_for_selector('.paste__row')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    pg.evaluate(SEED, {'suppliers': SUPPLIERS, 'prices': PRICES})
    time.sleep(0.4)
    print('SA aprovado:', pg.locator('.cell--appr').count(), '| filtro autorizar:', pg.locator('.fchip:has-text("Precisa autorizar")').count())
    pg.click('.subtab:has-text("Onde comprar")')
    pg.wait_for_selector('.suggest')
    print('SA tolerância:', pg.inner_text('label[for=tolerance]'), '| caixa REC:', pg.locator('#rec-title').count())
    pg.click('.suggest .btn--primary')
    time.sleep(0.4)
    print('SA lojas no plano:', pg.eval_on_selector_all('.pgroup__name', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    # trocar o lugar pede confirmação
    pg.select_option('.site-select select', 'REC')
    pg.wait_for_selector('.dialog__title')
    print('trocar lugar:', pg.inner_text('.dialog__title'), '|', pg.inner_text('.dialog__text'))
    pg.click('.dialog__actions .btn:has-text("Cancelar")')
    pg.wait_for_selector('.dialog-layer', state='detached')
    print('continua:', pg.eval_on_selector('.site-select select', 'e => e.value'))

    # 3) fornecedores: cidade, entrega no SA, dimensão e setor; cadastro antigo
    legacy = pg.evaluate("""(board) => {
      const be = window.__orcBackend;
      const id = be.newId(`boards/${board}/suppliers`);
      be.set(`boards/${board}/suppliers/${id}`, { name: 'Madeireira Antiga', sector: 'Madeireiras', address: 'AV. CENTRAL, 50 - RECIFE/PE', createdBy: 'Laís' });
      const id2 = be.newId(`boards/${board}/suppliers`);
      be.set(`boards/${board}/suppliers/${id2}`, { name: 'Eletro Exemplo', sector: 'Segurança Eletrônica', createdBy: 'Laís' });
      return id;
    }""", board)
    pg.click('.tab:has-text("Fornecedores")')
    pg.wait_for_selector('.scard')
    time.sleep(0.3)
    cards = pg.eval_on_selector_all('.scard', 'els => els.map(e => e.querySelector(".scard__title").innerText.replace(/\\n/g, " | "))')
    for c in cards:
        print('  cartão:', c)
    print('filtros:', pg.eval_on_selector_all('.view .filters .fchip', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    pg.click('.view .fchip:has-text("Estrutura")')
    print('Estrutura:', pg.locator('.scard').count(), '| setores:', pg.eval_on_selector_all('.filters--sub .fchip', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    pg.click('.view .fchip:has-text("Todos")')
    pg.click('.view .fchip:has-text("Entrega no SA")')
    print('entregam no SA:', pg.eval_on_selector_all('.scard .scard__name', 'els => els.map(e => e.innerText)'))
    pg.click('.view .fchip:has-text("Todos")')
    pg.fill('.search input', 'olinda')
    print('busca "olinda":', pg.eval_on_selector_all('.scard .scard__name', 'els => els.map(e => e.innerText)'))
    pg.fill('.search input', '')
    pg.screenshot(path=f'{SHOTS}/04-catalogo.png', full_page=True)

    # painel: completar a loja do endereço
    pg.click('.scard:has-text("Depósito Boa Obra") .scard__name')
    pg.wait_for_selector('#sp-city')
    print('cidade (dica):', pg.get_attribute('#sp-city', 'placeholder'), '|', pg.inner_text('.field:has(#sp-city) .field__hint'))
    pg.fill('#sp-dim', 'Estrutura')
    pg.keyboard.press('Enter')
    time.sleep(0.2)
    print('setores sugeridos:', pg.eval_on_selector_all('#sector-list option', 'els => els.slice(0, 4).map(o => o.value + (o.label ? " (" + o.label + ")" : ""))'))
    pg.fill('#sp-sector', 'Telhas metálicas')
    pg.keyboard.press('Enter')
    pg.click('.drawer .toggle:has-text("Entrega no SA")')
    time.sleep(0.3)
    pg.screenshot(path=f'{SHOTS}/05-painel.png')
    pg.keyboard.press('Escape')
    time.sleep(0.3)
    print('salvo:', pg.evaluate("""() => { const s = Object.values(window.__orcSession.store.get().suppliers).find(x => x.name === 'Depósito Boa Obra'); return [s.city, s.dimension, s.sector, s.deliversSA]; }"""))
    # cadastro antigo editado: grava separado
    pg.click('.scard:has-text("Madeireira Antiga") .scard__name')
    pg.wait_for_selector('#sp-sector')
    print('antigo no painel:', pg.input_value('#sp-dim'), '/', pg.input_value('#sp-sector'))
    pg.fill('#sp-city', 'Recife')
    pg.keyboard.press('Enter')
    pg.fill('#sp-sector', 'Madeireiras')
    pg.keyboard.press('Enter')
    time.sleep(0.3)
    pg.keyboard.press('Escape')
    print('antigo gravado:', pg.evaluate("""async ([board, id]) => { const d = (await window.__orcBackend.getDoc(`boards/${board}/suppliers/${id}`)).data; return [d.dimension, d.sector, d.city]; }""", [board, legacy]))

    # 3b) novo fornecedor: cadastro inteiro na hora; criado quando ganha nome
    pg.click('.view__head .btn--primary:has-text("Novo fornecedor")')
    pg.wait_for_selector('#sp-phone')
    print('novo: campos já abertos:', pg.locator('.drawer #sp-city, .drawer #sp-freight, .drawer #sp-notes').count(), '| excluir:', pg.locator('.drawer .btn--danger-text').count())
    pg.fill('#sp-phone', '81 99999-0000')
    pg.keyboard.press('Tab')
    pg.click('.drawer .toggle:has-text("A negociar")')
    n0 = pg.evaluate("() => Object.keys(window.__orcSession.store.get().suppliers).length")
    pg.fill('#sup-title', 'Depósito Boa Obra')
    pg.keyboard.press('Tab')
    time.sleep(0.3)
    print('nome repetido:', pg.inner_text('.newsup-dup').replace('\n', ' '), '| criou?', pg.evaluate("() => Object.keys(window.__orcSession.store.get().suppliers).length") != n0)
    pg.fill('#sup-title', 'Vidraçaria Nova')
    pg.keyboard.press('Tab')
    time.sleep(0.5)
    print('criado:', pg.evaluate("""() => { const s = Object.values(window.__orcSession.store.get().suppliers).find(x => x.name === 'Vidraçaria Nova'); return s && [s.phone, s.freightTBD, s.freight]; }"""), '| painel aberto:', pg.locator('.drawer #sp-phone').count(), '| foco:', pg.evaluate('document.activeElement && document.activeElement.id'))
    pg.fill('#sp-freight', '80')
    pg.keyboard.press('Tab')
    time.sleep(0.3)
    print('frete digitado tira o a negociar:', pg.evaluate("""() => { const s = Object.values(window.__orcSession.store.get().suppliers).find(x => x.name === 'Vidraçaria Nova'); return [s.freight, s.freightTBD]; }"""))
    pg.click('.drawer .toggle:has-text("A negociar")')
    time.sleep(0.3)
    pg.keyboard.press('Escape')
    time.sleep(0.3)
    print('cartão:', pg.inner_text('.scard:has-text("Vidraçaria Nova") .scard__facts').replace('\n', ' | '))
    print('aviso de frete faltando:', pg.locator('.notice:has-text("Falta o frete")').count())

    # 4) num orçamento do SA, a cotação mostra cidade e "entrega no SA"
    pg.click('.tab:has-text("Orçamentos")')
    pg.click('.bcard:has-text("Compra SA")')
    pg.wait_for_selector('.row')
    pg.click('.row >> nth=0 >> .row__title')
    pg.wait_for_selector('.qcard')
    print('cotações:', pg.eval_on_selector_all('.qcard__store', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    pg.screenshot(path=f'{SHOTS}/06-cotacoes.png')
    pg.keyboard.press('Escape')

    # celular: catálogo
    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    mp = m.new_page()
    mp.on('pageerror', lambda e: errors.append(f'pageerror (cel): {e}'))
    dump = pg.evaluate("localStorage.getItem('orc-local-db-v1')")
    mp.goto('http://localhost:8765/?local#/')
    mp.evaluate("([k, v]) => localStorage.setItem(k, v)", ['orc-local-db-v1', dump])
    mp.evaluate("localStorage.setItem('orc:me', JSON.stringify({name: 'Alinny'}))")
    mp.goto(f'http://localhost:8765/?local#/{board}/fornecedores')
    mp.wait_for_selector('.scard')
    time.sleep(0.4)
    mp.screenshot(path=f'{SHOTS}/07-cel-catalogo.png', full_page=True)
    sw = mp.evaluate('document.documentElement.scrollWidth')
    print('celular sem rolagem lateral:', sw <= 390, sw)
    m.close()

    print('erros no console:', errors or 'nenhum')
    b.close()
