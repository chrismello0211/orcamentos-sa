# Teste de ponta a ponta (modo local): ler orçamento da loja.
# A IA é substituída por respostas fixas (no formato que a leitura devolve; lojas e números
# fictícios), para testar a tela de conferência, a ligação com os materiais e o que é salvo.
# Os arquivos de /tmp/samples só servem de anexo (a resposta é sempre a fixa).
# Uso: python3 scripts/e2e-import.py  (com o servidor em dist na porta 8765)
import json, time, os
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8765/?local'
SHOTS = '/tmp/shots/imp'
SAMPLES = '/tmp/samples'
os.makedirs(SHOTS, exist_ok=True)
errors = []

FIX = {
    'foto': {
        'docType': 'orcamento',
        'supplier': {'name': 'BOA OBRA COMERCIO DE MATERIAL', 'cnpj': '11222333000181', 'phone': '8330001234', 'email': 'vendas.boaobra@gmail.com',
                     'address': 'RUA DAS FLORES, 100 - CENTRO', 'city': 'João Pessoa', 'state': 'PB', 'seller': 'MARIA'},
        'number': '0000012345', 'date': '2026-10-24',
        'items': [
            {'desc': 'TIJOLO 8F', 'qty': 700, 'unit': 'UN', 'unitPrice': 1.7, 'total': 1190, 'kind': 'material'},
            {'desc': 'AREIA (SACO)', 'qty': 104, 'unit': 'SC', 'unitPrice': 7, 'total': 728, 'kind': 'material', 'matchNote': 'pedido em m³, loja cotou em sacos'},
            {'desc': 'ARMACAO 3/8 X 17 X 7 (METRO)', 'qty': 3, 'unit': 'UN', 'unitPrice': 43, 'total': 129, 'kind': 'material'},
            {'desc': 'CIMENTO 50kg (a vista)', 'qty': 5, 'unit': 'UN', 'unitPrice': 48, 'total': 240, 'kind': 'material', 'notes': 'preço à vista'},
        ],
        'subtotal': 2287, 'discount': 0, 'total': 2287,
    },
    'madeira': {
        'docType': 'orcamento',
        'supplier': {'name': 'MADEIREIRA RIO VERDE', 'phone': '(81) 9 9000.1111', 'address': 'AV. CENTRAL, 50', 'city': 'Recife', 'state': 'PE'},
        'customer': {'name': 'CONDOMINIO EXEMPLO'},
        'number': '1001/2026', 'date': '2026-12-08', 'validityDays': 5, 'payment': 'À combinar', 'delivery': 'À combinar',
        'items': [
            {'desc': 'EUCALIPTO TRATADO 14/16 7M', 'qty': 20, 'unit': None, 'unitPrice': None, 'total': 8680, 'kind': 'material'},
            {'desc': 'FRETE', 'total': 400, 'kind': 'frete'},
        ],
        'total': 9080,
    },
    'texto': {
        'docType': 'mensagem',
        'supplier': {'name': 'Depósito São José', 'phone': '83 99999-1234'},
        'items': [
            {'desc': 'Cimento CP II 50kg', 'qty': 10, 'unit': 'sc', 'unitPrice': 46.5, 'total': 465, 'kind': 'material'},
            {'desc': 'Brita 19', 'qty': 2, 'unit': 'm3', 'unitPrice': 150, 'total': 300, 'kind': 'material'},
        ],
        'freight': 50, 'total': 815,
    },
    # partes do mesmo material em linhas separadas (a IA liga as duas ao mesmo material)
    'partes': {
        'docType': 'orcamento',
        'supplier': {'name': 'Pedreira Exemplo', 'phone': '83 98888-0000'},
        'items': [
            {'desc': 'BRITA 1 - CARGA 1', 'qty': 1, 'unit': 'M3', 'unitPrice': 140, 'total': 140, 'kind': 'material', 'matchNote': 'parte do mesmo material'},
            {'desc': 'BRITA 1 - CARGA 2', 'qty': 1, 'unit': 'M3', 'unitPrice': 150, 'total': 150, 'kind': 'material', 'matchNote': 'parte do mesmo material'},
            {'desc': 'CIMENTO CP II 50KG', 'qty': 10, 'unit': 'SC', 'unitPrice': 47, 'total': 470, 'kind': 'material'},
        ],
        'total': 760,
    },
}

