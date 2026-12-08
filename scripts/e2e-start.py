# Página inicial pública (modo local): o endereço do site não abre quadro sozinho, a lista
# "Neste aparelho", tirar o quadro do aparelho e criar quadro já com senha.
import os, time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
SHOTS = '/tmp/shots/start'
os.makedirs(SHOTS, exist_ok=True)
errors = []


def carry(src, dst, url):
    db = src.evaluate('localStorage.getItem("orc-local-db-v1")')
    dst.goto('about:blank')
    dst.goto(BASE + '#/novo')
    dst.evaluate('d => localStorage.setItem("orc-local-db-v1", d)', db)
    dst.goto(url)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    A = b.new_context(viewport={'width': 1280, 'height': 860}, locale='pt-BR')
    a = A.new_page()
    a.on('pageerror', lambda e: errors.append(f'A: {e}'))
    a.goto(BASE + '#/novo')
    a.evaluate('localStorage.clear()')

    # endereço do site, sem nada neste aparelho
    a.goto(BASE)
    a.wait_for_selector('.start')
    print('página inicial:', a.inner_text('.start__title'), '| lista no aparelho:', a.locator('.myboard').count())
    a.screenshot(path=f'{SHOTS}/01-inicio.png', full_page=True)

    # cria um quadro com senha
    a.click('.start__actions .btn--primary')
    a.wait_for_selector('.landing__form')
    print('nome do quadro vem em branco:', a.input_value('.landing__form input >> nth=0') == '')
    a.fill('.landing__form input >> nth=0', 'Compras da obra Centro')
    a.fill('.landing__form input >> nth=1', 'Marcos')
    a.fill('#new-board-pw', 'abc')
    print('senha curta bloqueia:', a.is_disabled('.landing__form .btn--primary'))
    a.fill('#new-board-pw', 'obra-centro')
    a.screenshot(path=f'{SHOTS}/02-criar.png', full_page=True)
    a.click('.landing__form .btn--primary')
    a.wait_for_selector('.dialog')
    time.sleep(0.5)
    print('depois de criar:', a.inner_text('.dialog__title'), '|', a.inner_text('.dialog .dialog__text >> nth=0')[:90])
    print('quem criou entrou sem digitar a senha:', a.locator('.lockcard').count() == 0, '| cadeado:', a.locator('.lockmark').count())
    a.screenshot(path=f'{SHOTS}/03-pronto.png')
    a.keyboard.press('Escape')
    board = a.url.split('#/')[1].split('/')[0]

    # outra pessoa, outro aparelho: precisa da senha
    B = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    bp = B.new_page()
    carry(a, bp, f'{BASE}#/{board}')
    bp.wait_for_selector('.lockcard')
    print('outro aparelho pede senha:', True)

    # volta ao endereço do site: não abre o quadro sozinho, mostra na lista
    a.goto(BASE)
    a.wait_for_selector('.start')
    time.sleep(0.3)
    print('endereço do site abriu o quadro sozinho?', '#/' in a.url and len(a.url.split('#/')[1]) > 5)
    print('neste aparelho:', a.eval_on_selector_all('.myboard__name', 'els => els.map(e => e.innerText)'))
    a.screenshot(path=f'{SHOTS}/04-neste-aparelho.png', full_page=True)
    a.click('.myboard__open')
    a.wait_for_selector('.top')

    # tirar deste aparelho: sai da lista e a senha volta a ser pedida aqui
    a.click('button[aria-label="Mais opções"]')
    a.click('.menu__item:has-text("Tirar este quadro deste aparelho")')
    a.click('.dialog__actions .btn--primary')
    a.wait_for_selector('.start')
    time.sleep(0.3)
    print('lista depois de tirar:', a.locator('.myboard').count())
    a.goto(f'{BASE}#/{board}')
    a.wait_for_selector('.lockcard, .top')
    print('reabrindo pelo link, pede senha de novo:', a.locator('.lockcard').count() > 0)

    print('errors:', '\n'.join(errors) or 'none')
    b.close()
