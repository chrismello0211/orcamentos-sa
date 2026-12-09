# Duas pessoas no mesmo quadro (modo local): presença, orçamento novo aparecendo na outra aba,
# cotação refletida na hora (com destaque) e lista geral atualizada.
import time
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 820}, locale='pt-BR')
    a = ctx.new_page()
    a.goto(BASE + '#/novo')
    a.evaluate('localStorage.clear(); sessionStorage.clear()')
    a.goto(BASE + '#/novo')
    a.fill('.landing__form input >> nth=0', 'Orçamentos SA')
    a.fill('.landing__form input >> nth=1', 'Priscila')
    a.click('.landing__form .btn')
    a.wait_for_selector('.empty__title')
    a.wait_for_selector('.dialog__title')  # aviso "Seu quadro está pronto"
    a.keyboard.press('Escape')
    a.wait_for_selector('.dialog', state='detached')
    board = a.url.split('#/')[1].split('/')[0]

    # segunda pessoa (outra aba, outro "aparelho"), já na lista de orçamentos
    bpage = ctx.new_page()
    bpage.add_init_script("sessionStorage.setItem('orc:client', 'clientB123456789')")
    bpage.goto(f'{BASE}#/{board}')
    bpage.wait_for_selector('.empty__title')
    bpage.click('button[aria-label="Mais opções"]')
    bpage.click('text=Trocar meu nome')
    bpage.fill('.name-form input', 'Alinny')
    bpage.click('.name-form .btn--primary')

    # A cria um orçamento; B vê aparecer
    a.bring_to_front()
    a.click('.empty .btn--primary')
    a.fill('.dialog input.input >> nth=0', 'Orçamento Priscila, banheiro')
    a.click('.dialog .segmented__opt >> text=SA')
    a.click('.check-line input')  # sem colar lista agora
    a.click('.dialog__actions .btn--primary')
    a.wait_for_selector('.quickadd__name')
    a.fill('.quickadd__name', '10 sacos de cimento CP-II')
    a.press('.quickadd__name', 'Enter')
    a.fill('.quickadd__name', 'Areia média')
    a.fill('.quickadd__qty', '3')
    a.fill('.quickadd__unit', 'm3')
    a.press('.quickadd__name', 'Enter')
    a.wait_for_selector('.row >> nth=1')
    time.sleep(0.3)
    print('B vê orçamento:', bpage.inner_text('.bcard >> nth=0').replace('\n', ' | '))
    a.evaluate('document.dispatchEvent(new Event("visibilitychange"))')
    time.sleep(0.8)
    print('B vê presença:', bpage.eval_on_selector_all('.presence .avatar', 'els => els.map(e => e.title)'))

    # B abre o mesmo orçamento e cota; A vê na hora, com destaque
    bpage.click('.bcard >> nth=0')
    bpage.wait_for_selector('.row')
    bpage.click('.row >> nth=0 >> .qchip--add')
    bpage.fill('.qform input[role=combobox]', 'Leroy Merlin')
    bpage.fill('.qform__price input', '34,90')
    bpage.click('.qform .btn--primary')
    time.sleep(0.25)
    print('A vê cotação:', a.inner_text('.row >> nth=0 >> .cell--quotes').replace('\n', ' '))
    print('A destaque:', a.eval_on_selector('.row >> nth=0', 'e => e.className'))
    a.screenshot(path='/tmp/shots/20-sync-a.png')
    a.click('.row >> nth=0 >> .row__title')
    a.wait_for_selector('.qcard__meta')
    print('quem cotou:', a.inner_text('.qcard__meta'))
    a.keyboard.press('Escape')

    # A escolhe a loja; B vê "Loja escolhida"
    a.click('.row >> nth=0 >> .row__title')
    a.click('.qcard__pick >> nth=0')
    a.keyboard.press('Escape')
    time.sleep(0.3)
    print('B vê loja escolhida:', bpage.inner_text('.row >> nth=0 >> .cell--decision').replace('\n', ' '))

    # B vai para a lista geral e vê o preço
    bpage.keyboard.press('Escape')
    bpage.click('.tab:has-text("Lista geral")')
    bpage.wait_for_selector('.grow')
    print('B lista geral:', bpage.inner_text('.grow:has-text("Cimento")').replace('\n', ' | '))
    b.close()