MOCK = """
window.__fixtures = %s;
window.__orcMockReader = async (parts, ctx) => {
  window.__lastPrompt = ctx.prompt;
  await new Promise((r) => setTimeout(r, window.__mockDelay ?? 900));
  if (window.__mockFail) {
    const e = new Error('A leitura automática ainda não foi ativada.');
    e.code = window.__mockFail;
    throw e;
  }
  const names = parts.map((p) => p.name).join(' ');
  const F = structuredClone(window.__fixtures);
  const id = (re) => (ctx.items.find((i) => re.test(i.name)) || {}).id || null;
  if (/foto/.test(names)) {
    F.foto.items[0].itemId = id(/tijolo/i); F.foto.items[0].matchConfidence = 0.92;
    F.foto.items[1].itemId = id(/areia/i); F.foto.items[1].matchConfidence = 0.8;
    return F.foto;
  }
  if (/madeira/.test(names)) return F.madeira;
  if (/partes/.test(names)) {
    const brita = id(/brita/i);
    F.partes.items.forEach((it, i) => { it.itemId = i < 2 ? brita : id(/cimento/i); it.matchConfidence = 0.9; });
    return F.partes;
  }
  return F.texto;
};
""" % json.dumps(FIX)

LIST = "\n".join([
    "Tijolo cerâmico 8 furos\t1000\tun",
    "Areia média\t3\tm³",
    "Cimento CP II 50 kg\t10\tsaco",
    "Coluna armada 7x17 3/8\t3\tun",
    "Vergalhão 5/16\t12\tbarra",
    "Brita 1\t2\tm³",
])


