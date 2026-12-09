# Teste de ponta a ponta (modo local): senha do quadro em dois "aparelhos", orçamentos por
# pessoa (Responsável), aviso de versão nova e proteção contra versões antigas (appMin).
import json, os, time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
SHOTS = '/tmp/shots/s'
VERSION = os.path.join(os.path.dirname(__file__), '..', 'dist', 'version.json')
os.makedirs(SHOTS, exist_ok=True)
errors = []


def text(pg, sel):
    return pg.inner_text(sel).replace('\n', ' | ')


def carry(src, dst, url):
    """No modo local o banco mora no navegador: leva o banco de um "aparelho" para o outro."""
    db = src.evaluate('localStorage.getItem("orc-local-db-v1")')
    dst.goto('about:blank')  # a aba antiga grava o banco dela ao sair; sai antes de copiar
    dst.goto(BASE + '#/novo')
    dst.evaluate('d => localStorage.setItem("orc-local-db-v1", d)', db)
    dst.goto(url)


def new_budget(pg, name, owner=None):
    pg.click('.view__head .btn--primary, .empty .btn--primary')
    pg.fill('.dialog input.input >> nth=0', name)
    pg.click('.dialog .segmented__opt >> text=SA')
    if owner is not None:
        pg.fill('.dialog input[list="owners-new"]', owner)
    pg.click('.check-line input')  # sem colar lista agora
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.bhead')
    pg.click('.bhead__back')
    pg.wait_for_selector('.bcard')


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    # aparelho A (Priscila)
    A = b.new_context(viewport={'width': 1280, 'height': 860}, locale='pt-BR')
    a = A.new_page()
    a.on('pageerror', lambda e: errors.append(f'A pageerror: {e}'))
    a.goto(BASE + '#/novo')
    a.evaluate('localStorage.clear()')
    a.goto(BASE + '#/novo')
    a.fill('.landing__form input >> nth=0', 'Orçamentos SA')
    a.fill('.landing__form input >> nth=1', 'Priscila')
    a.click('.landing__form .btn')
    a.wait_for_selector('.empty__title')
    a.wait_for_selector('.dialog__title')  # aviso "Seu quadro está pronto"
    a.keyboard.press('Escape')
    a.wait_for_selector('.dialog', state='detached')
    board = a.url.split('#/')[1].split('/')[0]
    state = a.evaluate('JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith("orc-local-db"))))')

    # ---- orçamentos por pessoa ----
    new_budget(a, 'Orçamento Priscila, cozinha')
    new_budget(a, 'Orçamento Alinny, escritório', owner='Alinny')
    new_budget(a, 'Orçamento Alinny, depósito', owner='Alinny')
    print('pessoas:', a.eval_on_selector_all('.person', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    a.click('.person:has-text("Alinny")')
    print('só Alinny:', a.eval_on_selector_all('.bcard__name', 'els => els.map(e => e.innerText)'))
    print('cartão:', text(a, '.bcard >> nth=0'))
    a.screenshot(path=f'{SHOTS}/01-pessoas.png')
    a.reload()
    a.wait_for_selector('.bcard')
    print('lembrou a pessoa:', a.inner_text('.person.is-on'))
    # novo orçamento dentro da pasta da Alinny já vem com ela de responsável
    a.click('.view__head .btn--primary')
    print('responsável sugerido:', a.input_value('.dialog input[list="owners-new"]'))
    a.wait_for_timeout(200)  # o diálogo acabou de abrir
    a.keyboard.press('Escape')
    a.wait_for_selector('.dialog', state='detached')
    # troca o responsável no cabeçalho do orçamento
    a.click('.bcard:has-text("depósito")')
    a.wait_for_selector('.owner-field__input')
    a.fill('.owner-field__input', 'Laís')
    a.press('.owner-field__input', 'Enter')
    time.sleep(0.3)
    a.screenshot(path=f'{SHOTS}/02-responsavel.png')
    a.click('.bhead__back')
    a.wait_for_selector('.person')
    print('depois de trocar:', a.eval_on_selector_all('.person', 'els => els.map(e => e.innerText.replace(/\\n/g, " "))'))
    a.click('.person:has-text("Todas")')

    # ---- senha ----
    a.click('button[aria-label="Mais opções"]')
    a.click('.menu__item:has-text("Criar senha do quadro")')
    a.fill('#pw-new', 'Obra2026')
    a.fill('#pw-again', 'obra2026')
    a.screenshot(path=f'{SHOTS}/03-criar-senha.png')
    a.click('.dialog__actions .btn--primary')
    time.sleep(0.5)
    print('A depois de criar a senha:', a.locator('.bcard').count(), 'orçamentos; cadeado:', a.locator('.lockmark').count())

    # aparelho B (Alinny), mesmo link, outro navegador
    B = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    bp = B.new_page()
    bp.on('pageerror', lambda e: errors.append(f'B pageerror: {e}'))
    board_url = f'{BASE}#/{board}'
    carry(a, bp, board_url)
    bp.wait_for_selector('.lockcard')
    print('B vê:', text(bp, '.lockcard'))
    bp.screenshot(path=f'{SHOTS}/04-tela-senha-celular.png')
    bp.fill('#lock-pw', 'errada')
    bp.click('.lockcard__go')
    bp.wait_for_selector('.lockcard__error')
    print('senha errada:', bp.inner_text('.lockcard__error'))
    bp.fill('#lock-pw', '  OBRA2026 ')
    bp.click('.lockcard__go')
    bp.wait_for_selector('.bcard, .name-form')
    print('B entrou:', bp.locator('.lockcard').count() == 0)
    bp.screenshot(path=f'{SHOTS}/05-entrou.png')
    # recarrega: não pede de novo
    bp.reload()
    bp.wait_for_selector('.bcard, .name-form')
    print('B depois de recarregar, pede senha?', bp.locator('.lockcard').count() > 0)

    # A troca a senha: A continua, B tem que digitar de novo
    carry(bp, a, board_url)
    a.wait_for_selector('.bcard')
    a.click('.lockmark')
    a.wait_for_selector('#pw-new')
    print('diálogo:', a.inner_text('.pass-status'))
    a.fill('#pw-new', 'nova-senha')
    a.fill('#pw-again', 'nova-senha')
    a.click('.dialog__actions .btn--primary')
    time.sleep(0.5)
    print('A depois de trocar:', a.locator('.bcard').count(), 'orçamentos; pede senha?', a.locator('.lockcard').count() > 0)
    carry(a, bp, board_url)
    bp.wait_for_selector('.lockcard, .bcard')
    print('B depois da troca, pede senha?', bp.locator('.lockcard').count() > 0)
    bp.fill('#lock-pw', 'Obra2026')
    bp.click('.lockcard__go')
    bp.wait_for_selector('.lockcard__error')
    print('senha antiga:', bp.inner_text('.lockcard__error'))
    bp.fill('#lock-pw', 'nova-senha')
    bp.click('.lockcard__go')
    bp.wait_for_selector('.bcard, .name-form')
    print('B entrou com a nova:', bp.locator('.lockcard').count() == 0)

    # gravação de quem não tem a senha é recusada (como faria o Firestore)
    C = b.new_context(locale='pt-BR')
    cp = C.new_page()
    carry(bp, cp, board_url)
    cp.wait_for_selector('.lockcard')
    res = cp.evaluate("""(board) => window.__orcBackend.set('boards/' + board + '/budgets/intruso00000000000', { name: 'x' }).then(() => 'gravou', (e) => e.code)""", board)
    print('intruso tentando gravar:', res)
    res = cp.evaluate("""(board) => window.__orcBackend.update('boards/' + board, { lockV: 0 }).then(() => 'gravou', (e) => e.code)""", board)
    print('intruso tentando tirar a senha:', res)

    # A tira a senha
    carry(bp, a, board_url)
    a.wait_for_selector('.lockmark')
    a.click('.lockmark')
    a.click('.pass-remove')
    a.click('.dialog__actions .btn--danger')
    time.sleep(0.4)
    print('cadeado depois de tirar:', a.locator('.lockmark').count())

    # ---- versão nova ----
    old = json.load(open(VERSION))
    json.dump({'build': 'teste-versao-nova'}, open(VERSION, 'w'))
    a.evaluate('window.__orcUpdates.check()')
    a.wait_for_selector('.updatebar', timeout=5000)
    print('aviso:', text(a, '.updatebar'))
    a.screenshot(path=f'{SHOTS}/06-versao-nova.png')
    a.click('.updatebar .btn')
    a.wait_for_selector('.bcard')
    time.sleep(0.5)
    print('depois de atualizar, endereço limpo:', '?v=' not in a.url and 'v=' not in a.url.split('#')[0], a.url.split('#')[0])
    json.dump(old, open(VERSION, 'w'))

    # ---- appMin: dados num formato mais novo que esta versão ----
    a.evaluate("""(board) => window.__orcBackend.update('boards/' + board, { appMin: 99 })""", board)
    a.wait_for_selector('.center-screen', timeout=8000)
    time.sleep(2.5)
    print('aba antiga:', text(a, '.center-screen'))
    a.evaluate("""(board) => window.__orcBackend.update('boards/' + board, { appMin: 2 })""", board)
    a.wait_for_selector('.bcard, .center-screen .btn')
    if a.locator('.center-screen .btn').count():
        a.click('.center-screen .btn')
    a.wait_for_selector('.bcard')
    print('voltou ao normal:', a.locator('.bcard').count(), 'orçamentos')

    print('errors:', '\n'.join(e for e in errors if 'TUNNEL' not in e) or 'none')
    b.close()
