# Primeiro acesso de quem só recebeu o link: pede o nome (não fecha sem nome) e compartilha.
import time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    pg = ctx.new_page()
    pg.goto(BASE + '#/novo')
    pg.evaluate('localStorage.clear()')
    pg.goto(BASE + '#/novo')
    pg.fill('.landing__form input >> nth=0', 'Orçamentos SA')
    pg.fill('.landing__form input >> nth=1', 'Christopher')
    pg.click('.landing__form .btn')
    pg.wait_for_selector('.empty__title')
    pg.wait_for_selector('.dialog__title')  # aviso "Seu quadro está pronto"
    pg.keyboard.press('Escape')
    pg.wait_for_selector('.dialog', state='detached')
    board = pg.url.split('#/')[1].split('/')[0]
    # simula alguém que só recebeu o link: aparelho sem nome guardado
    pg.evaluate("localStorage.setItem('orc:me', 'null')")
    pg.reload()
    pg.wait_for_selector('.dialog')
    print('dialog:', pg.inner_text('.dialog__title'))
    pg.keyboard.press('Escape')
    time.sleep(0.2)
    print('still open after Esc:', pg.locator('.dialog').count() == 1)
    pg.screenshot(path='/tmp/shots/50-m-name.png')
    pg.fill('.name-form input', 'Alinny')
    pg.click('.name-form .btn--primary')
    time.sleep(0.3)
    print('closed:', pg.locator('.dialog').count() == 0)
    pg.click('.top__share')
    time.sleep(0.3)
    print('share link:', pg.input_value('#share-url'))
    pg.screenshot(path='/tmp/shots/51-m-share.png')
    b.close()