def lines_state(pg):
    return pg.eval_on_selector_all(
        '.iline',
        """els => els.map(e => {
          const sel = e.querySelector('.iline__select');
          const opt = sel && sel.selectedOptions[0];
          return {
            desc: (e.querySelector('.iline__desc') || {}).value,
            nums: [...e.querySelectorAll('.iline__nums input')].map(i => i.value).join(' | ') + ' = ' + ((e.querySelector('.iline__total') || {}).textContent || ''),
            map: opt ? opt.textContent : null,
            save: (e.querySelector('.iline__save') || {}).textContent || null,
            cls: e.className,
          };
        })""",
    )


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 920}, locale='pt-BR')
    ctx.add_init_script(MOCK)
    pg = ctx.new_page()
    pg.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    pg.goto(BASE + '#/novo')
    pg.evaluate('localStorage.clear()')
    pg.goto(BASE + '#/novo')
    pg.fill('.landing__form input >> nth=0', 'Obras SA')
    pg.fill('.landing__form input >> nth=1', 'Laís')
    pg.click('.landing__form .btn')
    pg.wait_for_selector('.dialog__title')
    time.sleep(0.2)
    pg.keyboard.press('Escape')
    pg.wait_for_selector('.dialog', state='detached')

    # orçamento com a lista da Priscila
    pg.click('.empty .btn--primary')
    pg.fill('.dialog input.input >> nth=0', 'Salão: alvenaria')
    pg.click('.dialog .segmented__opt >> text=SA')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.paste__area')
    pg.fill('.paste__area', LIST)
    pg.wait_for_selector('.paste__row')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.row')
    time.sleep(0.4)
    print('materiais:', pg.locator('.row').count())
    pg.screenshot(path=f'{SHOTS}/01-orcamento.png')

    # 1) foto de tela (DAV)
    pg.click('.bhead__read')
    pg.wait_for_selector('.imp-drop')
    pg.screenshot(path=f'{SHOTS}/02-escolher.png')
    pg.evaluate('window.__mockDelay = 2200')
    pg.set_input_files('.imp-drop input[type=file]', f'{SAMPLES}/orcamento-foto.jpg')
    pg.wait_for_selector('.imp-reading')
    time.sleep(0.9)
    pg.screenshot(path=f'{SHOTS}/03-lendo.png')
    pg.wait_for_selector('.imp-review', timeout=15000)
    time.sleep(0.4)
    print('prompt tem a lista:', 'Tijolo cerâmico 8 furos' in pg.evaluate('window.__lastPrompt'))
    print('resumo:', pg.inner_text('.imp-readsum'))
    print('loja:', pg.eval_on_selector('.imp-sup__select', 'e => e.selectedOptions[0].textContent'))
    for l in lines_state(pg):
        print('  linha:', json.dumps(l, ensure_ascii=False))
    print('conversão areia:', pg.inner_text('.iline__conv').replace('\n', ' | ') if pg.locator('.iline__conv').count() else None)
    print('totais:', pg.inner_text('.imp-totals__list').replace('\n', ' | '))
    pg.screenshot(path=f'{SHOTS}/04-conferir.png')
    pg.screenshot(path=f'{SHOTS}/04b-conferir-inteiro.png', full_page=True)
    pg.locator('.imp__scroll--review').evaluate('e => e.scrollTo(0, 99999)')
    time.sleep(0.2)
    pg.screenshot(path=f'{SHOTS}/04c-conferir-fim.png')
    pg.click('.imp__actions .btn--primary')
    pg.wait_for_selector('.imp', state='detached')
    print('aviso:', pg.inner_text('.toasts'))
    time.sleep(0.8)
    st = pg.evaluate("""() => {
      const s = window.__orcSession.store.get();
      const sup = Object.values(s.suppliers).find(x => /BOA OBRA/i.test(x.name));
      const qs = Object.values(s.quotes).filter(q => q.supplierId === sup.id).map(q => [s.items[q.itemId].name, q.price, q.docQty, q.docUnit, q.docDesc, q.notes]);
      return { sup: { name: sup.name, cnpj: sup.cnpj, phone: sup.phone, contact: sup.contact, email: sup.email, address: sup.address }, qs, docs: Object.values(s.docs).map(d => ({ n: d.number, type: d.type, lines: d.lines.length, files: (d.files||[]).length, total: d.total })), freights: s.budgets[s.budgetId].freights || null };
    }""")
    print('salvo:', json.dumps(st, ensure_ascii=False, indent=1))
    time.sleep(1.2)  # arquivo original vai para o "armazenamento" depois
    print('arquivos guardados:', pg.evaluate("Object.values(window.__orcSession.store.get().docs).map(d => (d.files||[]).map(f => f.name + ' ' + f.size))"))

    # cotação mostra de onde veio
    pg.click('.row:has-text("Areia") .row__title')
    pg.wait_for_selector('.qcard__doc')
    print('na cotação:', pg.inner_text('.qcard__doc'))
    with ctx.expect_page() as newp:
        pg.click('.qcard__doclink')
    np_ = newp.value
    np_.wait_for_load_state()
    time.sleep(0.6)
    print('abriu original:', np_.url[:30], np_.evaluate('document.contentType'))
    np_.close()
    pg.screenshot(path=f'{SHOTS}/05-cotacao.png')
    pg.keyboard.press('Escape')

    # 2) PDF feito no Word: item que não está no orçamento + frete
    pg.evaluate('window.__mockDelay = 400')
    pg.click('.bhead__read')
    pg.set_input_files('.imp-drop input[type=file]', f'{SAMPLES}/orcamento-madeira.pdf')
    pg.wait_for_selector('.imp-review')
    time.sleep(0.4)
    print('pendente:', pg.inner_text('.imp-pending p'))
    for l in lines_state(pg):
        print('  linha:', json.dumps(l, ensure_ascii=False))
    pg.click('.imp__actions .btn--primary')  # sem decidir: mostra o que falta
    time.sleep(0.3)
    print('bloqueio:', pg.inner_text('.imp__block'))
    pg.screenshot(path=f'{SHOTS}/06-pdf-pendente.png')
    pg.click('.imp-pending__actions .btn >> nth=0')
    time.sleep(0.2)
    print('nome do novo:', pg.input_value('.iline__new input'))
    print('frete marcado:', pg.is_checked('.imp-totals .imp-check input >> nth=0'), pg.input_value('#imp-freight'))
    pg.screenshot(path=f'{SHOTS}/07-pdf-pronto.png')
    pg.click('.imp__actions .btn--primary')
    pg.wait_for_selector('.imp', state='detached')
    time.sleep(0.8)
    st = pg.evaluate("""() => {
      const s = window.__orcSession.store.get();
      const sup = Object.values(s.suppliers).find(x => /RIO VERDE/i.test(x.name));
      const it = Object.values(s.items).find(i => /eucalipto/i.test(i.name));
      const q = Object.values(s.quotes).find(q => q.supplierId === sup.id);
      return { sup: sup.name, item: it && [it.name, it.qty, it.unit], quote: q && q.price, freights: s.budgets[s.budgetId].freights };
    }""")
    print('salvo 2:', json.dumps(st, ensure_ascii=False))
    pg.click('.subtab:has-text("Onde comprar")')
    time.sleep(0.6)
    print('onde comprar fala do frete:', 'do orçamento nº 1001/2026' in pg.inner_text('main'))
    pg.screenshot(path=f'{SHOTS}/08-onde-comprar.png', full_page=True)
    pg.click('.subtab:has-text("Materiais")')
    time.sleep(0.3)

    # 2b) mesma foto de novo: avisa que já foi lida; preço lido errado chama atenção
    pg.evaluate("window.__fixtures.foto.items[3].unitPrice = 480; window.__fixtures.foto.items[3].total = 2400; window.__fixtures.foto.subtotal = 4447; window.__fixtures.foto.total = 4447;")
    pg.click('.bhead__read')
    pg.set_input_files('.imp-drop input[type=file]', f'{SAMPLES}/orcamento-foto.jpg')
    pg.wait_for_selector('.imp-review')
    time.sleep(0.3)
    print('aviso de repetido:', pg.inner_text('.imp-review__form > .imp-alert >> nth=0') if pg.locator('.imp-review__form > .imp-alert').count() else None)
    print('avisos da linha do cimento:', pg.inner_text('.iline >> nth=3 >> .iline__hint').replace('\n', ' '))
    pg.screenshot(path=f'{SHOTS}/07b-repetido.png')
    pg.click('.imp__bar .icon-btn')
    pg.click('.dialog__actions .btn--danger')
    pg.wait_for_selector('.imp', state='detached')

    # 3) texto colado (mensagem de WhatsApp)
    pg.click('.bhead__read')
    pg.click('.imp-paste__toggle')
    pg.fill('.imp-paste__area', 'Bom dia! Cimento CP II 50kg R$ 46,50 (10 sc)\nBrita 19 m3 R$ 150,00 (2)\nFrete R$ 50')
    pg.click('.imp-paste__body .btn')
    pg.wait_for_selector('.imp-review')
    time.sleep(0.3)
    for l in lines_state(pg):
        print('  linha:', json.dumps(l, ensure_ascii=False))
    pg.screenshot(path=f'{SHOTS}/09-texto.png')
    pg.select_option('.iline.is-pending .iline__select', label='Brita 1 — 2 m³')
    pg.click('.imp__actions .btn--primary')
    pg.wait_for_selector('.imp', state='detached')
    time.sleep(0.5)

    # documentos lidos
    pg.click('.bhead__tools .menu button')
    pg.click('.menu__item:has-text("Documentos lidos")')
    pg.wait_for_selector('.doclist__item')
    print('documentos:', pg.locator('.doclist__item').count())
    print('primeiro:', pg.inner_text('.doclist__item >> nth=0').replace('\n', ' | '))
    pg.screenshot(path=f'{SHOTS}/10-documentos.png')
    pg.keyboard.press('Escape')

    # soltar um arquivo em cima do orçamento abre a leitura
    pg.evaluate("""() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['Cimento 50kg R$ 47,00'], 'zap.txt', { type: 'text/plain' }));
      const fire = (type) => document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      fire('dragenter'); fire('dragover');
      window.__dropHint = !!document.querySelector('.drophint');
      fire('drop');
    }""")
    print('aviso de soltar apareceu:', pg.evaluate('window.__dropHint'))
    pg.wait_for_selector('.imp-review')
    print('soltar abriu a conferência:', pg.locator('.iline').count(), 'linhas')
    pg.click('.imp__bar .icon-btn')
    pg.click('.dialog__actions .btn--danger')
    pg.wait_for_selector('.imp', state='detached')

    # apagar o documento da mensagem desfaz os preços dele
    before = pg.evaluate("Object.keys(window.__orcSession.store.get().quotes).length")
    pg.click('.bhead__tools .menu button')
    pg.click('.menu__item:has-text("Documentos lidos")')
    pg.wait_for_selector('.doclist__item')
    pg.click('.doclist__item:has-text("Depósito São José") .icon-btn')
    print('confirmação:', pg.inner_text('.dialog-layer >> nth=-1').replace('\n', ' | '))
    pg.click('.dialog__actions .btn--danger')
    time.sleep(0.5)
    after = pg.evaluate("Object.keys(window.__orcSession.store.get().quotes).length")
    print('cotações antes/depois de apagar o documento:', before, after, '| documentos:', pg.locator('.doclist__item').count())
    pg.click('.toast__action')
    time.sleep(0.5)
    print('desfeito:', pg.evaluate("Object.keys(window.__orcSession.store.get().quotes).length"), '| documentos:', pg.locator('.doclist__item').count())
    pg.keyboard.press('Escape')
    pg.wait_for_selector('.dialog-layer', state='detached')

    # 3b) partes do mesmo material em duas linhas: um preço só (soma ÷ quantidade)
    pg.evaluate("""() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['brita em duas cargas'], 'partes.txt', { type: 'text/plain' }));
      const fire = (type) => document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      fire('dragenter'); fire('dragover'); fire('drop');
    }""")
    pg.wait_for_selector('.imp-review')
    time.sleep(0.3)
    for l in lines_state(pg):
        print('  linha partes:', json.dumps(l, ensure_ascii=False))
    print('aviso de soma:', pg.inner_text('.iline >> nth=0 >> .iline__hint'))
    pg.screenshot(path=f'{SHOTS}/13-partes.png')
    # tirar a segunda parte e ligar de novo: pergunta se soma
    pg.select_option('.iline >> nth=1 >> .iline__select', value='__skip')
    print('só a primeira:', pg.inner_text('.iline >> nth=0 >> .iline__save'))
    pg.select_option('.iline >> nth=1 >> .iline__select', label='Brita 1 — 2 m³ (na linha 1)')
    pg.wait_for_selector('.dialog__title')
    print('pergunta:', pg.inner_text('.dialog__title'), '|', pg.inner_text('.dialog__actions').replace('\n', ' | '))
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.dialog-layer', state='detached')
    print('somadas de novo:', pg.inner_text('.iline >> nth=1 >> .iline__save'))
    # "Só nesta linha": o material sai da outra linha, que volta a pedir decisão
    pg.select_option('.iline >> nth=1 >> .iline__select', label='Cimento CP II 50 kg — 10 sacos (na linha 3)')
    pg.wait_for_selector('.dialog__title')
    pg.click('.dialog__actions .btn:has-text("Só nesta linha")')
    pg.wait_for_selector('.dialog-layer', state='detached')
    print('linha 3 depois de trocar:', pg.get_attribute('.iline >> nth=2', 'class'))
    # cancelar não muda nada
    pg.select_option('.iline >> nth=2 >> .iline__select', label='Cimento CP II 50 kg — 10 sacos (na linha 2)')
    pg.wait_for_selector('.dialog__title')
    pg.click('.dialog__actions .btn:has-text("Cancelar")')
    pg.wait_for_selector('.dialog-layer', state='detached')
    print('cancelar manteve:', pg.get_attribute('.iline >> nth=2', 'class'), '| lista mostra:', pg.eval_on_selector('.iline >> nth=2 >> .iline__select', 'e => e.selectedOptions[0]?.textContent'))
    # volta ao certo: brita somada (linhas 1 e 2) e cimento na 3
    pg.select_option('.iline >> nth=1 >> .iline__select', label='Brita 1 — 2 m³ (na linha 1)')
    pg.click('.dialog__actions .btn--primary')
    pg.wait_for_selector('.dialog-layer', state='detached')
    pg.select_option('.iline >> nth=2 >> .iline__select', label='Cimento CP II 50 kg — 10 sacos')
    pg.click('.imp__actions .btn--primary')
    pg.wait_for_selector('.imp', state='detached')
    time.sleep(0.5)
    print('partes salvo:', pg.evaluate("""() => { const s = window.__orcSession.store.get(); const sup = Object.values(s.suppliers).find(x => /Pedreira/.test(x.name)); const doc = Object.values(s.docs).find(r => r.supplierId === sup.id); return { quotes: Object.values(s.quotes).filter(q => q.supplierId === sup.id).map(q => [s.items[q.itemId].name, q.price, q.docQty, q.notes]), registro: doc.lines.map(l => [l.desc, l.action, !!l.itemId]) }; }"""))

    # 4) leitura desligada: preencher à mão
    pg.evaluate("window.__mockFail = 'off'")
    pg.click('.bhead__read')
    pg.set_input_files('.imp-drop input[type=file]', f'{SAMPLES}/proposta-telecom.pdf')
    pg.wait_for_selector('.imp-error')
    print('erro:', pg.inner_text('.imp-error__title'))
    pg.screenshot(path=f'{SHOTS}/11-desligada.png')
    pg.click('.imp-error .btn:has-text("Preencher à mão")')
    pg.wait_for_selector('.imp-review')
    pg.click('.imp-addline')
    pg.fill('.iline__desc', 'Vergalhão CA-50 5/16 barra 12m')
    pg.fill('.iline__qty', '12')
    pg.fill('.iline__price input', '38,90')
    pg.click('.imp-sup__namefield input')
    pg.fill('.imp-sup__namefield input', 'Ferro & Aço Ltda')
    pg.select_option('.iline__select', label='Vergalhão 5/16 — 12 barras')
    time.sleep(0.2)
    for l in lines_state(pg):
        print('  linha manual:', json.dumps(l, ensure_ascii=False))
    pg.screenshot(path=f'{SHOTS}/12-manual.png')
    pg.click('.imp__actions .btn--primary')
    pg.wait_for_selector('.imp', state='detached')
    time.sleep(0.5)
    print('manual salvo:', pg.evaluate("""() => { const s = window.__orcSession.store.get(); const sup = Object.values(s.suppliers).find(x => /Ferro/.test(x.name)); return Object.values(s.quotes).filter(q => q.supplierId === sup.id).map(q => [s.items[q.itemId].name, q.price]); }"""))
    # 4b) texto colado com a leitura desligada: as linhas com preço já vêm separadas
    pg.click('.bhead__read')
    pg.click('.imp-paste__toggle')
    pg.fill('.imp-paste__area', 'Bom dia! Segue orçamento:\nCimento CP II 50kg - 10 sc - R$ 46,50\nTijolo 8 furos milheiro R$ 850,00\nFrete R$ 50,00')
    pg.click('.imp-paste__body .btn')
    pg.wait_for_selector('.imp-error')
    pg.click('.imp-error .btn:has-text("Preencher à mão")')
    pg.wait_for_selector('.imp-review')
    for l in lines_state(pg):
        print('  linha sem IA:', json.dumps(l, ensure_ascii=False))
    print('frete sem IA:', pg.input_value('#imp-freight'))
    pg.click('.imp__bar .icon-btn')
    pg.click('.dialog__actions .btn--danger')
    pg.wait_for_selector('.imp', state='detached')
    pg.evaluate('window.__mockFail = null')

    # 5) celular
    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    m.add_init_script(MOCK)
    mp = m.new_page()
    mp.on('pageerror', lambda e: errors.append(f'pageerror (cel): {e}'))
    # leva o banco local para o celular (mesma origem, outro contexto)
    dump = pg.evaluate("localStorage.getItem('orc-local-db-v1')")
    mp.goto('http://localhost:8765/?local#/')
    mp.evaluate("([k, v]) => localStorage.setItem(k, v)", ['orc-local-db-v1', dump])
    mp.evaluate("localStorage.setItem('orc:me', JSON.stringify({name: 'Alinny'}))")
    mp.goto(pg.url)
    mp.wait_for_selector('.bhead__read')
    mp.screenshot(path=f'{SHOTS}/20-cel-orcamento.png')
    mp.click('.bhead__read')
    mp.wait_for_selector('.imp-drop')
    mp.screenshot(path=f'{SHOTS}/21-cel-escolher.png')
    mp.set_input_files('.imp-drop input[type=file]', f'{SAMPLES}/orcamento-foto.jpg')
    mp.wait_for_selector('.imp-review')
    time.sleep(0.4)
    mp.screenshot(path=f'{SHOTS}/22-cel-conferir.png')
    mp.screenshot(path=f'{SHOTS}/22b-cel-conferir-inteiro.png', full_page=True)
    mp.locator('.imp__scroll--review').evaluate('e => e.scrollTo(0, 99999)')
    time.sleep(0.2)
    mp.screenshot(path=f'{SHOTS}/23-cel-fim.png')
    m.close()

    print('erros no console:', errors or 'nenhum')
    b.close()
