# PWA (modo local): instalável (manifesto com o quadro, service worker), abre sem internet,
# tela de abrir pelo link e instruções de instalação no iPhone.
import json, os, time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
SHOTS = '/tmp/shots/pwa'
os.makedirs(SHOTS, exist_ok=True)
errors = []

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 860}, locale='pt-BR')
    pg = ctx.new_page()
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
    board = pg.url.split('#/')[1].split('/')[0]
    pg.evaluate("window.__orcSession.actions.createBudget({ name: 'Orçamento teste', owner: 'Priscila', items: [{ name: 'Cimento', qty: 2, unit: 'saco' }] })")
    pg.wait_for_selector('.bcard')

    # service worker ativo e controlando a página
    pg.evaluate('navigator.serviceWorker.ready.then(() => 0)')
    pg.reload()
    pg.wait_for_selector('.bcard')
    print('controlada pelo service worker:', pg.evaluate('!!navigator.serviceWorker.controller'))

    cdp = ctx.new_cdp_session(pg)
    m = cdp.send('Page.getAppManifest')
    data = json.loads(m.get('data') or '{}')
    print('manifesto:', m.get('url', '')[:20], '| start_url termina com o quadro:', data.get('start_url', '').endswith(f'#/{board}'), '| nome:', data.get('name'))
    print('erros do manifesto:', m.get('errors'))
    inst = cdp.send('Page.getInstallabilityErrors')
    print('impede instalar:', inst.get('installabilityErrors'))

    # sem internet: abre do cache
    ctx.set_offline(True)
    pg.reload()
    pg.wait_for_selector('.bcard', timeout=10000)
    print('sem internet, abriu:', pg.inner_text('.bcard__name'))
    pg.click('.bcard')
    pg.wait_for_selector('.row')
    print('sem internet, orçamento:', pg.inner_text('.row .row__title'))
    ctx.set_offline(False)

    # instalar pelo menu (sem pedido do navegador aqui: mostra o passo a passo)
    pg.click('button[aria-label="Mais opções"]')
    pg.click('.menu__item:has-text("Instalar o app")')
    pg.wait_for_selector('.install__steps')
    print('passos (computador):', [x.replace('\n', ' ') for x in pg.eval_on_selector_all('.install__steps li', 'els => els.map(e => e.innerText)')])
    pg.screenshot(path=f'{SHOTS}/01-instalar-computador.png')

    # endereço do site sem o quadro: tela de abrir pelo link
    other = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    o = other.new_page()
    o.goto(BASE)
    o.wait_for_selector('.start')
    print('sem quadro:', o.inner_text('.start__title'))
    o.screenshot(path=f'{SHOTS}/02-abrir-pelo-link.png', full_page=True)
    o.fill('.start__link input', 'oi, segue o link http://localhost:8765/?local#/xx')
    o.click('.start__link .btn')
    print('link errado:', o.inner_text('.lockcard__error'))
    o.fill('.start__link input', f'segue o link: http://localhost:8765/?local#/{board}')
    o.click('.start__link .btn')
    time.sleep(0.5)  # (no modo local o quadro só existe no navegador de quem criou)
    print('abriu o quadro pelo link:', o.url.endswith(f'#/{board}'))

    # iPhone (Safari): instruções de "Adicionar à Tela de Início"
    ios = b.new_context(
        viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR',
        user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    )
    i = ios.new_page()
    i.goto(BASE + '#/novo')
    db = pg.evaluate('localStorage.getItem("orc-local-db-v1")')
    i.evaluate('d => { localStorage.setItem("orc-local-db-v1", d); localStorage.setItem("orc:me", JSON.stringify({ name: "Alinny" })); }', db)
    i.goto(f'{BASE}#/{board}')
    i.wait_for_selector('.bcard')
    i.click('button[aria-label="Mais opções"]')
    i.click('.menu__item:has-text("Instalar o app")')
    i.wait_for_selector('.install__steps')
    print('passos (iPhone):', [x.replace('\n', ' ') for x in i.eval_on_selector_all('.install__steps li', 'els => els.map(e => e.innerText)')])
    i.screenshot(path=f'{SHOTS}/03-instalar-iphone.png')

    print('errors:', '\n'.join(e for e in errors if 'TUNNEL' not in e) or 'none')
    b.close()
